/* Shared skin widgets (skin-evolution T2.3): ui/knob.js, ui/color.js,
   ui/panels.js (+ app/ui.css) and the SERVICE panel's DEVICE row.
   skinhost.js is answered by a route stub so the DEVICE row can be checked
   without depending on the host's own state. */
import { test, expect } from '@playwright/test';
import { hashColor, PALETTE } from '../app/js/ui/color.js';

const PAGE = 'http://127.0.0.1:8931';
const API = /api\.radio-browser\.info\/json\//;

const STATIONS = Array.from({ length: 5 }, (_, i) => ({
  stationuuid: `uuid-w${i}`, name: `WIDGET ${i}`, country: 'Testland', countrycode: 'TS',
  tags: 'pop', codec: 'MP3', bitrate: 128, favicon: '', homepage: '',
  url_resolved: `https://stream.example/w${i}.mp3`,
}));

/* the REAL skinhost, with request() wrapped so calls are recorded (test-only
   source rewrite on the wire; the file on disk is untouched) */
async function spyHost(page) {
  await page.route('**/js/skinhost.js', async route => {
    const res = await route.fetch();
    let body = await res.text();
    if (!body.includes('export function request(')) throw new Error('skinhost.js: request() not found');
    body = body.replace('export function request(',
      'export function request(id) { (window.__hostCalls ||= []).push(id); return __realRequest(id); }\nfunction __realRequest(');
    await route.fulfill({ response: res, body, contentType: 'text/javascript' });
  });
}

/* fake registry entries (never loaded successfully: the load rejects, so the
   host reports the failure and stays on CLASSIC) */
async function fakeSkins(page) {
  await page.evaluate(async () => {
    const { registerSkin } = await import('/js/skins/registry.js');
    for (const id of ['deck', 'platter']) registerSkin({ id, label: id.toUpperCase(), load: () => Promise.reject(new Error('test: not loadable')) });
  });
}

async function open(page) {
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) return route.fulfill({ json: STATIONS });
    return route.fulfill({ json: [] });
  });
  await spyHost(page);
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
    HTMLMediaElement.prototype.load = function () {};
  });
  await page.goto(PAGE);
  await expect(page.locator('#list .row')).toHaveCount(STATIONS.length);
}

/* ---- WCAG contrast, computed independently of color.js ---- */
function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test.describe('ui/color.js hashColor', () => {
  test('contrast >= 4.5:1 for 200 random uuids, stable, spread over the palette', () => {
    let seed = 0x1234abcd;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
      const uuid = [8, 4, 4, 4, 12].map(n => Array.from({ length: n }, () => (rnd() >>> 28).toString(16)).join('')).join('-');
      const c = hashColor(uuid);
      expect(c.bg).toMatch(/^#[0-9a-f]{6}$/);
      expect(c.fg).toMatch(/^#[0-9a-f]{6}$/);
      expect(ratio(c.bg, c.fg)).toBeGreaterThanOrEqual(4.5);
      expect(hashColor(uuid)).toEqual(c);              // stable
      seen.add(c.bg);
    }
    expect(seen.size).toBeGreaterThan(10);             // not stuck on a few colours
    for (const p of PALETTE) expect(ratio(p.bg, p.fg)).toBeGreaterThanOrEqual(4.5);
    expect(PALETTE.length).toBeGreaterThanOrEqual(12);
    // odd inputs still give a valid pair
    for (const v of [undefined, null, '', 42]) expect(ratio(hashColor(v).bg, hashColor(v).fg)).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe('ui/knob.js', () => {
  test('drag, wheel, keys, aria, set() and destroy()', async ({ page }) => {
    await open(page);
    await page.evaluate(async () => {
      const { knob } = await import('/js/ui/knob.js');
      const el = document.createElement('div');
      el.id = 'tk';
      el.style.cssText = 'position:fixed;left:200px;top:300px;width:60px;height:60px;z-index:999;background:#888';
      document.body.appendChild(el);
      window.__kv = [];
      window.__k = knob(el, { min: 0, max: 100, value: 50, step: 1, label: 'VOLUME', onChange: v => window.__kv.push(v) });
    });
    const k = page.locator('#tk');
    await expect(k).toHaveAttribute('role', 'slider');
    await expect(k).toHaveAttribute('aria-valuemin', '0');
    await expect(k).toHaveAttribute('aria-valuemax', '100');
    await expect(k).toHaveAttribute('aria-valuenow', '50');
    await expect(k).toHaveAttribute('aria-label', 'VOLUME');
    await expect(k).toHaveAttribute('tabindex', '0');
    const angle = () => k.evaluate(e => e.style.getPropertyValue('--knob-angle'));
    expect(await angle()).toBe('0.00deg');

    // vertical drag: up 40 px = +20 (200 px = full travel), down past the end clamps
    await page.mouse.move(230, 330);
    await page.mouse.down();
    await page.mouse.move(230, 290, { steps: 4 });
    await expect(k).toHaveAttribute('aria-valuenow', '70');
    await page.mouse.move(230, 900, { steps: 4 });
    await expect(k).toHaveAttribute('aria-valuenow', '0');
    await page.mouse.up();
    expect(await angle()).toBe('-135.00deg');
    await expect(k).toBeFocused();

    // wheel: up = +step, down = -step
    await page.mouse.move(230, 330);
    await page.mouse.wheel(0, -100);
    await expect(k).toHaveAttribute('aria-valuenow', '1');
    await page.mouse.wheel(0, -100);
    await page.mouse.wheel(0, 100);
    await expect(k).toHaveAttribute('aria-valuenow', '1');

    // keys
    await k.focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowRight');
    await expect(k).toHaveAttribute('aria-valuenow', '3');
    await page.keyboard.press('ArrowDown');
    await expect(k).toHaveAttribute('aria-valuenow', '2');
    await page.keyboard.press('PageUp');
    await expect(k).toHaveAttribute('aria-valuenow', '12');
    await page.keyboard.press('End');
    await expect(k).toHaveAttribute('aria-valuenow', '100');
    expect(await angle()).toBe('135.00deg');
    await page.keyboard.press('End');                   // no change -> no onChange
    await page.keyboard.press('Home');
    await expect(k).toHaveAttribute('aria-valuenow', '0');

    const changes = await page.evaluate(() => window.__kv);
    expect(changes.at(-1)).toBe(0);
    expect(changes).not.toContain(undefined);
    for (let i = 1; i < changes.length; i++) expect(changes[i]).not.toBe(changes[i - 1]);

    // set(): silent, clamped, snapped
    const before = changes.length;
    await page.evaluate(() => { window.__k.set(37.6); });
    await expect(k).toHaveAttribute('aria-valuenow', '38');
    await page.evaluate(() => { window.__k.set(500); });
    await expect(k).toHaveAttribute('aria-valuenow', '100');
    expect(await page.evaluate(() => window.__kv.length)).toBe(before);

    // destroy(): input no longer handled, nothing added outside el
    await page.evaluate(() => window.__k.destroy());
    await k.focus().catch(() => {});
    await page.mouse.move(230, 330);
    await page.mouse.wheel(0, 100);
    await expect(k).toHaveAttribute('aria-valuenow', '100');
    expect(await page.evaluate(() => window.__kv.length)).toBe(before);
    expect(await k.evaluate(e => e.children.length)).toBe(0);
  });

  test('step 0.5 and a non-zero minimum', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(async () => {
      const { knob } = await import('/js/ui/knob.js');
      const el = document.createElement('button');
      document.body.appendChild(el);
      const out = [];
      const k = knob(el, { min: 10, max: 20, value: 12.3, step: 0.5, onChange: v => out.push(v) });
      const a = el.getAttribute('aria-valuenow');
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
      const b = el.getAttribute('aria-valuenow');
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
      k.destroy();
      return { a, b, out, tab: el.hasAttribute('tabindex') };
    });
    expect(r.a).toBe('12.5');
    expect(r.b).toBe('13');
    expect(r.out).toEqual([13, 10]);
    expect(r.tab).toBe(false);     // a natively focusable element keeps no added tabindex
  });
});

test.describe('ui/panels.js from a non-CLASSIC context', () => {
  test('CLASSIC hidden; SERVICE, sleep and station menu still open and work', async ({ page }) => {
    await open(page);
    // CLASSIC: ui.css not loaded yet, nothing hidden
    await page.evaluate(async () => {
      const root = document.getElementById('skinRoot') || Object.assign(document.createElement('div'), { id: 'skinRoot', hidden: true });
      if (!root.isConnected) document.body.appendChild(root);
      const p = await import('/js/ui/panels.js');
      window.__ui = p;
      await new Promise(r => {
        const l = document.getElementById('ui-css');
        if (l.sheet) r(); else l.addEventListener('load', r, { once: true });
      });
    });
    await expect(page.locator('link#ui-css')).toHaveCount(1);
    await expect(page.locator('#btnService')).toBeVisible();          // CLASSIC untouched by ui.css
    await expect(page.locator('#skinRoot')).toBeHidden();

    // a device skin is active: CLASSIC chrome hidden, #skinRoot shown full-window
    await page.evaluate(() => {
      document.body.dataset.skin = 'x';
      const a = document.createElement('button');
      a.id = 'devSleep';
      a.textContent = 'SLEEP';
      a.style.cssText = 'position:absolute;left:40px;top:60px';
      document.getElementById('skinRoot').appendChild(a);
    });
    for (const sel of ['.masthead', '#lcd', '.deck', 'main.screen', 'footer.statusbar', '#btnService', '#btnSleep']) {
      await expect(page.locator(sel).first()).toBeHidden();
    }
    await expect(page.locator('#skinRoot')).toBeVisible();
    const box = await page.locator('#skinRoot').boundingBox();
    const vp = page.viewportSize();
    expect(box).toEqual({ x: 0, y: 0, width: vp.width, height: vp.height });

    // SERVICE: opens, a toggle works, toggles closed
    await page.evaluate(() => window.__ui.openService());
    await expect(page.locator('#servicePanel')).toBeVisible();
    const sfx = page.locator('#servicePanel .svc-toggle', { hasText: 'SFX' });
    const was = await sfx.evaluate(b => b.classList.contains('pressed'));
    await sfx.click();
    await expect.poll(() => sfx.evaluate(b => b.classList.contains('pressed'))).toBe(!was);
    await sfx.click();                                                 // restore
    await expect.poll(() => sfx.evaluate(b => b.classList.contains('pressed'))).toBe(was);
    await page.evaluate(() => window.__ui.openService());
    await expect(page.locator('#servicePanel')).toHaveCount(0);

    // picker: SERVICE opened, focus on the pressed DEVICE button
    await page.evaluate(() => window.__ui.openPicker(document.getElementById('devSleep')));
    await expect(page.locator('#servicePanel .svc-device[data-ready="1"]')).toBeVisible();
    await expect(page.locator('#servicePanel .svc-device-btn.pressed')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#servicePanel')).toHaveCount(0);

    // sleep, anchored UNDER an element: SET applies the minutes
    await page.evaluate(() => window.__ui.openSleep(document.getElementById('devSleep')));
    const panel = page.locator('#sleepPanel');
    await expect(panel).toBeVisible();
    const a = await page.locator('#devSleep').boundingBox();
    const p = await panel.boundingBox();
    expect(p.y).toBeGreaterThanOrEqual(a.y + a.height);
    await panel.locator('input.sleep-num').fill('7');
    await panel.getByRole('button', { name: 'SET' }).click();
    await expect(panel).toHaveCount(0);
    const st = await page.evaluate(async () => (await import('/js/engine/sleep.js')).getSleep());
    expect(st.active).toBe(true);
    expect(st.minutes).toBe(7);

    // sleep from a right-click MouseEvent: anchored above its control; OFF works
    await page.evaluate(() => {
      document.getElementById('devSleep').addEventListener('contextmenu', e => window.__ui.openSleep(e));
    });
    await page.locator('#devSleep').click({ button: 'right' });
    await expect(panel).toBeVisible();
    await panel.getByRole('button', { name: 'OFF' }).click();
    await expect(panel).toHaveCount(0);
    expect((await page.evaluate(async () => (await import('/js/engine/sleep.js')).getSleep())).active).toBe(false);

    // station menu at the pointer
    await page.evaluate(() => {
      const t = document.createElement('div');
      t.id = 'devRow';
      t.textContent = 'ROW';
      t.style.cssText = 'position:absolute;left:40px;top:200px;width:120px;height:30px';
      document.getElementById('skinRoot').appendChild(t);
      t.addEventListener('contextmenu', e => window.__ui.stationMenu(e, { stationuuid: 'u1', name: 'X', url_resolved: 'https://s.example/x', homepage: '' }));
    });
    await page.locator('#devRow').click({ button: 'right' });
    await expect(page.locator('#stationMenu')).toBeVisible();
    await expect(page.locator('#stationMenu .menu-item', { hasText: 'COPY STREAM URL' })).toBeEnabled();
    await expect(page.locator('#stationMenu .menu-item', { hasText: 'OPEN HOMEPAGE' })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.locator('#stationMenu')).toHaveCount(0);
  });
});

test.describe('SERVICE panel DEVICE row', () => {
  test('lists every skin (current pressed), click calls request(id) and closes', async ({ page }) => {
    await open(page);
    await fakeSkins(page);
    await page.locator('#btnService').click();
    const row = page.locator('#servicePanel .svc-device[data-ready="1"]');
    await expect(row).toBeVisible();
    await expect(row).toHaveAttribute('aria-label', 'DEVICE');
    await expect(row.locator('.svc-device-label')).toHaveText('DEVICE');
    const expected = await page.evaluate(async () => (await import('/js/skinhost.js')).listSkins().map(s => s.label.toUpperCase()));
    expect(expected).toEqual(['CLASSIC', 'DECK', 'PLATTER', 'RACK', 'FLIP', 'TIMBER']);
    await expect(row.locator('.svc-device-btn')).toHaveText(expected);
    await expect(row.locator('.svc-device-btn.pressed')).toHaveText('CLASSIC');
    await expect(row.locator('.svc-device-btn[data-skin="classic"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(row.locator('.svc-device-btn[data-skin="deck"]')).toHaveAttribute('aria-pressed', 'false');
    // the last control row: right before the keys/about footer
    expect(await row.evaluate(r => r.nextElementSibling.className)).toBe('svc-keys');
    expect(await row.evaluate(r => r.previousElementSibling.className)).toBe('svc-row');

    // the active skin: clicking it only closes the panel
    await row.locator('.svc-device-btn[data-skin="classic"]').click();
    await expect(page.locator('#servicePanel')).toHaveCount(0);
    expect(await page.evaluate(() => window.__hostCalls || [])).toEqual([]);

    // another skin: request(id), panel closed
    await page.locator('#btnService').click();
    await row.locator('.svc-device-btn[data-skin="deck"]').click();
    await expect(page.locator('#servicePanel')).toHaveCount(0);
    expect(await page.evaluate(() => window.__hostCalls)).toEqual(['deck']);
  });

  test('without a loadable skinhost list the row still offers CLASSIC', async ({ page }) => {
    await open(page);
    await page.locator('#btnService').click();
    const row = page.locator('#servicePanel .svc-device[data-ready="1"]');
    await expect(row).toBeVisible();
    await expect(row.locator('.svc-device-btn').first()).toHaveText('CLASSIC');
    await expect(row.locator('.svc-device-btn.pressed')).toHaveText('CLASSIC');
  });
});
