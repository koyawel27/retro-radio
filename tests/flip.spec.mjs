/* FLIP — the desk flip-clock radio skin (skin-evolution T4.2, CONCEPTS §6).
   Drives app/js/skins/flip/ through its data-rr role markers
   (SKIN-CONTRACT §7). The skin is registered from the spec (the registry
   entry is the orchestrator's), the API is mocked with the content fixtures
   (tests/fixtures/content) and <audio> is stubbed so play() reaches
   'playing' at once (same stub as tests/deck.spec.mjs).
   Plain browser: growHeight is a no-op, so drawer tests set the viewport to
   560×530 themselves (what the window does under Tauri). FLIP is its own
   mini: mini is simulated like deck.spec (snapshot publish({mini}) +
   body.mini) and the viewport stays 560×210.
   The measured-contrast test renders every text transparent, screenshots
   before/after and takes, per text box, the strongest WCAG ratio between a
   pixel of the text and the same pixel with the text removed (>= 4.5:1).
   FLIP_SHOTS=<dir> also writes the review screenshots (off by default).
   PIXEL ART (the DECK-PX redraw, tests/deck-px.spec.mjs rules adapted):
   no blur / radius / smooth radial / filter, only Press Start 2P + VT323,
   every drawn part on the 2 px art grid, the flip digits on that grid, the
   flip as 4 stepped frames, the thumbwheel in whole-pixel steps. */
import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SETS, STATIONS, PLAIN, SONGS, COUNTRIES, seedStorage, mockApi } from './fixtures/content/index.mjs';
import * as kit from './skin-kit/kit.mjs';

const PAGE = 'http://127.0.0.1:8931';
const W = 560;
const H = 210;
const DRAWER = 320;

const AUDIO_STUB = `
  const proto = HTMLMediaElement.prototype;
  const realSrc = Object.getOwnPropertyDescriptor(proto, 'src');
  Object.defineProperty(proto, 'src', {
    get() { return realSrc.get.call(this); },
    set(v) { this.__stubSrc = v; window.__srcSets = (window.__srcSets || 0) + 1; },
    configurable: true,
  });
  proto.load = function () {};
  proto.play = function () {
    Object.defineProperty(this, 'paused', { value: false, configurable: true });
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  };
  proto.pause = function () {
    Object.defineProperty(this, 'paused', { value: true, configurable: true });
    this.dispatchEvent(new Event('pause'));
  };
`;

const REGISTER = async () => {
  (await import('/js/skins/registry.js')).registerSkin({
    id: 'flip', label: 'FLIP', load: () => import('/js/skins/flip/skin.js'),
  });
  return window.__rrSkins.request('flip');
};

async function boot(page, { set = SETS.normal, storage, viewport = { width: W, height: H } } = {}) {
  await page.setViewportSize(viewport);
  await page.addInitScript(AUDIO_STUB);
  await seedStorage(page, { ...set.storage, ...(storage || {}) });
  const seen = await mockApi(page, set);
  await page.goto(PAGE);
  await page.waitForFunction(() => !!window.__rrSkins);
  expect(await page.evaluate(REGISTER)).toBe('flip');
  return seen;
}

const R = (page, role) => page.locator(`#skinRoot [data-rr="${role}"]`);
const P = (page, i) => page.locator(`#skinRoot [data-rr="preset"][data-slot="${i}"]`);
const snap = page => page.evaluate(async () => {
  const s = (await import('/js/engine/snapshot.js')).getState();
  return JSON.parse(JSON.stringify(s));
});
/* poll the snapshot from Node (the app's CSP forbids eval in the page) */
const waitSnap = (page, fn, arg) => expect.poll(async () => !!fn(await snap(page), arg), { timeout: 5000 }).toBe(true);
const publish = (page, partial) => page.evaluate(async p => (await import('/js/engine/snapshot.js')).publish(p), partial);
const blur = page => page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
const digits = page => page.locator('#skinRoot .fl-digit').allTextContents().then(a => a.join(''));

async function openDrawer(page) {
  await page.setViewportSize({ width: W, height: H + DRAWER });
  await R(page, 'browse').click();
  await expect(page.locator('#skinRoot .fl-drawer')).toBeVisible();
}

async function goMini(page, on) {
  await page.evaluate(async v => {
    document.body.classList.toggle('mini', v);
    (await import('/js/engine/snapshot.js')).publish({ mini: v });
  }, on);
  await page.waitForFunction(v => document.querySelector('#skinRoot .fl-host').classList.contains('fl-is-mini') === v, on);
}

const FULL_ROLES = ['play', 'stop', 'mute', 'volume', 'fav', 'scan', 'sleep', 'mini', 'pin', 'service',
  'picker', 'browse', 'station', 'song', 'status', 'meta', 'drag'];
const DRAWER_ROLES = ['list', 'search', 'more'];
const NOT_ALARM = /alarm|\bAL\b|snooze|\bwake\b|wake[- ]?up/i;

/* ---- measured contrast ---- */

/** every visible text box (text nodes, inputs/selects) inside #skinRoot */
const textBoxes = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const vis = el => {
    if (!el.getClientRects().length) return false;
    if (getComputedStyle(el).visibility === 'hidden') return false;
    for (let e = el; e && e !== root; e = e.parentElement) if (getComputedStyle(e).opacity === '0') return false;
    return true;
  };
  const push = (label, r) => {
    const x = Math.max(0, Math.floor(r.left)), y = Math.max(0, Math.floor(r.top));
    const x2 = Math.min(innerWidth, Math.ceil(r.right)), y2 = Math.min(innerHeight, Math.ceil(r.bottom));
    if (x2 - x >= 2 && y2 - y >= 2) out.push({ label, x, y, w: x2 - x, h: y2 - y });
  };
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement;
    if (!el || !vis(el) || el.closest('select, option')) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    // clip to the nearest overflow:hidden ancestor box
    let r = range.getBoundingClientRect();
    for (let e = el; e && e !== root; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const c = e.getBoundingClientRect();
        r = { left: Math.max(r.left, c.left), top: Math.max(r.top, c.top), right: Math.min(r.right, c.right), bottom: Math.min(r.bottom, c.bottom) };
      }
    }
    const role = el.closest('[data-rr]');
    push(`${role ? role.dataset.rr + (role.dataset.slot ? role.dataset.slot : '') + ' ' : ''}${el.className || el.tagName} "${n.nodeValue.trim().slice(0, 24)}"`, r);
  }
  for (const el of root.querySelectorAll('select, input')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    // the text area only (selects: leave the arrow out; inputs: the padding box)
    push(`${el.tagName.toLowerCase()} ${el.getAttribute('aria-label')}`, { left: r.left + 3, top: r.top + 3, right: r.right - (el.tagName === 'SELECT' ? 18 : 3), bottom: r.bottom - 3 });
  }
  return out;
});

/** [{label, ratio}] — strongest text pixel vs the same pixel without the text */
async function measureContrast(page) {
  const boxes = await textBoxes(page);
  const withText = (await page.screenshot({ animations: 'disabled', caret: 'hide' })).toString('base64');
  const style = await page.addStyleTag({
    content: '#skinRoot *, #skinRoot *::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }',
  });
  const without = (await page.screenshot({ animations: 'disabled', caret: 'hide' })).toString('base64');
  await style.evaluate(s => s.remove());
  // decode on a blank page (no app CSP there)
  const blank = await page.context().newPage();
  try {
    return await blank.evaluate(async ({ a, b, boxes }) => {
      const load = async b64 => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const cv = new OffscreenCanvas(bmp.width, bmp.height);
        const g = cv.getContext('2d');
        g.drawImage(bmp, 0, 0);
        return { w: bmp.width, d: g.getImageData(0, 0, bmp.width, bmp.height).data };
      };
      const A = await load(a);
      const B = await load(b);
      const ch = v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
      const lum = (d, i) => 0.2126 * ch(d[i]) + 0.7152 * ch(d[i + 1]) + 0.0722 * ch(d[i + 2]);
      return boxes.map(bx => {
        let best = 1;
        for (let y = bx.y; y < bx.y + bx.h; y++) {
          for (let x = bx.x; x < bx.x + bx.w; x++) {
            const i = (y * A.w + x) * 4;
            const la = lum(A.d, i), lb = lum(B.d, i);
            const r = (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
            if (r > best) best = r;
          }
        }
        return { label: bx.label, ratio: Math.round(best * 100) / 100 };
      });
    }, { a: withText, b: without, boxes });
  } finally {
    await blank.close();
  }
}

test.describe('FLIP skin', () => {
  test('mounts with every role marker exactly once; drag region; window buttons only under Tauri', async ({ page }) => {
    await boot(page);
    for (const role of FULL_ROLES) await expect(R(page, role), role).toHaveCount(1);
    for (const role of DRAWER_ROLES) await expect(R(page, role), role).toHaveCount(1);
    await expect(R(page, 'preset')).toHaveCount(8);
    for (let i = 0; i < 8; i++) await expect(P(page, i)).toHaveCount(1);
    await expect(R(page, 'tab')).toHaveCount(4);
    for (const t of ['browse', 'faves', 'history', 'log']) await expect(page.locator(`#skinRoot [data-rr="tab"][data-tab="${t}"]`)).toHaveCount(1);
    await expect(R(page, 'filter')).toHaveCount(4);
    for (const f of ['country', 'tag', 'sort', 'bitrate']) await expect(page.locator(`#skinRoot [data-rr="filter"][data-filter="${f}"]`)).toHaveCount(1);
    for (const role of FULL_ROLES.filter(r => !['song', 'meta', 'station'].includes(r))) await expect(R(page, role), role).toBeVisible();
    await expect(R(page, 'drag')).toHaveAttribute('data-tauri-drag-region', '');
    await expect(R(page, 'volume')).toHaveAttribute('role', 'slider');
    await expect(page.locator('#skinRoot .fl-wins')).toBeHidden();
    // the device is exactly 560×210 and every control sits inside it
    const box = await page.locator('#skinRoot .fl-device').boundingBox();
    expect([box.width, box.height]).toEqual([W, H]);
    const out = await page.evaluate(([w, h]) => [...document.querySelectorAll('#skinRoot .fl-device button, #skinRoot .fl-device [data-rr]')]
      .filter(e => e.getClientRects().length)
      .filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > w || r.bottom > h; })
      .map(e => e.outerHTML.slice(0, 80)), [W, H]);
    expect(out).toEqual([]);
    // every clickable control has a name and data-sfx
    const bad = await page.evaluate(() => [...document.querySelectorAll('#skinRoot button')]
      .filter(b => !(b.getAttribute('aria-label') || b.textContent.trim()) || !b.hasAttribute('data-sfx'))
      .map(b => b.outerHTML));
    expect(bad).toEqual([]);
    // no maximise for a fixed-size skin
    await page.evaluate(() => document.body.classList.add('tauri'));
    const wins = page.locator('#skinRoot .fl-wins button');
    await expect(wins).toHaveCount(2);
    await expect(wins.nth(0)).toBeVisible();
    expect(await wins.evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')))).toEqual(['Minimise window', 'Close window']);
    // CLASSIC hidden, one <audio>
    expect(await page.locator('.masthead').isVisible()).toBe(false);
    expect(await page.locator('audio').count()).toBe(1);
  });

  test('no alarm anywhere: no alarm wording, AL lamp or snooze/wake text in any state', async ({ page }) => {
    await boot(page);
    const words = () => page.evaluate(() => {
      const root = document.getElementById('skinRoot');
      const t = [root.textContent];
      for (const e of root.querySelectorAll('*')) for (const a of ['title', 'aria-label', 'placeholder', 'class']) t.push(e.getAttribute(a) || '');
      return t.join('\n');
    });
    expect(await words()).not.toMatch(NOT_ALARM);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await R(page, 'sleep').click();
    await waitSnap(page, s => s.sleep.active);
    await openDrawer(page);
    expect(await words()).not.toMatch(NOT_ALARM);
    const css = await page.evaluate(() => fetch('/js/skins/flip/skin.css').then(r => r.text()));
    expect(css).not.toMatch(/alarm|snooze/i);
    await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
  });

  test('clock: the page\'s local Date as HH:MM; a card flips only when its digit changes, never under rr-still', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-14T09:26:50') });
    await boot(page);
    await expect.poll(() => digits(page)).toBe('0926');
    await expect(page.locator('#skinRoot .fl-clock')).toHaveAttribute('aria-label', 'Local time 09:26');
    await expect(page.locator('#skinRoot .fl-clock')).toContainText('LOCAL TIME');
    // record every fl-flip class addition per card
    await page.evaluate(() => {
      window.__flips = [];
      const cards = [...document.querySelectorAll('#skinRoot .fl-card')];
      const mo = new MutationObserver(ms => {
        for (const m of ms) {
          if (m.target.classList.contains('fl-flip') && !(m.oldValue || '').includes('fl-flip')) window.__flips.push(cards.indexOf(m.target));
        }
      });
      for (const c of cards) mo.observe(c, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    });
    expect(await page.evaluate(() => window.__flips)).toEqual([]);
    await page.clock.runFor(15000);
    await expect.poll(() => digits(page)).toBe('0927');
    expect(await page.evaluate(() => window.__flips)).toEqual([3]);   // only the last digit
    // jump 09:27 → 10:00 (one tick): every digit changes, all four flip once
    await page.clock.fastForward('33:00');
    await expect.poll(() => digits(page)).toBe('1000');
    expect((await page.evaluate(() => window.__flips)).slice(1).sort()).toEqual([0, 1, 2, 3]);
    // a tick that changes nothing flips nothing
    await page.clock.runFor(20000);
    expect((await page.evaluate(() => window.__flips)).length).toBe(5);
    // reduced motion → rr-still: digits still change, no flip class, no animation
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('body')).toHaveClass(/\brr-still\b/);
    await page.evaluate(() => { window.__flips = []; });
    await page.clock.runFor(60 * 1000);
    await expect.poll(() => digits(page)).toBe('1001');
    expect(await page.evaluate(() => window.__flips)).toEqual([]);
    expect(await page.locator('#skinRoot .fl-flip').count()).toBe(0);
    const anim = await page.evaluate(() => document.getAnimations().filter(a => document.getElementById('skinRoot').contains(a.effect.target)).length);
    expect(anim).toBe(0);
    // and the CSS is gated: even a forced class does not animate under rr-still
    const name = await page.evaluate(() => {
      const c = document.querySelector('#skinRoot .fl-card');
      c.classList.add('fl-flip');
      const n = getComputedStyle(c.querySelector('.fl-digit')).animationName;
      c.classList.remove('fl-flip');
      return n;
    });
    expect(name).toBe('none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(page.locator('body')).not.toHaveClass(/\brr-still\b/);
    await page.clock.runFor(60 * 1000);
    await expect.poll(() => digits(page)).toBe('1002');
    expect(await page.evaluate(() => window.__flips)).toEqual([3]);
  });

  test('sleep: click cycles, minutes show under the clock, right-click opens the panel', async ({ page }) => {
    await boot(page);
    const cap = page.locator('#skinRoot .fl-cap-sleep');
    await expect(cap).toHaveText('');
    await R(page, 'sleep').click();
    await waitSnap(page, s => s.sleep.active && s.sleep.minutes === 15);
    await expect(cap).toHaveText(/^SLEEP 1[45]$/);
    await expect(R(page, 'sleep')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'sleep').click();
    await waitSnap(page, s => s.sleep.minutes === 30);
    await expect(cap).toHaveText(/^SLEEP (29|30)$/);
    await R(page, 'sleep').click();
    await R(page, 'sleep').click();
    await waitSnap(page, s => !s.sleep.active);
    await expect(cap).toHaveText('');
    await R(page, 'sleep').click({ button: 'right' });
    await expect(page.locator('#sleepPanel')).toBeVisible();
  });

  test('RADIO latches; STOP / MUTE / volume thumbwheel (wheel, drag, keys) drive the snapshot', async ({ page }) => {
    await boot(page);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'true');
    await expect(R(page, 'play')).toHaveText('RADIO');
    await expect(R(page, 'station')).toHaveText(STATIONS.normal.name);
    await expect(R(page, 'status')).toHaveText('ON AIR');
    await expect(R(page, 'meta')).toContainText('MP3');
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'standby' && s.statusKind === 'pause');
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'false');
    await expect(R(page, 'status')).toHaveText('PAUSED');
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby' && !s.station);
    await expect(R(page, 'status')).toHaveText('STANDBY');
    await expect(R(page, 'meta')).toHaveText('');

    await R(page, 'mute').click();
    await waitSnap(page, s => s.muted === true);
    await expect(R(page, 'mute')).toHaveAttribute('aria-pressed', 'true');
    await expect(R(page, 'volume')).toHaveAttribute('aria-valuetext', /muted/);
    await R(page, 'mute').click();
    await waitSnap(page, s => s.muted === false);

    const v0 = (await snap(page)).volume;
    await R(page, 'volume').hover();
    await page.mouse.wheel(0, -100);
    await waitSnap(page, (s, a) => s.volume === a, Math.min(100, v0 + 5));
    await page.mouse.wheel(0, 100);
    await waitSnap(page, (s, a) => s.volume === a, v0);
    await R(page, 'volume').focus();
    await page.keyboard.press('ArrowUp');
    await waitSnap(page, (s, a) => s.volume === a, v0 + 1);
    await expect(R(page, 'volume')).toHaveAttribute('aria-valuenow', String(v0 + 1));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await waitSnap(page, (s, a) => s.volume === a, v0 - 1);
    // vertical drag: up = louder (200 px = full travel)
    const b = await R(page, 'volume').boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height - 10);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height - 50, { steps: 4 });
    await page.mouse.up();
    await waitSnap(page, (s, a) => s.volume === Math.min(100, a + 20), v0 - 1);
    await expect.poll(() => R(page, 'volume').evaluate(e => e.style.getPropertyValue('--fl-vol'))).toBe(String((Math.min(100, v0 + 19))));
  });

  test('drum: click tunes, right-click and long-press store, empty and active detents, wheel steps', async ({ page }) => {
    await boot(page);
    await expect(P(page, 5)).not.toHaveClass(/filled/);
    await expect(P(page, 5)).toHaveAttribute('aria-label', /empty/);
    await expect(P(page, 0)).toHaveClass(/filled/);
    await P(page, 1).click();
    await waitSnap(page, (s, a) => s.station && s.station.name === a && s.activePreset === 1, PLAIN[0].name);
    await expect(P(page, 1)).toHaveClass(/\bon\b/);
    await expect(P(page, 1)).toHaveAttribute('aria-pressed', 'true');
    await expect(P(page, 0)).not.toHaveClass(/\bon\b/);

    await P(page, 5).click({ button: 'right' });
    await waitSnap(page, s => !!s.presets[5]);
    await expect(P(page, 5)).toHaveClass(/filled/);
    expect((await snap(page)).presets[5].name).toBe(PLAIN[0].name);

    // long press (600 ms) stores, and the click that ends it does NOT tune
    await P(page, 6).hover();
    await page.mouse.down();
    await page.waitForTimeout(750);
    await page.mouse.up();
    await waitSnap(page, (s, a) => s.presets[6] && s.presets[6].name === a, PLAIN[0].name);
    expect((await snap(page)).activePreset).not.toBe(6);

    // wheel over the drum steps presets (one step per notch burst)
    await P(page, 1).click();
    await waitSnap(page, s => s.activePreset === 1);
    await R(page, 'preset').first().hover();
    await page.mouse.wheel(0, 100);
    await waitSnap(page, s => s.activePreset === 2);
    await page.waitForTimeout(250);
    await page.mouse.wheel(0, -100);
    await waitSnap(page, s => s.activePreset === 1);
    // ←/→ step presets too (the drum is the main control) while the list is closed
    await blur(page);
    await page.keyboard.press('ArrowRight');
    await waitSnap(page, s => s.activePreset === 2);
  });

  test('FAV toggles the current station; PIN; SERVICE and SKIN open the panel', async ({ page }) => {
    await boot(page);
    await expect(R(page, 'fav')).toBeDisabled();
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'fav').click();
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'false');
    const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('rr.favorites')).map(f => f.name));
    expect(favs).not.toContain(STATIONS.normal.name);
    await R(page, 'fav').click();
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'pin').click();
    await waitSnap(page, s => s.pinned === true);
    await expect(R(page, 'pin')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'service').click();
    await expect(page.locator('#servicePanel')).toBeVisible();
  });

  test('LIST drawer: tabs, rows, search, filters, active row, hearts, LOG copies, keyboard cursor', async ({ page }) => {
    const seen = await boot(page);
    await openDrawer(page);
    await expect(R(page, 'browse')).toHaveAttribute('aria-expanded', 'true');
    const rows = page.locator('#skinRoot [data-rr="list"] .fl-row');
    await expect(rows).toHaveCount(SETS.normal.api.length);
    const ok = await page.evaluate(async () => {
      const { hashColor } = await import('/js/ui/color.js');
      const r = document.querySelector('#skinRoot [data-rr="list"] .fl-row');
      const band = r.querySelector('.fl-band');
      const c = hashColor(r.dataset.uuid);
      const rgb = hex => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
      return getComputedStyle(band).backgroundColor === rgb(c.bg) && getComputedStyle(band).color === rgb(c.fg);
    });
    expect(ok).toBe(true);
    await rows.nth(2).click();
    await waitSnap(page, (s, a) => s.station && s.station.name === a, PLAIN[1].name);
    await expect(rows.nth(2)).toHaveClass(/active/);
    const heart = rows.nth(2).locator('.fl-heart');
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'search').fill('jazz');
    await expect.poll(() => seen.searches.some(u => u.includes('name=jazz'))).toBe(true);
    const country = page.locator('#skinRoot [data-rr="filter"][data-filter="country"]');
    await expect.poll(() => country.locator('option').count()).toBeGreaterThan(2);
    await country.selectOption('DE');
    await expect.poll(() => seen.searches.some(u => u.includes('countrycode=DE'))).toBe(true);
    await page.locator('#skinRoot [data-rr="filter"][data-filter="sort"]').selectOption('votes');
    await expect.poll(() => seen.searches.some(u => u.includes('order=votes'))).toBe(true);
    await page.locator('#skinRoot [data-rr="filter"][data-filter="bitrate"]').selectOption('128');
    await expect.poll(() => seen.searches.some(u => u.includes('bitrateMin=128'))).toBe(true);
    await page.locator('#skinRoot [data-rr="filter"][data-filter="tag"]').selectOption('jazz');
    await expect.poll(() => seen.searches.some(u => u.includes('tag=jazz'))).toBe(true);
    await page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]').click();
    await expect(page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]')).toHaveAttribute('aria-selected', 'true');
    await expect(rows).toHaveCount(SETS.normal.storage['rr.favorites'].length + 1);
    await page.locator('#skinRoot [data-rr="tab"][data-tab="history"]').click();
    await expect(rows.first()).toHaveAttribute('title', PLAIN[1].name);
    await page.locator('#skinRoot [data-rr="tab"][data-tab="log"]').click();
    const logRows = page.locator('#skinRoot [data-rr="list"] .fl-logrow');
    await expect(logRows).toHaveCount(SETS.normal.storage['rr.songs'].length);
    await expect(R(page, 'more')).toBeHidden();
    await page.evaluate(() => { window.__copied = null; navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }; });
    await logRows.first().click();
    await expect.poll(() => page.evaluate(() => window.__copied)).toBe(SETS.normal.storage['rr.songs'][0].t);
    // keyboard: list cursor while the drawer is open; ←/→ do not step presets then
    await page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]').click();
    await blur(page);
    const before = (await snap(page)).activePreset;
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');
    await expect(rows.first()).toHaveClass(/selected/);
    expect((await snap(page)).activePreset).toBe(before);
    await page.keyboard.press('Enter');
    await waitSnap(page, (s, a) => s.station && s.station.name === a, STATIONS.normal.name);
    await R(page, 'browse').click();
    await expect(page.locator('#skinRoot .fl-drawer')).toBeHidden();
    await expect(R(page, 'browse')).toHaveAttribute('aria-expanded', 'false');
  });

  test('MORE pages through a 300-row result', async ({ page }) => {
    await boot(page, { set: { ...SETS.extremes.variants.rows300 } });
    await openDrawer(page);
    const rows = page.locator('#skinRoot [data-rr="list"] .fl-row');
    await expect(rows).toHaveCount(30);
    await expect(R(page, 'more')).toBeVisible();
    await R(page, 'more').click();
    await expect(rows).toHaveCount(60);
    await expect(page.locator('#skinRoot .fl-count')).toHaveText('60+ STATIONS');
  });

  test('song line: empty until on air, "No song title received" on air without a title, then the title', async ({ page }) => {
    await boot(page);
    await expect(R(page, 'song')).toHaveText('');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'song')).toHaveText('No song title received');
    await publish(page, { song: SONGS.long200 });
    await expect(R(page, 'song')).toHaveText(SONGS.long200);
    await expect(R(page, 'song')).toHaveAttribute('title', SONGS.long200);
    await expect(R(page, 'song')).toHaveAttribute('dir', 'auto');
    const fits = await R(page, 'song').evaluate(e => e.getBoundingClientRect().right <= e.parentElement.getBoundingClientRect().right + 0.5);
    expect(fits).toBe(true);
    await publish(page, { song: null });
    await expect(R(page, 'song')).toHaveText('No song title received');
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby');
    await expect(R(page, 'song')).toHaveText('');
    await publish(page, { transport: 'tuning', station: { uuid: 'x', name: 'X' }, song: null });
    await expect(R(page, 'song')).toHaveText('');
    await expect(R(page, 'status')).toHaveText('TUNING');
  });

  test('mini keeps the same 560×210 device and every role; LIST waits for full; restore', async ({ page }) => {
    await boot(page);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    const shape = () => page.evaluate(() => [...document.querySelectorAll('#skinRoot [data-rr]')]
      .filter(e => e.getClientRects().length)
      .map(e => { const r = e.getBoundingClientRect(); return `${e.dataset.rr}${e.dataset.slot || ''}@${r.x},${r.y},${r.width},${r.height}`; }));
    const full = await shape();
    await expect(R(page, 'mini')).toHaveText('MINI');
    await R(page, 'mini').click();              // plain browser: toggleMini publishes mini
    await page.waitForFunction(() => document.querySelector('#skinRoot .fl-host').classList.contains('fl-is-mini'), null, { timeout: 5000 })
      .catch(() => goMini(page, true));
    await expect(R(page, 'mini')).toHaveText('FULL');
    await expect(R(page, 'mini')).toHaveAttribute('aria-label', 'Leave mini mode');
    const box = await page.locator('#skinRoot .fl-device').boundingBox();
    expect([box.width, box.height]).toEqual([W, H]);
    expect(await shape()).toEqual(full);          // same layout, same roles
    for (const role of FULL_ROLES) await expect(R(page, role), role).toHaveCount(1);
    await expect(R(page, 'preset')).toHaveCount(8);
    await expect(R(page, 'browse')).toBeDisabled();
    expect(await page.evaluate(async () => (await import('/js/skins/flip/skin.js')).default.keyContext()))
      .toEqual({ listFocused: false, mini: true });
    await goMini(page, false);
    await expect(R(page, 'mini')).toHaveText('MINI');
    await expect(R(page, 'browse')).toBeEnabled();
  });

  test('F2 cycles CREAM → TANGERINE → OLIVE finishes', async ({ page }) => {
    await boot(page);
    const root = page.locator('#skinRoot > .skin-root');
    await expect(root).toHaveAttribute('data-finish', 'cream');
    const bg0 = await root.evaluate(e => e.style.getPropertyValue('--fl-case'));
    await blur(page);
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'tangerine');
    expect(await root.evaluate(e => e.style.getPropertyValue('--fl-case'))).not.toBe(bg0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rr.finish')))).toEqual({ flip: 'tangerine' });
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'olive');
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'cream');
  });

  test('measured contrast: every text >= 4.5:1 in every finish (standby, on air + drawer, no signal)', async ({ page }) => {
    test.setTimeout(90000);
    await boot(page, { viewport: { width: W, height: H + DRAWER } });
    const results = [];
    const take = async tag => {
      for (const r of await measureContrast(page)) results.push({ ...r, tag });
    };
    for (let f = 0; f < 3; f++) {
      const finish = await page.locator('#skinRoot > .skin-root').getAttribute('data-finish');
      await take(`${finish} standby`);
      await P(page, 0).click();
      await waitSnap(page, s => s.transport === 'onair');
      await publish(page, { song: SONGS.normal });
      await R(page, 'mute').click();
      await R(page, 'sleep').click();
      await R(page, 'pin').click();
      await R(page, 'browse').click();
      await expect(page.locator('#skinRoot .fl-drawer')).toBeVisible();
      await expect(page.locator('#skinRoot .fl-row.active')).toHaveCount(1);
      await take(`${finish} on air + drawer`);
      await publish(page, { song: null });
      await take(`${finish} no title`);
      await publish(page, { transport: 'nosignal' });
      await take(`${finish} no signal`);
      // back to standby
      await R(page, 'browse').click();
      await R(page, 'stop').click();
      await waitSnap(page, s => s.transport === 'standby');
      await R(page, 'mute').click();
      await R(page, 'pin').click();
      await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
      await blur(page);
      await page.keyboard.press('F2');
    }
    expect(results.length).toBeGreaterThan(60);
    const low = results.filter(r => r.ratio < 4.5).map(r => `${r.tag}: ${r.label} ${r.ratio}`);
    const worst = [...results].sort((a, b) => a.ratio - b.ratio).slice(0, 5).map(r => `${r.tag}: ${r.label} ${r.ratio}`);
    test.info().annotations.push({ type: 'worst contrast', description: worst.join(' | ') });
    if (process.env.FLIP_CONTRAST) {
      for (const fin of ['cream', 'tangerine', 'olive']) {
        const seenL = new Set();
        const r = results.filter(x => x.tag.startsWith(fin)).sort((a, b) => a.ratio - b.ratio)
          .filter(x => !seenL.has(x.label) && seenL.add(x.label)).slice(0, 6);
        console.log(fin + ': ' + r.map(x => `${x.label} ${x.ratio} (${x.tag})`).join(' | '));
      }
    }
    expect(low).toEqual([]);
    // the measurement can fail: a deliberately faint probe must read low
    await page.evaluate(() => {
      const d = document.createElement('div');
      d.id = 'flProbe';
      d.textContent = 'PROBE TEXT';
      d.style.cssText = 'position:absolute;left:20px;top:40px;font:700 14px Consolas;color:#8f8f8f;background:#a0a0a0;padding:4px;z-index:9';
      document.querySelector('#skinRoot .fl-device').appendChild(d);
    });
    const probe = (await measureContrast(page)).find(r => r.label.includes('PROBE TEXT'));
    expect(probe.ratio).toBeLessThan(1.6);
    expect(probe.ratio).toBeGreaterThan(1.1);
    await page.evaluate(() => document.getElementById('flProbe').remove());
  });

  test('long / Unicode text: textContent, dir=auto; missing metadata leaves no stray separators', async ({ page }) => {
    await boot(page, { set: SETS.unicode });
    await P(page, 5).click();   // Arabic
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'station')).toHaveText(STATIONS.arabic.name);
    await expect(R(page, 'station')).toHaveAttribute('dir', 'auto');
    await openDrawer(page);
    const html = page.locator('#skinRoot [data-rr="list"] .fl-row', { hasText: '<b>' });
    await expect(html).toHaveCount(1);
    expect(await html.locator('b').count()).toBe(0);
  });

  test('missing metadata leaves no stray separators', async ({ page }) => {
    await boot(page, { set: SETS.missingMeta });
    await P(page, 5).click();
    await waitSnap(page, s => s.transport === 'onair');
    const meta = await R(page, 'meta').textContent();
    expect(meta).not.toMatch(/undefined|· ·|^ ·|· $| 0K/);
    await openDrawer(page);
    const metas = await page.locator('#skinRoot [data-rr="list"] .fl-r-meta').allTextContents();
    for (const m of metas) expect(m).not.toMatch(/undefined|· ·|^ ?·|· ?$|\b0K/);
  });

  test('switching CLASSIC → FLIP → CLASSIC keeps the same <audio> playing', async ({ page }) => {
    await page.setViewportSize({ width: W, height: H });
    await page.addInitScript(AUDIO_STUB);
    await seedStorage(page, SETS.normal.storage);
    await mockApi(page, SETS.normal);
    await page.goto(PAGE);
    await page.waitForFunction(() => !!window.__rrSkins);
    await page.evaluate(st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })), STATIONS.normal);
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(() => { window.__a = document.querySelector('audio'); window.__sets = window.__srcSets; });
    expect(await page.evaluate(REGISTER)).toBe('flip');
    await expect(R(page, 'station')).toHaveText(STATIONS.normal.name);
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => window.__rrSkins.request('classic'));
    const r = await page.evaluate(() => ({
      same: document.querySelector('audio') === window.__a,
      count: document.querySelectorAll('audio').length,
      paused: window.__a.paused,
      noNewStream: window.__srcSets === window.__sets,
      skin: window.__rrSkins.active(),
    }));
    expect(r).toEqual({ same: true, count: 1, paused: false, noNewStream: true, skin: 'classic' });
  });

  test('review screenshots (FLIP_SHOTS=<dir>)', async ({ page }) => {
    const dir = process.env.FLIP_SHOTS;
    test.skip(!dir, 'set FLIP_SHOTS to write review screenshots');
    mkdirSync(dir, { recursive: true });
    await page.clock.install({ time: new Date('2026-03-14T14:07:00') });
    await boot(page);
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await R(page, 'sleep').click();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(dir, 'flip-onair.png') });
    await openDrawer(page);
    await page.screenshot({ path: join(dir, 'flip-drawer.png') });
    await R(page, 'browse').click();
    await page.setViewportSize({ width: W, height: H });
    await blur(page);
    await page.keyboard.press('F2');
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(dir, 'flip-finish2.png') });
    await page.keyboard.press('F2');
    await page.screenshot({ path: join(dir, 'flip-finish3.png') });
    await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
  });
});

/* T4.4 (Phase 4 gate review): long-press stores once, keyboard click after a
   long press that left the key, the full ARIA tab pattern, flip fallback
   timers on ctx.signal, loadFilters guard, sleep caption outside role=img */
const fireOn = (page, slot, type, pointerType = 'touch') => page.evaluate(({ slot, type, pointerType }) => {
  const b = document.querySelector(`#skinRoot [data-rr="preset"][data-slot="${slot}"]`);
  const o = { bubbles: true, cancelable: true, button: type === 'contextmenu' ? 2 : 0, pointerType, pointerId: 7, isPrimary: true };
  b.dispatchEvent(type === 'contextmenu' ? new MouseEvent(type, o) : new PointerEvent(type, o));
}, { slot, type, pointerType });

test.describe('FLIP review fixes (T4.4)', () => {
  test('touch long-press then contextmenu stores the preset once; a later right-click still stores', async ({ page }) => {
    await boot(page);
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(() => {
      const real = Storage.prototype.setItem;
      window.__pw = 0;
      Storage.prototype.setItem = function (k, v) { if (k === 'rr.presets') window.__pw++; return real.call(this, k, v); };
    });
    const writes = () => page.evaluate(() => window.__pw);
    await fireOn(page, 5, 'contextmenu');
    const one = await writes();
    expect(one).toBeGreaterThan(0);
    await fireOn(page, 6, 'pointerdown');
    await page.waitForTimeout(650);
    await fireOn(page, 6, 'contextmenu');
    await fireOn(page, 6, 'pointerup');
    expect(await writes()).toBe(2 * one);
    await fireOn(page, 6, 'contextmenu');
    expect(await writes()).toBe(3 * one);
  });

  test('a keyboard click tunes after a long press that ended by leaving the key', async ({ page }) => {
    await boot(page);
    await P(page, 2).click();
    await waitSnap(page, s => s.transport === 'onair' && s.activePreset === 2);
    const want = (await snap(page)).station.uuid;
    await fireOn(page, 3, 'pointerdown', 'mouse');
    await page.waitForTimeout(650);                   // stores P3's station into P4
    await fireOn(page, 3, 'pointerleave', 'mouse');   // no click follows
    await waitSnap(page, (s, u) => s.presets[3] && s.presets[3].uuid === u, want);
    await P(page, 0).click();                  // tune something else
    await waitSnap(page, (s, u) => s.station && s.station.uuid !== u, want);
    await P(page, 3).focus();
    await page.keyboard.press('Enter');        // keyboard click (detail 0): tunes P4
    await waitSnap(page, (s, u) => s.station && s.station.uuid === u, want);
  });

  test('drawer tabs: tablist / tab / tabpanel, roving tabindex, ←/→ Home/End (global keys untouched)', async ({ page }) => {
    await boot(page);
    await openDrawer(page);
    const tab = id => page.locator(`#skinRoot [data-rr="tab"][data-tab="${id}"]`);
    const state = () => page.evaluate(() => {
      const tabs = [...document.querySelectorAll('#skinRoot [role="tab"]')];
      const panel = document.querySelector('#skinRoot [role="tabpanel"]');
      return {
        listRole: tabs[0].parentElement.getAttribute('role'),
        tabs: tabs.map(t => ({ id: t.dataset.tab, sel: t.getAttribute('aria-selected'), ti: t.getAttribute('tabindex'), ctl: t.getAttribute('aria-controls'), tid: t.id })),
        panelId: panel && panel.id,
        panelBy: panel && panel.getAttribute('aria-labelledby'),
        listInPanel: !!(panel && panel.querySelector('[data-rr="list"]')),
        focus: document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.tab : null,
      };
    });
    const expectSel = async (want, focused) => {
      const s = await state();
      expect(s.listRole).toBe('tablist');
      expect(s.listInPanel).toBe(true);
      expect(s.panelId).toBeTruthy();
      for (const t of s.tabs) {
        expect(t.sel, t.id).toBe(t.id === want ? 'true' : 'false');
        expect(t.ti, t.id).toBe(t.id === want ? '0' : '-1');
        expect(t.ctl, t.id).toBe(s.panelId);
      }
      expect(s.panelBy).toBe(s.tabs.find(t => t.id === want).tid);
      if (focused) expect(s.focus).toBe(want);
    };
    await expectSel('browse');
    await page.evaluate(() => { window.__winKeys = 0; addEventListener('keydown', () => { window.__winKeys++; }); });
    const before = await snap(page);
    await tab('browse').focus();
    await page.keyboard.press('ArrowRight');
    await expectSel('faves', true);
    await expect(R(page, 'list').locator('.fl-row')).toHaveCount(SETS.normal.storage['rr.favorites'].length);
    await page.keyboard.press('End');
    await expectSel('log', true);
    await page.keyboard.press('ArrowRight');       // wraps
    await expectSel('browse', true);
    await page.keyboard.press('ArrowLeft');        // wraps back
    await expectSel('log', true);
    await page.keyboard.press('Home');
    await expectSel('browse', true);
    // the tab keys never reached the global key map (no preset step, no volume)
    expect(await page.evaluate(() => window.__winKeys)).toBe(0);
    const after = await snap(page);
    expect([after.activePreset, after.volume, after.station && after.station.name])
      .toEqual([before.activePreset, before.volume, before.station && before.station.name]);
    // the selected tab is lit from aria-selected
    const lit = await tab('browse').evaluate(e => getComputedStyle(e).backgroundColor);
    const unlit = await tab('faves').evaluate(e => getComputedStyle(e).backgroundColor);
    expect(lit).not.toBe(unlit);
    await tab('history').click();
    await expectSel('history');
  });

  test('flip-card fallback timers are cleared when the skin unmounts', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-14T09:26:57') });
    await boot(page);
    await expect.poll(() => digits(page)).toBe('0926');
    await page.clock.pauseAt(new Date('2026-03-14T09:26:59'));
    // record the 520 ms flip fallbacks: armed, fired, cleared
    await page.evaluate(() => {
      window.__ft = [];
      window.__fired = [];
      window.__fc = [];
      const st = window.setTimeout;
      const ct = window.clearTimeout;
      window.setTimeout = function (fn, ms, ...a) {
        if (ms !== 520) return st.call(this, fn, ms, ...a);
        const id = st.call(this, (...x) => { window.__fired.push(id); return fn(...x); }, ms, ...a);
        window.__ft.push(id);
        return id;
      };
      window.clearTimeout = function (id) { window.__fc.push(id); return ct.call(this, id); };
    });
    // step the paused clock until the minute turns: the last card flips and
    // its fallback is armed (and has not fired yet: < 520 ms later)
    for (let k = 0; k < 40 && (await digits(page)) !== '0927'; k++) await page.clock.runFor(50);
    expect(await digits(page)).toBe('0927');
    const armed = await page.evaluate(() => window.__ft.filter(id => !window.__fired.includes(id)));
    expect(armed.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__rrSkins.request('classic'))).toBe('classic');
    expect(await page.evaluate(ids => ids.filter(id => !window.__fc.includes(id)), armed)).toEqual([]);
  });

  test('filter lists arriving after LIST was closed are still filled in', async ({ page }) => {
    await boot(page);
    let release;
    const gate = new Promise(r => { release = r; });
    await page.route(u => u.pathname.includes('/countries'), async route => { await gate; await route.fulfill({ json: COUNTRIES }); });
    // empty the lists (request pending), so opening LIST asks for them again
    await page.evaluate(async () => { (await import('/js/engine/search.js')).loadFilters(); });
    await openDrawer(page);
    await R(page, 'browse').click();
    await expect(page.locator('#skinRoot .fl-drawer')).toBeHidden();
    release();
    await expect.poll(() => page.locator('#skinRoot [data-filter="country"] option').count()).toBeGreaterThan(1);
  });

  test('the sleep minutes caption is not inside the role=img clock and keeps its place', async ({ page }) => {
    await boot(page);
    await R(page, 'sleep').click();
    await waitSnap(page, s => s.sleep && s.sleep.active);
    const cap = page.locator('#skinRoot .fl-cap-sleep');
    await expect(cap).toHaveText(/^SLEEP \d\d$/);
    await expect(cap).toHaveAttribute('aria-live', 'polite');
    const r = await cap.evaluate(e => {
      const c = document.querySelector('#skinRoot .fl-clock').getBoundingClientRect();
      const b = e.getBoundingClientRect();
      return { inImg: !!e.closest('[role="img"]'), right: c.right - b.right, bottom: c.bottom - b.bottom };
    });
    expect(r.inImg).toBe(false);
    expect(Math.abs(r.right - 14)).toBeLessThan(0.6);
    expect(Math.abs(r.bottom - 9)).toBeLessThan(0.6);
    await expect(page.locator('#skinRoot .fl-clock')).toHaveAttribute('role', 'img');
    await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
  });
});

/* ---------------------------------------------------------------- */
/* pixel-art rules (the DECK-PX redraw; tests/deck-px.spec.mjs)       */
/* ---------------------------------------------------------------- */

/* every element inside the skin root (incl. ::before/::after): blur radius of
   box-shadow / text-shadow, filter / backdrop-filter, radius, smooth radial
   gradients, and the font family of every text-bearing element */
const pixelAudit = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const name = el => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '');
  /* the blur radius is the 3rd length of each shadow (offset-x offset-y blur spread) */
  const blurs = v => {
    if (!v || v === 'none') return [];
    return v.split(/,(?![^(]*\))/).map(s => s.replace(/rgba?\([^)]*\)|#[0-9a-f]+|\binset\b/gi, '').trim().split(/\s+/).map(parseFloat))
      .map(n => n[2] || 0).filter(b => b > 0);
  };
  const fams = new Set();
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const pseudo of [null, '::before', '::after']) {
      const cs = getComputedStyle(el, pseudo);
      if (pseudo && (cs.content === 'none' || cs.content === 'normal')) continue;
      const w = name(el) + (pseudo || '');
      if (blurs(cs.boxShadow).length) out.push(`box-shadow blur on ${w}: ${cs.boxShadow}`);
      if (blurs(cs.textShadow).length) out.push(`text-shadow blur on ${w}: ${cs.textShadow}`);
      if (cs.filter !== 'none') out.push(`filter on ${w}: ${cs.filter}`);
      if (cs.backdropFilter && cs.backdropFilter !== 'none') out.push(`backdrop-filter on ${w}`);
      if (/radial-gradient/.test(cs.backgroundImage)) out.push(`smooth radial gradient on ${w}`);
      if (parseFloat(cs.borderTopLeftRadius) > 0 || parseFloat(cs.borderBottomRightRadius) > 0) out.push(`border-radius on ${w}`);
      const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim()) || (pseudo && cs.content && cs.content !== '""');
      const first = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      if (hasText || el.matches('input, select')) fams.add(first);
      if ((hasText || el.matches('input, select')) && !/^(Press Start 2P|VT323)$/.test(first)) out.push(`font "${first}" on ${w}`);
    }
  }
  return { out, fams: [...fams].sort() };
});

/* every box of the drawn parts (not text runs) on the 2 px art grid */
const gridAudit = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const odd = v => Math.abs(Math.round(v) - v) > 0.01 || Math.round(v) % 2 !== 0;
  const parts = root.querySelectorAll('.fl-device, .fl-device *, .fl-drawer, .fl-bar, .fl-bar2, .fl-tabs, .fl-tab, .fl-search, .fl-filter, .fl-list, .fl-more');
  for (const el of parts) {
    if (!el.getClientRects().length) continue;
    const bb = el.getBoundingClientRect();
    if (!bb.width || !bb.height) continue;                                              // empty readout
    if ([...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue;   // text runs: font metrics
    if (el.closest('.fl-ic') || el.matches('.fl-lbl, .fl-cap, .fl-wins')) continue;
    if ([bb.left, bb.top, bb.width, bb.height].some(odd)) out.push(`${el.className} @ ${bb.left},${bb.top} ${bb.width}x${bb.height}`);
  }
  return out;
});

test.describe('FLIP pixel rules', () => {
  test('no blur, no radius, no smooth radial, only Press Start 2P / VT323 — standby, on air × 3 finishes, drawer, mini, mid-flip', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => document.fonts.ready);
    const all = [];
    const famsSeen = new Set();
    const run = async where => { const r = await pixelAudit(page); all.push(...r.out.map(x => `${where}: ${x}`)); r.fams.forEach(f => famsSeen.add(f)); };
    await run('standby');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await R(page, 'sleep').click();
    await R(page, 'mute').click();
    for (let f = 0; f < 3; f++) {
      await run(`on air ${await page.locator('#skinRoot > .skin-root').getAttribute('data-finish')}`);
      await blur(page);
      await page.keyboard.press('F2');
    }
    // a card mid-flip (class forced, the animation paused on frame 2)
    await page.evaluate(() => {
      const c = document.querySelector('#skinRoot .fl-card');
      c.classList.add('fl-flip');
      for (const a of document.getAnimations()) { a.pause(); a.currentTime = 100; }
    });
    await run('mid-flip');
    await page.evaluate(() => document.querySelector('#skinRoot .fl-card').classList.remove('fl-flip'));
    await openDrawer(page);
    await run('drawer');
    await R(page, 'browse').click();
    await goMini(page, true);
    await run('mini');
    await goMini(page, false);
    await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
    expect(all).toEqual([]);
    expect([...famsSeen].sort()).toEqual(['Press Start 2P', 'VT323']);
    // the fonts really loaded (no silent fallback to a system face)
    expect(await page.evaluate(() => ['8px "Press Start 2P"', '32px "Press Start 2P"', '20px VT323'].map(f => document.fonts.check(f)))).toEqual([true, true, true]);
  });

  test('every drawn part sits on the 2 px art grid (standby, on air + pressed keys, drawer, mini)', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => document.fonts.ready);
    expect(await gridAudit(page)).toEqual([]);
    await P(page, 2).click();
    await waitSnap(page, s => s.transport === 'onair');
    await R(page, 'sleep').click();
    await R(page, 'mute').click();
    await R(page, 'pin').click();
    await page.mouse.move(0, 0);
    expect(await gridAudit(page)).toEqual([]);
    await openDrawer(page);
    expect(await gridAudit(page)).toEqual([]);
    await R(page, 'browse').click();
    await goMini(page, true);
    expect(await gridAudit(page)).toEqual([]);
    await goMini(page, false);
    await page.evaluate(async () => (await import('/js/engine/sleep.js')).off());
  });

  test('flip digits are pixel digits: Press Start 2P 32 px ×2 tall (4×8 px font pixels); the split line is one hard art pixel', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-03-14T09:26:50') });
    await boot(page);
    await expect.poll(() => digits(page)).toBe('0926');
    const d = await page.evaluate(() => [...document.querySelectorAll('#skinRoot .fl-card')].map(c => {
      const g = c.querySelector('.fl-digit');
      const cs = getComputedStyle(g);
      const cr = c.getBoundingClientRect();
      const hr = c.querySelector('.fl-hinge').getBoundingClientRect();
      return {
        font: `${cs.fontSize} ${cs.fontFamily.split(',')[0].replace(/["']/g, '').trim()}`,
        transform: cs.transform,
        card: [cr.left, cr.top, cr.width, cr.height],
        hinge: [hr.top - cr.top, hr.height, hr.width],
        hingeBg: getComputedStyle(c.querySelector('.fl-hinge')).backgroundImage,
      };
    }));
    expect(d.length).toBe(4);
    for (const c of d) {
      expect(c.font).toBe('32px Press Start 2P');
      expect(c.transform).toBe('matrix(1, 0, 0, 2, 0, 0)');
      expect(c.card.every(v => v % 2 === 0)).toBe(true);
      expect(c.hinge).toEqual([44, 2, 36]);           // card middle, 1 art px, full face width
      expect(c.hingeBg).toBe('none');                  // a flat line, no gradient
    }
    // the colon is drawn (two pixel dots), not a text glyph
    expect(await page.locator('#skinRoot .fl-colon').evaluate(e => e.textContent)).toBe('');
  });

  test('the flip is 4 stepped frames (digit 1/4 → 4/4 tall, flap 42 → 0 px), every frame on the grid', async ({ page }) => {
    await boot(page);
    const frames = await page.evaluate(() => {
      const c = document.querySelector('#skinRoot .fl-card');
      const g = c.querySelector('.fl-digit');
      c.classList.add('fl-flip');
      const anims = document.getAnimations().filter(a => a.effect && (a.effect.target === c || a.effect.target === g));
      const digit = anims.find(a => a.animationName === 'fl-flip');
      const flap = anims.find(a => a.animationName === 'fl-flap');
      const info = {
        names: anims.map(a => a.animationName).sort(),
        duration: digit.effect.getTiming().duration,
        easing: getComputedStyle(g).animationTimingFunction,
        flapPseudo: flap.effect.pseudoElement,
        frames: [],
      };
      for (const t of [0, 40, 80, 120, 160, 200, 240, 280, 319]) {
        digit.pause(); flap.pause();
        digit.currentTime = t; flap.currentTime = t;
        const m = getComputedStyle(g).transform;
        info.frames.push({ t, sy: Number(m.match(/matrix\(([^)]+)\)/)[1].split(',')[3]), flap: parseFloat(getComputedStyle(c, '::after').height) });
      }
      c.classList.remove('fl-flip');
      return info;
    });
    expect(frames.names).toEqual(['fl-flap', 'fl-flip']);
    expect(frames.duration).toBe(320);                // FLIP_MS in skin.js
    expect(frames.easing).toBe('steps(1)');           // step-end: no tweening between frames
    expect(frames.flapPseudo).toBe('::after');
    const sy = frames.frames.map(f => f.sy);
    expect(sy).toEqual([0.5, 0.5, 1, 1, 1.5, 1.5, 2, 2, 2]);
    // one font pixel is 4 px tall at scale 1 → 2, 4, 6, 8 px: whole art pixels
    for (const s of new Set(sy)) expect((4 * s) % 2).toBe(0);
    expect(frames.frames.map(f => f.flap)).toEqual([42, 42, 28, 28, 14, 14, 0, 0, 0]);
  });

  test('the thumbwheel moves in whole pixels: ridges in 2 px steps, the level ladder in 4 px steps', async ({ page }) => {
    await boot(page);
    for (const [v, step] of [[0, 0], [33, 7], [50, 11], [77, 17], [100, 22]]) {
      await page.evaluate(async x => (await import('/js/engine/player.js')).setVolume(x), v);
      await waitSnap(page, (s, a) => s.volume === a, v);
      const w = await R(page, 'volume').evaluate(e => ({
        step: e.style.getPropertyValue('--fl-vstep'),
        vol: e.style.getPropertyValue('--fl-vol'),
        ridgeY: getComputedStyle(e.querySelector('.fl-ridges')).backgroundPositionY.split(',').map(s => s.trim()),
        bar: e.querySelector('.fl-vbar').getBoundingClientRect().height,
      }));
      expect(w.step).toBe(String(step));
      expect(w.vol).toBe(String(v));
      expect(w.ridgeY[2]).toBe(`${-2 * step}px`.replace('-0px', '0px'));
      expect(w.bar).toBe(4 * step);
    }
  });
});

/* review screenshots (FLIP_SHOTS=<dir>): the kit's frozen capture of the
   pixel FLIP in all three finishes, the drawer, the four flip frames, and a
   side-by-side with the accepted (pre-redraw) baseline */
test.describe('FLIP pixel review screenshots', () => {
  test.use({ deviceScaleFactor: 1, colorScheme: 'dark', timezoneId: 'UTC', locale: 'en-US' });
  const dir = process.env.FLIP_SHOTS;
  const SKIN = {
    id: 'flip', label: 'FLIP', load: '/js/skins/flip/skin.js',
    geometry: { full: { w: W, h: H, resize: 'none' }, mini: { w: W, h: H }, drawer: { h: DRAWER } },
  };

  test('PX-FLIP states + flip frames + compare', async ({ page }) => {
    test.skip(!dir, 'set FLIP_SHOTS to write review screenshots');
    test.setTimeout(90000);
    mkdirSync(dir, { recursive: true });
    await kit.boot(page, SKIN, { frozen: true, set: kit.KIT_SET });
    await kit.mount(page, SKIN);
    const settle = async () => {
      await page.evaluate(() => document.fonts.ready);
      await page.mouse.move(1, 1);
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    };
    const shot = async name => { await settle(); await page.screenshot({ path: join(dir, name) }); };
    await kit.onAir(page, kit.STATIONS.normal);
    await kit.setSong(page, 'Mariya Takeuchi - Plastic Love');
    await shot('flip-onair-cream.png');
    await kit.openBrowse(page, SKIN);
    await expect(kit.visibleRole(page, 'list')).toContainText(kit.STATIONS.normal.name);
    await shot('flip-drawer.png');
    await kit.closeBrowse(page, SKIN);
    for (const f of ['tangerine', 'olive']) {
      await kit.blur(page);
      await page.keyboard.press('F2');
      await expect(page.locator('#skinRoot > .skin-root')).toHaveAttribute('data-finish', f);
      await shot(`flip-onair-${f}.png`);
    }
    await kit.blur(page);
    await page.keyboard.press('F2');
    await expect(page.locator('#skinRoot > .skin-root')).toHaveAttribute('data-finish', 'cream');
    // the four flip frames of the last card (paused animation, seeked)
    const frame = async (t, name, clip) => {
      await page.evaluate(ms => {
        const c = [...document.querySelectorAll('#skinRoot .fl-card')].pop();
        c.classList.add('fl-flip');
        for (const a of document.getAnimations()) { a.pause(); a.currentTime = ms; }
      }, t);
      await settle();
      await page.screenshot({ path: join(dir, name), ...(clip ? { clip } : {}) });
    };
    await frame(100, 'flip-midflip.png');
    for (const [i, t] of [[1, 20], [2, 100], [3, 180], [4, 260]]) await frame(t, `flip-frame-${i}.png`, { x: 0, y: 26, width: 230, height: 172 });
    await page.evaluate(() => [...document.querySelectorAll('#skinRoot .fl-card')].pop().classList.remove('fl-flip'));

    const b64 = p => readFileSync(p).toString('base64');
    const old = b64(join('tests', 'skin-kit', 'baselines.spec.mjs-snapshots', 'flip-full-onair-win32.png'));
    const neu = b64(join(dir, 'flip-onair-cream.png'));
    const fr = [1, 2, 3, 4].map(i => b64(join(dir, `flip-frame-${i}.png`)));
    const blank = await page.context().newPage();
    await blank.setViewportSize({ width: 1160, height: 700 });
    await blank.setContent(`<!doctype html><body style="margin:0;background:#202124;font:16px monospace;color:#ddd">
      <div style="display:grid;grid-template-columns:560px 560px;gap:20px;padding:10px">
        <div>CURRENT FLIP (accepted baseline, cream)</div><div>PX-FLIP (cream)</div>
        <img src="data:image/png;base64,${old}" style="image-rendering:pixelated">
        <img src="data:image/png;base64,${neu}" style="image-rendering:pixelated">
        <div style="grid-column:1/-1">PX-FLIP flip frames 1-4 (last card)</div>
        <div style="grid-column:1/-1;display:flex;gap:16px">${fr.map(f => `<img src="data:image/png;base64,${f}" style="image-rendering:pixelated">`).join('')}</div>
      </div></body>`);
    await blank.screenshot({ path: join(dir, 'compare-full-onair.png'), fullPage: true });
    await blank.close();
  });
});
