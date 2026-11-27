/* PLATTER — the turntable skin (skin-evolution T3.1, CONCEPTS §3).
   Drives app/js/skins/platter/ through its data-rr role markers
   (SKIN-CONTRACT §7). The skin is registered from the spec (the registry
   entry is the orchestrator's), the API is mocked with the content fixtures
   (tests/fixtures/content) and <audio> is stubbed so play() reaches
   'playing' at once (same stub as tests/deck.spec.mjs).
   Plain browser: growHeight is a no-op, so crate tests set the viewport to
   720×770 themselves (what the window does under Tauri); mini is simulated
   like deck.spec: snapshot publish({mini}) + body.mini, viewport 250×250.
   PLATTER_SHOTS=<dir> also writes the review screenshots (off by default). */
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SETS, STATIONS, PLAIN, SONGS, seedStorage, mockApi, mini } from './fixtures/content/index.mjs';

const PAGE = 'http://127.0.0.1:8931';
const W = 720;
const H = 470;
const DRAWER = 300;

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
    id: 'platter', label: 'PLATTER', load: () => import('/js/skins/platter/skin.js'),
  });
};

async function boot(page, { set = SETS.normal, storage, viewport = { width: W, height: H } } = {}) {
  await page.setViewportSize(viewport);
  await page.addInitScript(AUDIO_STUB);
  await seedStorage(page, { ...set.storage, ...(storage || {}) });
  const seen = await mockApi(page, set);
  await page.goto(PAGE);
  await page.waitForFunction(() => !!window.__rrSkins);
  await page.evaluate(REGISTER);
  const active = await page.evaluate(() => window.__rrSkins.request('platter'));
  expect(active).toBe('platter');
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

async function openCrate(page) {
  await page.setViewportSize({ width: W, height: H + DRAWER });
  await R(page, 'browse').click();
  await expect(page.locator('#skinRoot .pl-crate')).toBeVisible();
}

async function goMini(page, on) {
  await page.setViewportSize(on ? { width: 250, height: 250 } : { width: W, height: H });
  await page.evaluate(async v => {
    document.body.classList.toggle('mini', v);
    (await import('/js/engine/snapshot.js')).publish({ mini: v });
  }, on);
  await page.waitForFunction(v => document.querySelector('#skinRoot .pl-host').classList.contains('pl-is-mini') === v, on);
}

const spinStyle = page => page.locator('#skinRoot .pl-full .pl-spin').evaluate(e => {
  const cs = getComputedStyle(e);
  return { name: cs.animationName, dur: cs.animationDuration, play: cs.animationPlayState, inline: e.getAttribute('style') || '' };
});
const armOf = page => page.locator('#skinRoot .pl-arm').getAttribute('data-arm');

const FULL_ROLES = ['play', 'stop', 'mute', 'volume', 'fav', 'scan', 'sleep', 'mini', 'pin', 'service',
  'picker', 'browse', 'station', 'song', 'status', 'meta', 'drag'];
const DRAWER_ROLES = ['list', 'search', 'more'];

test.describe('PLATTER skin', () => {
  test('mounts with every role marker exactly once; drag region; window buttons hidden outside Tauri', async ({ page }) => {
    await boot(page);
    for (const role of FULL_ROLES) await expect(R(page, role), role).toHaveCount(1);
    for (const role of DRAWER_ROLES) await expect(R(page, role), role).toHaveCount(1);
    await expect(R(page, 'preset')).toHaveCount(8);
    for (let i = 0; i < 8; i++) await expect(P(page, i)).toHaveCount(1);
    await expect(R(page, 'tab')).toHaveCount(4);
    for (const t of ['browse', 'faves', 'history', 'log']) await expect(page.locator(`#skinRoot [data-rr="tab"][data-tab="${t}"]`)).toHaveCount(1);
    await expect(R(page, 'filter')).toHaveCount(4);
    for (const f of ['country', 'tag', 'sort', 'bitrate']) await expect(page.locator(`#skinRoot [data-rr="filter"][data-filter="${f}"]`)).toHaveCount(1);
    for (const role of FULL_ROLES) await expect(R(page, role), role).toBeVisible();
    await expect(R(page, 'drag')).toHaveAttribute('data-tauri-drag-region', '');
    await expect(page.locator('#skinRoot .pl-wins').first()).toBeHidden();
    // the device is exactly 720×470
    const box = await page.locator('#skinRoot .pl-device').boundingBox();
    expect([box.width, box.height]).toEqual([W, H]);
    // the fader is the volume slider; nothing is labelled as a speed control
    await expect(R(page, 'volume')).toHaveAttribute('role', 'slider');
    await expect(R(page, 'volume')).toHaveAttribute('aria-label', 'Volume');
    await expect(R(page, 'volume')).toHaveAttribute('aria-orientation', 'vertical');
    const words = await page.evaluate(() => {
      const root = document.getElementById('skinRoot');
      const s = [root.innerText];
      for (const e of root.querySelectorAll('[title], [aria-label], [placeholder]')) s.push(e.title || '', e.getAttribute('aria-label') || '', e.getAttribute('placeholder') || '');
      return s.join('\n');
    });
    expect(words).not.toMatch(/rpm|33|45|pitch|scratch|seek|album|speed|record/i);
    // every clickable control has a name and data-sfx
    const bad = await page.evaluate(() => [...document.querySelectorAll('#skinRoot button')]
      .filter(b => !(b.getAttribute('aria-label') || b.textContent.trim()) || !b.hasAttribute('data-sfx'))
      .map(b => b.outerHTML));
    expect(bad).toEqual([]);
    // only one slider: the volume fader
    expect(await page.locator('#skinRoot [role="slider"]').count()).toBe(1);
    // CLASSIC hidden, one <audio>
    expect(await page.locator('.masthead').isVisible()).toBe(false);
    expect(await page.locator('audio').count()).toBe(1);
  });

  test('window buttons show (min + close, no maximise) when body.tauri', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => document.body.classList.add('tauri'));
    const wins = page.locator('#skinRoot .pl-full .pl-wins button');
    await expect(wins).toHaveCount(2);
    await expect(wins.nth(0)).toBeVisible();
    expect(await wins.evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')))).toEqual(['Minimise window', 'Close window']);
    // every top-strip control stays inside the plinth
    const out = await page.evaluate(() => [...document.querySelectorAll('#skinRoot .pl-top button')]
      .map(b => b.getBoundingClientRect()).filter(r => r.left < 0 || r.right > 720 || r.top < 0 || r.bottom > 30).length);
    expect(out).toBe(0);
  });

  test('tonearm and platter follow the transport: rest → cue → on the disc → rest', async ({ page }) => {
    await boot(page);
    // standby: arm parked, platter still, lamp dark
    expect(await armOf(page)).toBe('rest');
    expect((await spinStyle(page)).name).toBe('none');
    // tuning: arm swinging in, platter turning slowly
    await publish(page, { transport: 'tuning', station: { uuid: 'x', name: 'X' } });
    await expect.poll(() => armOf(page)).toBe('cue');
    await expect.poll(async () => (await spinStyle(page)).dur).toBe('7s');
    // on air: arm on the disc, 1.8 s per turn
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect.poll(() => armOf(page)).toBe('play');
    await expect.poll(async () => (await spinStyle(page)).name).toBe('pl-rev');
    expect((await spinStyle(page)).dur).toBe('1.8s');
    await expect(page.locator('#skinRoot .pl-full')).toHaveAttribute('data-transport', 'onair');
    // on air, the arm actually sits over the disc (its head inside the platter circle)
    await page.evaluate(() => document.body.classList.add('rr-still'));   // no transition: final position now
    const onDisc = await page.evaluate(() => {
      const p = document.querySelector('#skinRoot .pl-platter').getBoundingClientRect();
      const hd = document.querySelector('#skinRoot .pl-head').getBoundingClientRect();
      const cx = p.left + p.width / 2, cy = p.top + p.height / 2;
      const hx = hd.left + hd.width / 2, hy = hd.top + hd.height / 2;
      return Math.hypot(hx - cx, hy - cy) < p.width / 2 - 20;
    });
    expect(onDisc).toBe(true);
    // rr-still: platter still, arm keeps its position, no transition
    expect((await spinStyle(page)).name).toBe('none');
    expect(await armOf(page)).toBe('play');
    expect(await page.locator('#skinRoot .pl-arm').evaluate(e => getComputedStyle(e).transitionDuration)).toBe('0s');
    await page.evaluate(() => document.body.classList.remove('rr-still'));
    await expect.poll(async () => (await spinStyle(page)).name).toBe('pl-rev');
    // no signal: arm back to rest, red lamp, platter still
    await publish(page, { transport: 'nosignal' });
    await expect.poll(() => armOf(page)).toBe('rest');
    expect((await spinStyle(page)).name).toBe('none');
    const lamp = await page.locator('#skinRoot .pl-lamp').evaluate(e => getComputedStyle(e).backgroundColor);
    expect(lamp).toBe('rgb(255, 90, 72)');
    await expect(R(page, 'status')).toHaveText('NO SIGNAL');
    // pause (standby): rest, still
    await publish(page, { transport: 'standby', statusKind: 'pause' });
    await expect.poll(() => armOf(page)).toBe('rest');
    expect((await spinStyle(page)).name).toBe('none');
  });

  test('the platter cannot be dragged: a drag changes nothing, a click toggles play', async ({ page }) => {
    await boot(page);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    const plat = page.locator('#skinRoot .pl-platter');
    const b = await plat.boundingBox();
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    const before = await snap(page);
    const style0 = await spinStyle(page);
    // a circular drag across the disc (what a scratch / scrub would be)
    await page.mouse.move(cx + 80, cy);
    await page.mouse.down();
    for (let a = 0; a <= Math.PI; a += Math.PI / 12) await page.mouse.move(cx + 80 * Math.cos(a), cy + 80 * Math.sin(a));
    await page.mouse.up();
    await page.waitForTimeout(150);
    const after = await snap(page);
    expect([after.transport, after.playing, after.volume, after.muted, after.station.uuid])
      .toEqual([before.transport, before.playing, before.volume, before.muted, before.station.uuid]);
    const style1 = await spinStyle(page);
    expect(style1.inline).toBe(style0.inline);
    expect(style1.name).toBe('pl-rev');
    expect(style1.dur).toBe('1.8s');
    // a straight drag in standby leaves the disc's transform untouched too
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby');
    const t0 = await page.locator('#skinRoot .pl-full .pl-spin').evaluate(e => getComputedStyle(e).transform);
    await page.mouse.move(cx - 60, cy - 60);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy + 60, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    expect((await snap(page)).transport).toBe('standby');
    expect(await page.locator('#skinRoot .pl-full .pl-spin').evaluate(e => getComputedStyle(e).transform)).toBe(t0);
    // a plain click on the turntable toggles play / pause
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await plat.click({ position: { x: 60, y: b.height / 2 } });
    await waitSnap(page, s => s.transport === 'standby' && s.statusKind === 'pause');
    await plat.click({ position: { x: 60, y: b.height / 2 } });
    await waitSnap(page, s => s.transport === 'onair');
    // the platter is not a slider and is not draggable
    expect(await plat.getAttribute('role')).toBeNull();
    expect(await plat.getAttribute('draggable')).toBeNull();
  });

  test('record label = station name + codec/bitrate on the hashed colour', async ({ page }) => {
    await boot(page);
    await expect(page.locator('#skinRoot .pl-full .pl-lbl-name')).toHaveText('');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    const st = await snap(page);
    await expect(page.locator('#skinRoot .pl-full .pl-lbl-name')).toHaveText(st.station.name);
    await expect(page.locator('#skinRoot .pl-full .pl-lbl-name')).toHaveAttribute('title', st.station.name);
    await expect(page.locator('#skinRoot .pl-full .pl-lbl-meta')).toHaveText(`${st.station.codec.toUpperCase()} ${st.station.bitrate}K`);
    const ok = await page.evaluate(async uuid => {
      const { hashColor } = await import('/js/ui/color.js');
      const c = hashColor(uuid);
      const l = document.querySelector('#skinRoot .pl-full .pl-label');
      const rgb = hex => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
      return getComputedStyle(l).backgroundColor === rgb(c.bg) && getComputedStyle(l).color === rgb(c.fg);
    }, st.station.uuid);
    expect(ok).toBe(true);
    // no image anywhere on the device (no album art, no favicon as structure)
    expect(await page.locator('#skinRoot img').count()).toBe(0);
  });

  test('play / stop / mute / fader: wheel, keys, drag drive the snapshot', async ({ page }) => {
    await boot(page);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'true');
    await expect(R(page, 'station')).toHaveText(STATIONS.normal.name);
    await expect(R(page, 'status')).toHaveText('ON AIR');
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'standby' && s.statusKind === 'pause');
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'false');
    await expect(R(page, 'status')).toHaveText('PAUSED');
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby' && !s.station);
    await expect(R(page, 'status')).toHaveText('STANDBY');

    await R(page, 'mute').click();
    await waitSnap(page, s => s.muted === true);
    await expect(R(page, 'mute')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#skinRoot .pl-volval')).toHaveText('MUTED');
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
    await expect(page.locator('#skinRoot .pl-volval')).toHaveText(String(v0 - 1));
    // the thumb sits higher for a louder volume
    const thumbTop = () => page.locator('#skinRoot .pl-thumb').evaluate(e => e.getBoundingClientRect().top);
    const t1 = await thumbTop();
    await page.keyboard.press('PageUp');
    await waitSnap(page, (s, a) => s.volume === a, v0 + 9);
    expect(await thumbTop()).toBeLessThan(t1);
    // dragging the fader upward raises the volume
    const fb = await R(page, 'volume').boundingBox();
    await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2);
    await page.mouse.down();
    await page.mouse.move(fb.x + fb.width / 2, fb.y + fb.height / 2 - 40, { steps: 4 });
    await page.mouse.up();
    await waitSnap(page, (s, a) => s.volume > a, v0 + 9);
    // wheel over the deck (not on the fader) also changes the volume
    const v2 = (await snap(page)).volume;
    await page.mouse.move(480, 380);
    await page.mouse.wheel(0, 100);
    await waitSnap(page, (s, a) => s.volume === a, Math.max(0, v2 - 5));
  });

  test('presets: eight spines; click tunes, right-click and long-press store; states', async ({ page }) => {
    await boot(page);
    await expect(P(page, 5)).not.toHaveClass(/filled/);
    await expect(P(page, 5)).toContainText('P6');
    await expect(P(page, 0)).toHaveClass(/filled/);
    await expect(P(page, 1)).toContainText(PLAIN[0].name);
    // names run vertically at >= 10 px, truncate with an ellipsis, full name in the title
    const sp = await P(page, 1).locator('.pl-spine-t').evaluate(e => {
      const cs = getComputedStyle(e);
      return { wm: cs.writingMode, fs: parseFloat(cs.fontSize), to: cs.textOverflow };
    });
    expect(sp.wm).toBe('vertical-rl');
    expect(sp.fs).toBeGreaterThanOrEqual(10);
    expect(sp.to).toBe('ellipsis');
    await expect(P(page, 1)).toHaveAttribute('title', `P2 ${PLAIN[0].name}`);
    // spine colour = hashColor(uuid)
    const st = await snap(page);
    const ok = await page.evaluate(async uuid => {
      const { hashColor } = await import('/js/ui/color.js');
      const c = hashColor(uuid);
      const b = document.querySelector('#skinRoot [data-rr="preset"][data-slot="1"]');
      const rgb = hex => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
      return getComputedStyle(b).backgroundColor === rgb(c.bg) && getComputedStyle(b).color === rgb(c.fg);
    }, st.presets[1].uuid);
    expect(ok).toBe(true);

    await P(page, 1).click();
    await waitSnap(page, (s, a) => s.station && s.station.name === a && s.activePreset === 1, PLAIN[0].name);
    await expect(P(page, 1)).toHaveClass(/\bon\b/);
    await expect(P(page, 1)).toHaveAttribute('aria-pressed', 'true');

    await P(page, 5).click({ button: 'right' });
    await waitSnap(page, s => !!s.presets[5]);
    await expect(P(page, 5)).toHaveClass(/filled/);
    expect((await snap(page)).presets[5].name).toBe(PLAIN[0].name);

    // long press (600 ms) on slot 0 stores the current station there, and
    // the click that ends the press does NOT also tune
    await P(page, 0).hover();
    await page.mouse.down();
    await page.waitForTimeout(750);
    await page.mouse.up();
    await waitSnap(page, (s, a) => s.presets[0] && s.presets[0].name === a, PLAIN[0].name);
  });

  test('FAV, SCAN, SLEEP (cycle + minutes), PIN, SERVICE', async ({ page }) => {
    await boot(page);
    await expect(R(page, 'fav')).toBeDisabled();
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'fav').click();
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'false');
    await R(page, 'fav').click();
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => { window.__plays = 0; document.addEventListener('rr:play', () => window.__plays++); });
    await R(page, 'scan').click();
    await expect.poll(() => page.evaluate(() => window.__plays)).toBeGreaterThan(0);
    await R(page, 'sleep').click();
    await waitSnap(page, s => s.sleep.active && s.sleep.minutes === 15);
    await expect(page.locator('#skinRoot .pl-sleepmins')).toHaveText('15m');
    await R(page, 'sleep').click();
    await R(page, 'sleep').click();
    await R(page, 'sleep').click();
    await waitSnap(page, s => !s.sleep.active);
    await R(page, 'sleep').click({ button: 'right' });
    await expect(page.locator('#sleepPanel')).toBeVisible();
    await page.keyboard.press('Escape');
    await R(page, 'pin').click();
    await waitSnap(page, s => s.pinned === true);
    await expect(R(page, 'pin')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'service').click();
    await expect(page.locator('#servicePanel')).toBeVisible();
  });

  test('crate: sleeves in a grid (hashColor), LIST toggle, tabs, search, filters, hearts, keyboard', async ({ page }) => {
    const seen = await boot(page);
    await openCrate(page);
    await expect(R(page, 'browse')).toHaveAttribute('aria-expanded', 'true');
    const crate = await page.locator('#skinRoot .pl-crate').boundingBox();
    expect([crate.width, crate.height]).toEqual([W, DRAWER]);
    const list = R(page, 'list');
    await expect(list).toHaveClass(/sl-grid/);
    const sleeves = page.locator('#skinRoot [data-rr="list"] .pl-sleeve');
    await expect(sleeves).toHaveCount(SETS.normal.api.length);
    // 7 sleeves per row
    const tops = await sleeves.evaluateAll(es => es.slice(0, 8).map(e => Math.round(e.getBoundingClientRect().top)));
    expect(tops.slice(0, 7).every(t => t === tops[0])).toBe(true);
    expect(tops[7]).toBeGreaterThan(tops[0]);
    // sleeve colour = hashColor(uuid) exactly; name >= 11 px, clamped, title
    const ok = await page.evaluate(async () => {
      const { hashColor } = await import('/js/ui/color.js');
      const r = document.querySelector('#skinRoot [data-rr="list"] .pl-sleeve');
      const c = hashColor(r.dataset.uuid);
      const rgb = hex => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
      const name = r.querySelector('.pl-sl-name');
      return getComputedStyle(r).backgroundColor === rgb(c.bg) && getComputedStyle(r).color === rgb(c.fg)
        && parseFloat(getComputedStyle(name).fontSize) >= 11;
    });
    expect(ok).toBe(true);
    await expect(sleeves.first()).toHaveAttribute('title', STATIONS.normal.name);
    await expect(sleeves.first().locator('.pl-sl-meta')).toHaveText('NO · MP3 192K');
    // a meta line cut by its ellipsis (e.g. "AT · FLAC 1411K") keeps the full text in its title
    const metas = await page.locator('#skinRoot [data-rr="list"] .pl-sl-meta').evaluateAll(es => es.map(e => ({
      t: e.textContent, title: e.title, cut: e.scrollWidth > e.clientWidth })));
    expect(metas.some(m => m.t === 'AT · FLAC 1411K')).toBe(true);
    for (const m of metas) expect(m.title.startsWith(m.t), m.t).toBe(true);
    // click a sleeve → plays, active highlight
    await sleeves.nth(2).click();
    await waitSnap(page, (s, a) => s.station && s.station.name === a, PLAIN[1].name);
    await expect(sleeves.nth(2)).toHaveClass(/active/);
    // ♥ on the sleeve corner toggles a favourite in place
    const heart = sleeves.nth(2).locator('.pl-heart');
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
    // LIST toggle → dense rows, and back
    const view = page.locator('#skinRoot .pl-view');
    await expect(view).toHaveText('LIST');
    await view.click();
    await expect(list).not.toHaveClass(/sl-grid/);
    await expect(page.locator('#skinRoot [data-rr="list"] .pl-row')).toHaveCount(SETS.normal.api.length);
    await expect(view).toHaveText('GRID');
    await expect(view).toHaveAttribute('aria-pressed', 'true');
    await view.click();
    await expect(sleeves).toHaveCount(SETS.normal.api.length);
    // search (debounced) issues a name query
    await R(page, 'search').fill('jazz');
    await expect.poll(() => seen.searches.some(u => u.includes('name=jazz'))).toBe(true);
    // filters are filled from getFilterLists and drive the query
    const country = page.locator('#skinRoot [data-rr="filter"][data-filter="country"]');
    await expect.poll(() => country.locator('option').count()).toBeGreaterThan(2);
    await country.selectOption('DE');
    await expect.poll(() => seen.searches.some(u => u.includes('countrycode=DE'))).toBe(true);
    await page.locator('#skinRoot [data-rr="filter"][data-filter="sort"]').selectOption('votes');
    await expect.poll(() => seen.searches.some(u => u.includes('order=votes'))).toBe(true);
    await page.locator('#skinRoot [data-rr="filter"][data-filter="bitrate"]').selectOption('128');
    await expect.poll(() => seen.searches.some(u => u.includes('bitrateMin=128'))).toBe(true);
    const tag = page.locator('#skinRoot [data-rr="filter"][data-filter="tag"]');
    await tag.selectOption('jazz');
    await expect.poll(() => seen.searches.some(u => u.includes('tag=jazz'))).toBe(true);
    // tabs
    await page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]').click();
    await expect(page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]')).toHaveAttribute('aria-selected', 'true');
    await expect(sleeves).toHaveCount(SETS.normal.storage['rr.favorites'].length + 1);
    await page.locator('#skinRoot [data-rr="tab"][data-tab="history"]').click();
    await expect(sleeves.first()).toHaveAttribute('title', PLAIN[1].name);   // just played
    // LOG: song titles as rows; a click copies, never plays
    await page.locator('#skinRoot [data-rr="tab"][data-tab="log"]').click();
    const logRows = page.locator('#skinRoot [data-rr="list"] .pl-logrow');
    await expect(logRows).toHaveCount(SETS.normal.storage['rr.songs'].length);
    await expect(view).toBeDisabled();
    await expect(R(page, 'more')).toBeHidden();
    const playing = (await snap(page)).station.uuid;
    await logRows.first().click();
    await page.waitForTimeout(100);
    expect((await snap(page)).station.uuid).toBe(playing);
    // keyboard: list cursor while the crate is open
    await page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]').click();
    await page.locator('body').click({ position: { x: 700, y: 760 } });
    await page.keyboard.press('ArrowDown');
    await expect(sleeves.first()).toHaveClass(/selected/);
    await page.keyboard.press('Enter');
    await waitSnap(page, (s, a) => s.station && s.station.name === a, STATIONS.normal.name);
    // close
    await R(page, 'browse').click();
    await expect(page.locator('#skinRoot .pl-crate')).toBeHidden();
  });

  test('MORE pages through a 300-row result (LIST view for long searches)', async ({ page }) => {
    await boot(page, { set: { ...SETS.extremes.variants.rows300 } });
    await openCrate(page);
    // a scrolling grid: sleeves keep their size and never overlap
    const overlap = await page.locator('#skinRoot [data-rr="list"] .pl-sleeve').evaluateAll(es => {
      const r = es.map(e => e.getBoundingClientRect());
      let n = 0;
      for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
        if (Math.min(r[i].right, r[j].right) - Math.max(r[i].left, r[j].left) > 1
          && Math.min(r[i].bottom, r[j].bottom) - Math.max(r[i].top, r[j].top) > 1) n++;
      }
      return { n, h: Math.min(...r.map(x => x.height)), count: r.length };
    });
    expect(overlap).toEqual({ n: 0, h: 92, count: 30 });
    await page.locator('#skinRoot .pl-view').click();
    const rows = page.locator('#skinRoot [data-rr="list"] .pl-row');
    await expect(rows).toHaveCount(30);
    await expect(R(page, 'more')).toBeVisible();
    await R(page, 'more').click();
    await expect(rows).toHaveCount(60);
    await expect(page.locator('#skinRoot .pl-count')).toHaveText('60+ STATIONS');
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
    const fits = await R(page, 'song').evaluate(e => e.getBoundingClientRect().width <= e.parentElement.getBoundingClientRect().width + 0.5);
    expect(fits).toBe(true);
    await publish(page, { song: null });
    await expect(R(page, 'song')).toHaveText('No song title received');
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby');
    await expect(R(page, 'song')).toHaveText('');
    await publish(page, { transport: 'tuning', station: { uuid: 'x', name: 'X' }, song: null });
    await expect(R(page, 'song')).toHaveText('');
  });

  test('strip spectrum: drawn by frame() from the analyser on air, flat otherwise', async ({ page }) => {
    await boot(page);
    const lit = () => page.evaluate(() => {
      const c = document.querySelector('#skinRoot .pl-canvas');
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
      return { n, hidden: getComputedStyle(c).visibility === 'hidden' };
    });
    // the host's rAF loop calls frame() with the real (empty) analyser, so
    // feed a fake one through the same path while on air
    const fakeFrame = () => page.evaluate(async () => {
      const sk = (await import('/js/skins/platter/skin.js')).default;
      if (!sk.__real) sk.__real = sk.frame;
      const real = sk.__real;
      sk.frame = function (t) { return real.call(this, t, { bins: () => 64, read: a => { a.fill(180); return true; } }); };
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await fakeFrame();
    const on = await lit();
    expect(on.n).toBeGreaterThan(0);
    expect(on.hidden).toBe(false);
    // rr-still: canvas hidden (the flat baseline shows)
    await page.evaluate(() => document.body.classList.add('rr-still'));
    expect((await lit()).hidden).toBe(true);
    await page.evaluate(() => document.body.classList.remove('rr-still'));
    // off air: cleared and hidden
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport !== 'onair');
    const off = await lit();
    expect(off.n).toBe(0);
    expect(off.hidden).toBe(true);
    // a plain browser has no analyser data: frame() clears the strip
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(async () => {
      const sk = (await import('/js/skins/platter/skin.js')).default;
      sk.frame = sk.__real;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    expect((await lit()).n).toBe(0);
  });

  test('mini "the 45" 250×250: roles, click = play/pause, wheel = volume (rim arc), restore', async ({ page }) => {
    await boot(page);
    await goMini(page, true);
    await expect(page.locator('#skinRoot .pl-full')).toHaveCount(0);
    const mini = page.locator('#skinRoot .pl-mini');
    await expect(mini).toBeVisible();
    const box = await mini.boundingBox();
    expect([box.width, box.height]).toEqual([250, 250]);
    for (const role of ['play', 'stop', 'volume', 'mini', 'station', 'song', 'status', 'drag']) {
      await expect(R(page, role), role).toHaveCount(1);
    }
    for (const role of ['play', 'stop', 'volume', 'mini', 'status', 'drag', 'song']) await expect(R(page, role), role).toBeVisible();
    for (const role of ['preset', 'list', 'search', 'meta']) await expect(R(page, role), role).toHaveCount(0);
    await expect(R(page, 'drag')).toHaveAttribute('data-tauri-drag-region', '');
    await expect(R(page, 'volume')).toHaveAttribute('role', 'slider');
    await expect(R(page, 'status')).toHaveText('STANDBY');
    // every control inside 250×250 and, under Tauri, the window buttons too
    await page.evaluate(() => document.body.classList.add('tauri'));
    const out = await page.evaluate(() => [...document.querySelectorAll('#skinRoot .pl-mini button, #skinRoot .pl-mini [data-rr]')]
      .filter(e => e.getClientRects().length)
      .filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > 250 || r.bottom > 250; })
      .map(e => e.outerHTML.slice(0, 80)));
    expect(out).toEqual([]);
    await expect(page.locator('#skinRoot .pl-mini .pl-wins button')).toHaveCount(2);
    await page.evaluate(() => document.body.classList.remove('tauri'));
    // click the disc = play / pause
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'status')).toHaveText('ON AIR');
    await expect(R(page, 'station')).not.toHaveText('');
    await expect(R(page, 'song')).toHaveText('No song title received');
    await expect(R(page, 'play')).toHaveAttribute('aria-label', 'Pause');
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'standby' && s.statusKind === 'pause');
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    // a drag on the 45 does nothing
    await page.mouse.move(80, 125);
    await page.mouse.down();
    await page.mouse.move(170, 125, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    expect((await snap(page)).transport).toBe('onair');
    // wheel anywhere = volume; the rim arc follows; aria-valuenow too
    const v0 = (await snap(page)).volume;
    const arc0 = await page.locator('#skinRoot .pl-arc').evaluate(e => getComputedStyle(e).backgroundPosition);
    await page.mouse.move(125, 60);
    await page.mouse.wheel(0, -100);
    await waitSnap(page, (s, a) => s.volume === a, Math.min(100, v0 + 5));
    await expect(R(page, 'volume')).toHaveAttribute('aria-valuenow', String(Math.min(100, v0 + 5)));
    expect(await page.locator('#skinRoot .pl-arc').evaluate(e => getComputedStyle(e).backgroundPosition)).not.toBe(arc0);
    await R(page, 'volume').hover();
    await page.mouse.wheel(0, 100);
    await waitSnap(page, (s, a) => s.volume === a, v0);
    // song title on the 45
    await publish(page, { song: SONGS.normal });
    await expect(R(page, 'song')).toHaveText(SONGS.normal);
    // ←/→ step presets in mini (keyContext().mini)
    const before = (await snap(page)).station.name;
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('ArrowRight');
    await waitSnap(page, (s, a) => s.station && s.station.name !== a, before);
    // stop
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby' && !s.station);
    await goMini(page, false);
    await expect(page.locator('#skinRoot .pl-mini')).toHaveCount(0);
    await expect(R(page, 'preset')).toHaveCount(8);
  });

  test('F2 cycles WALNUT → MAPLE → SMOKE finishes', async ({ page }) => {
    await boot(page);
    const root = page.locator('#skinRoot > .skin-root');
    await expect(root).toHaveAttribute('data-finish', 'walnut');
    const wood0 = await root.evaluate(e => e.style.getPropertyValue('--pl-wood-a'));
    await page.locator('body').click({ position: { x: 300, y: 6 } });
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'maple');
    expect(await root.evaluate(e => e.style.getPropertyValue('--pl-wood-a'))).not.toBe(wood0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rr.finish')))).toEqual({ platter: 'maple' });
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'smoke');
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'walnut');
  });

  test('finishes: plinth text (brand plate) keeps >= 4.5:1 contrast', async ({ page }) => {
    await boot(page);
    const ratios = [];
    for (let i = 0; i < 3; i++) {
      ratios.push(await page.evaluate(async () => {
        const { contrast } = await import('/js/ui/color.js');
        const hex = c => '#' + c.match(/\d+/g).slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join('');
        const plate = getComputedStyle(document.querySelector('#skinRoot .pl-brand')).backgroundColor;
        const a = getComputedStyle(document.querySelector('#skinRoot .pl-brand-a')).color;
        const b = getComputedStyle(document.querySelector('#skinRoot .pl-brand-b')).color;
        return Math.min(contrast(hex(a), hex(plate)), contrast(hex(b), hex(plate)));
      }));
      await page.locator('body').click({ position: { x: 300, y: 6 } });
      await page.keyboard.press('F2');
    }
    for (const r of ratios) expect(r).toBeGreaterThanOrEqual(4.5);
  });

  test('long / Unicode names: textContent, dir=auto, <b> shown literally', async ({ page }) => {
    await boot(page, { set: SETS.unicode });
    await P(page, 5).click();   // Arabic
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'station')).toHaveText(STATIONS.arabic.name);
    await expect(R(page, 'station')).toHaveAttribute('dir', 'auto');
    await expect(page.locator('#skinRoot .pl-full .pl-lbl-name')).toHaveAttribute('dir', 'rtl');
    await openCrate(page);
    const html = page.locator('#skinRoot [data-rr="list"] .pl-sleeve', { hasText: '<b>' });
    await expect(html).toHaveCount(1);
    expect(await html.locator('b').count()).toBe(0);
  });

  test('missing metadata leaves no stray separators', async ({ page }) => {
    await boot(page, { set: SETS.missingMeta });
    await P(page, 5).click();   // BARE CARRIER
    await waitSnap(page, s => s.transport === 'onair');
    const label = await page.locator('#skinRoot .pl-full .pl-lbl-meta').textContent();
    expect(label).not.toMatch(/undefined|·|\b0K/);
    const meta = await R(page, 'meta').textContent();
    expect(meta).not.toMatch(/undefined|· ·|^ ·|· $| 0K/);
    await openCrate(page);
    const metas = await page.locator('#skinRoot [data-rr="list"] .pl-sl-meta').allTextContents();
    for (const m of metas) expect(m).not.toMatch(/undefined|· ·|^ ?·|· ?$|\b0K/);
  });

  test('switching CLASSIC → PLATTER → CLASSIC keeps the same <audio> playing', async ({ page }) => {
    await page.setViewportSize({ width: W, height: H });
    await page.addInitScript(AUDIO_STUB);
    await seedStorage(page, SETS.normal.storage);
    await mockApi(page, SETS.normal);
    await page.goto(PAGE);
    await page.waitForFunction(() => !!window.__rrSkins);
    await page.evaluate(st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })), STATIONS.normal);
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(() => { window.__a = document.querySelector('audio'); window.__sets = window.__srcSets; });
    await page.evaluate(REGISTER);
    await page.evaluate(() => window.__rrSkins.request('platter'));
    await expect(R(page, 'station')).toHaveText(STATIONS.normal.name);
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#skinRoot .pl-arm')).toHaveAttribute('data-arm', 'play');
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

  for (const setName of ['longNames', 'unicode']) {
    test(`sleeve and label names wrap only between words, never overflow, full name in title (${setName})`, async ({ page }) => {
      await boot(page, { set: SETS[setName] });
      await P(page, 0).click();
      await waitSnap(page, s => s.transport === 'onair');
      await openCrate(page);
      await expect(page.locator('#skinRoot [data-rr="list"] .pl-sleeve').first()).toBeVisible();
      const r = await page.evaluate(() => {
        const bad = [];
        const names = [...document.querySelectorAll('#skinRoot .pl-sl-name, #skinRoot .pl-full .pl-lbl-name')];
        for (const n of names) {
          const full = n.textContent;
          // the full name is in the title: the label's own, a sleeve's on its tile
          const titled = n.closest('.pl-sleeve') || n;
          if (titled.title !== full) bad.push(`title ≠ name: ${full.slice(0, 30)}`);
          const box = n.getBoundingClientRect();
          const cs = getComputedStyle(n);
          if (cs.wordBreak !== 'normal' || cs.overflowWrap !== 'normal') bad.push(`breaking allowed: ${cs.wordBreak}/${cs.overflowWrap}`);
          for (const w of n.querySelectorAll('.pl-w')) {
            const wb = w.getBoundingClientRect();
            if (!wb.height) continue;                                       // a clamped-away line
            if (wb.left < box.left - 0.5 || wb.right > box.right + 0.5) bad.push(`word overflows: ${w.textContent.slice(0, 30)}`);
            if (w.getClientRects().length !== 1 || getComputedStyle(w).whiteSpace !== 'nowrap') bad.push(`word split: ${w.textContent.slice(0, 30)}`);
          }
          // words appear in their original order with single spaces between
          if ([...n.querySelectorAll('.pl-w')].map(w => w.textContent).join(' ') !== full.split(/\s+/).filter(Boolean).join(' ')) bad.push(`words reordered: ${full.slice(0, 30)}`);
        }
        return { bad, n: names.length };
      });
      expect(r.n).toBeGreaterThan(5);
      expect(r.bad).toEqual([]);
      if (setName === 'longNames') {
        // the 60-character name without spaces: one word, ellipsized, never split
        const one = page.locator('#skinRoot .pl-sl-name', { hasText: STATIONS.long60NoSpaces.name });
        await expect(one).toHaveCount(1);
        await expect(page.locator('#skinRoot .pl-sleeve', { has: page.locator('.pl-sl-name', { hasText: STATIONS.long60NoSpaces.name }) })).toHaveAttribute('title', STATIONS.long60NoSpaces.name);
        const w = await one.locator('.pl-w').evaluate(e => ({ to: getComputedStyle(e).textOverflow, cut: e.scrollWidth > e.clientWidth }));
        expect(w).toEqual({ to: 'ellipsis', cut: true });
      }
      if (setName === 'unicode') {
        const rtl = page.locator('#skinRoot .pl-sl-name', { hasText: STATIONS.arabic.name });
        await expect(rtl).toHaveAttribute('dir', 'rtl');
      }
    });
  }

  /* MEASURED text contrast: every visible text box in full / crate (grid +
     list + log) / mini, every finish, the four transport states. The text
     colour is made transparent, the page is screenshotted, and every
     background pixel inside each text box (inset 1 px against glyph-edge
     antialiasing) is tested against the text colour (alpha × ancestor
     opacity blended in); the LOWEST ratio per box counts. Floor 4.5:1, 3:1
     only for large text (>= 24 px, or >= 18.66 px bold).
     PLATTER_CONTRAST=1 prints the worst 10. */
  test('measured text contrast >= 4.5:1 in every finish, layout and transport state', async ({ page }) => {
    test.setTimeout(120000);
    await boot(page, { set: SETS.normal });
    await page.evaluate(() => document.body.classList.add('rr-still'));
    const decoder = await page.context().newPage();
    await decoder.goto('about:blank');
    const HIDE = '#skinRoot *, #skinRoot *::before, #skinRoot *::after, #skinRoot *::placeholder '
      + '{ color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }';

    const collect = () => page.evaluate(() => {
      const root = document.getElementById('skinRoot');
      const out = [];
      const vis = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
      const opac = el => { let o = 1; for (let e = el; e && e !== document.documentElement; e = e.parentElement) o *= Number(getComputedStyle(e).opacity); return o; };
      const clipOf = el => {
        let c = { l: 0, t: 0, r: innerWidth, b: innerHeight };
        for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
          const cs = getComputedStyle(e);
          if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
          const r = e.getBoundingClientRect();
          c = { l: Math.max(c.l, r.left), t: Math.max(c.t, r.top), r: Math.min(c.r, r.right), b: Math.min(c.b, r.bottom) };
        }
        return c;
      };
      const rgba = s => { const m = s.match(/[\d.]+/g).map(Number); return [m[0], m[1], m[2], m.length > 3 ? m[3] : 1]; };
      const add = (el, label, color, rects, cs) => {
        const c = clipOf(el);
        const rs = rects.map(r => ({ l: Math.max(r.left, c.l), t: Math.max(r.top, c.t), r: Math.min(r.right, c.r), b: Math.min(r.bottom, c.b) }))
          .filter(r => r.r - r.l >= 3 && r.b - r.t >= 3);
        if (!rs.length) return;
        out.push({
          label: String(label).replace(/\s+/g, ' ').trim().slice(0, 32), cls: String(el.className || el.tagName).split(' ')[0],
          color: rgba(color), op: opac(el), size: parseFloat(cs.fontSize), bold: Number(cs.fontWeight) >= 700, rects: rs,
        });
      };
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement;
        if (!n.nodeValue.trim() || !el || !vis(el) || el.closest('select, option')) continue;
        const range = document.createRange();
        range.selectNodeContents(n);
        const cs = getComputedStyle(el);
        add(el, n.nodeValue, cs.color, [...range.getClientRects()], cs);
      }
      for (const el of root.querySelectorAll('*')) {
        if (!vis(el)) continue;
        const b = getComputedStyle(el, '::before');
        if (/^["']/.test(b.content) && b.content.length > 2) {
          // generated text has no range: estimate its glyph box inside the element
          const r = el.getBoundingClientRect();
          const fs = parseFloat(b.fontSize);
          const tw = Math.min(r.width, (b.content.length - 2) * fs * 0.62);
          const th = Math.min(r.height, fs * 1.3);
          const ta = getComputedStyle(el).textAlign;
          const x = ta === 'center' ? r.left + (r.width - tw) / 2 : r.left;
          add(el, b.content, b.color, [{ left: x, top: r.top, right: x + tw, bottom: r.top + th }], b);
        }
        if (el.matches('select')) {
          const r = el.getBoundingClientRect();
          const o = el.options[el.selectedIndex];
          add(el, o ? o.text : '', getComputedStyle(el).color,
            [{ left: r.left + 4, top: r.top + 5, right: r.right - 20, bottom: r.bottom - 5 }], getComputedStyle(el));
        }
        if (el.matches('input[placeholder]') && !el.value) {
          const r = el.getBoundingClientRect();
          const p = getComputedStyle(el, '::placeholder');
          add(el, el.placeholder, p.color, [{ left: r.left + 8, top: r.top + 5, right: r.left + 8 + el.placeholder.length * 6, bottom: r.bottom - 5 }], p);
        }
      }
      return out;
    });

    const measure = async where => {
      const items = await collect();
      const tag = await page.addStyleTag({ content: HIDE });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const png = (await page.screenshot({ animations: 'disabled' })).toString('base64');
      await tag.evaluate(e => e.remove());
      const res = await decoder.evaluate(async ({ png, items }) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + png;
        await img.decode();
        const cv = document.createElement('canvas');
        cv.width = img.width;
        cv.height = img.height;
        const g = cv.getContext('2d');
        g.drawImage(img, 0, 0);
        const px = g.getImageData(0, 0, cv.width, cv.height).data;
        const lin = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
        const lum = (r, gg, b) => 0.2126 * lin(r) + 0.7152 * lin(gg) + 0.0722 * lin(b);
        return items.map(it => {
          const a = it.color[3] * it.op;
          let worst = 99;
          let at = null;
          for (const r of it.rects) {
            for (let y = Math.ceil(r.t + 1); y < Math.floor(r.b - 1); y++) {
              for (let x = Math.ceil(r.l + 1); x < Math.floor(r.r - 1); x++) {
                if (x < 0 || y < 0 || x >= cv.width || y >= cv.height) continue;
                const i = (y * cv.width + x) * 4;
                const br = px[i], bg = px[i + 1], bb = px[i + 2];
                const l1 = lum(a * it.color[0] + (1 - a) * br, a * it.color[1] + (1 - a) * bg, a * it.color[2] + (1 - a) * bb);
                const l2 = lum(br, bg, bb);
                const c = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
                if (c < worst) { worst = c; at = [br, bg, bb]; }
              }
            }
          }
          return { ...it, worst, at };
        }).filter(x => x.at);
      }, { png, items });
      return res.map(r => ({
        where, label: r.label, cls: r.cls, ratio: Math.round(r.worst * 100) / 100,
        floor: (r.size >= 24 || (r.size >= 18.66 && r.bold)) ? 3 : 4.5,
        text: `rgba(${r.color.map(v => Math.round(v * 100) / 100).join(',')})x${Math.round(r.op * 100) / 100}`, bg: `rgb(${r.at.join(',')})`,
      }));
    };

    const states = {
      standby: async () => { await R(page, 'stop').click(); await waitSnap(page, s => s.transport === 'standby' && !s.station); },
      onair: async () => {
        await P(page, 1).click();
        await waitSnap(page, s => s.transport === 'onair');
        await publish(page, { song: SONGS.normal });
      },
      tuning: async () => { await publish(page, { transport: 'tuning', statusKind: 'buf', song: null }); },
      nosignal: async () => { await publish(page, { transport: 'nosignal', statusKind: 'err', song: null }); },
    };
    const all = [];
    for (let f = 0; f < 3; f++) {
      const finish = await page.locator('#skinRoot > .skin-root').getAttribute('data-finish');
      for (const name of ['standby', 'onair', 'tuning', 'nosignal']) {
        await states[name]();
        all.push(...await measure(`${finish} full ${name}`));
        await goMini(page, true);
        all.push(...await measure(`${finish} mini ${name}`));
        await goMini(page, false);
      }
      // the crate: sleeves, dense rows and the song log (on air, so a row is active)
      await states.onair();
      await openCrate(page);
      all.push(...await measure(`${finish} crate grid`));
      await page.locator('#skinRoot .pl-view').click();
      all.push(...await measure(`${finish} crate list`));
      await page.locator('#skinRoot [data-rr="tab"][data-tab="log"]').click();
      all.push(...await measure(`${finish} crate log`));
      await page.locator('#skinRoot [data-rr="tab"][data-tab="browse"]').click();
      await page.locator('#skinRoot .pl-view').click();
      await R(page, 'browse').click();
      await page.setViewportSize({ width: W, height: H });
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.keyboard.press('F2');
    }
    await decoder.close();
    all.sort((a, b) => (a.ratio - a.floor) - (b.ratio - b.floor));
    if (process.env.PLATTER_CONTRAST) {
      const seen = new Set();
      const distinct = all.filter(x => { const k = x.cls + x.text + x.bg; if (seen.has(k)) return false; seen.add(k); return true; });
      console.log(distinct.slice(0, 10).map(x => `${x.ratio}:1 (floor ${x.floor}) ${x.cls} "${x.label}" ${x.text} on ${x.bg} — ${x.where}`).join('\n'),
        `\n${all.length} text boxes measured`);
    }
    expect(all.length).toBeGreaterThan(300);
    const bad = all.filter(x => x.ratio < x.floor);
    expect(bad, 'text below its contrast floor').toEqual([]);
  });

  test('review screenshots (PLATTER_SHOTS=<dir>)', async ({ page }) => {
    const dir = process.env.PLATTER_SHOTS;
    test.skip(!dir, 'set PLATTER_SHOTS to write review screenshots');
    mkdirSync(dir, { recursive: true });
    await boot(page, { set: SETS.normal });
    await page.evaluate(() => document.body.classList.add('tauri'));
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await page.evaluate(() => document.body.classList.add('rr-still'));   // arm settled, label upright
    // a steady fake spectrum (plain browser: no analyser data) and the disc
    // paused mid-turn so the label reads in the shot
    await page.evaluate(async () => {
      const sk = (await import('/js/skins/platter/skin.js')).default;
      const real = sk.frame;
      const bins = new Uint8Array(64).map((_, i) => 60 + ((i * 53) % 150));
      sk.frame = function (t) { return real.call(this, t, { bins: () => 64, read: a => { a.set(bins); return true; } }); };
      document.body.classList.remove('rr-still');
      document.querySelector('#skinRoot .pl-full .pl-spin').style.animationPlayState = 'paused';
    });
    await page.waitForTimeout(1300);
    await page.screenshot({ path: join(dir, 'platter-full-onair.png') });
    // tonearm states: standby | tuning | on air | no signal, composited by the caller
    for (const [name, p] of [['tuning', { transport: 'tuning', statusKind: 'buf', song: null }],
      ['nosignal', { transport: 'nosignal', statusKind: 'err' }], ['standby', { transport: 'standby', statusKind: 'pause' }]]) {
      await publish(page, p);
      await page.waitForTimeout(1300);
      await page.screenshot({ path: join(dir, `platter-arm-${name}.png`) });
    }
    await R(page, 'stop').click();
    await openCrate(page);
    await page.screenshot({ path: join(dir, 'platter-crate.png') });
    await page.locator('#skinRoot .pl-view').click();
    await page.screenshot({ path: join(dir, 'platter-crate-list.png') });
    await R(page, 'browse').click();
    await page.setViewportSize({ width: W, height: H });
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await goMini(page, true);
    await page.screenshot({ path: join(dir, 'platter-mini.png') });
    await goMini(page, false);
    await page.locator('body').click({ position: { x: 300, y: 6 } });
    await page.keyboard.press('F2');
    await page.waitForTimeout(1300);
    await page.screenshot({ path: join(dir, 'platter-full-maple.png') });
    await page.keyboard.press('F2');
    await page.screenshot({ path: join(dir, 'platter-full-smoke.png') });
  });
});

/* Phase 3 carry-overs (C1): bidi word order, mini keyboard after a drag,
   uuidOf for the label colour, cached 2D context, one title per sleeve,
   long-press + contextmenu stores once, the full ARIA tab pattern */
const MIXED = [STATIONS.mixedDir, STATIONS.mixedDirLtr];
const MIXED_SET = {
  api: [...MIXED, ...PLAIN.slice(0, 5)],
  storage: {
    ...SETS.normal.storage,
    'rr.presets': [mini(STATIONS.mixedDir), mini(STATIONS.mixedDirLtr), null, null, null, null, null, null],
  },
};

/* the visual left-to-right order of a name's word boxes vs the browser's own
   rendering of the same string in a plain span with the same dir. The name
   is held on one line for the comparison (bidi order is per line). */
const wordOrder = (page, sel, name) => page.evaluate(({ sel, name }) => {
  const n = [...document.querySelectorAll(sel)].find(e => e.textContent.replace(/\s+/g, ' ').trim() === name);
  if (!n) return { missing: sel };
  const old = n.style.whiteSpace;
  n.style.whiteSpace = 'nowrap';
  const words = [...n.querySelectorAll('.pl-w')].map(w => ({ t: w.textContent, x: w.getBoundingClientRect().left }));
  n.style.whiteSpace = old;
  const ref = document.createElement('span');
  ref.dir = n.dir;
  ref.textContent = name;
  const cs = getComputedStyle(n);
  Object.assign(ref.style, { position: 'fixed', left: '0', top: '-500px', whiteSpace: 'nowrap', font: cs.font, letterSpacing: cs.letterSpacing });
  document.body.appendChild(ref);
  const tn = ref.firstChild;
  const refWords = [];
  for (const m of name.matchAll(/\S+/g)) {
    const r = document.createRange();
    r.setStart(tn, m.index);
    r.setEnd(tn, m.index + m[0].length);
    refWords.push({ t: m[0], x: r.getBoundingClientRect().left });
  }
  ref.remove();
  const order = a => a.slice().sort((p, q) => p.x - q.x).map(w => w.t);
  return { dir: n.dir, skin: order(words), ref: order(refWords) };
}, { sel, name });

test.describe('PLATTER carry-overs (Phase 3 gate)', () => {
  test('mixed-direction names: word order matches the browser\'s own bidi in label, mini and sleeve', async ({ page }) => {
    await boot(page, { set: MIXED_SET });
    await openCrate(page);
    await expect(page.locator('#skinRoot [data-rr="list"] .pl-sleeve')).toHaveCount(MIXED_SET.api.length);
    const seen = [];
    for (const st of MIXED) seen.push(['sleeve', st.name, await wordOrder(page, '#skinRoot .pl-sl-name', st.name)]);
    for (const [i, st] of MIXED.entries()) {
      await P(page, i).click();
      await waitSnap(page, (s, a) => s.station && s.station.name === a && s.transport === 'onair', st.name);
      seen.push(['label', st.name, await wordOrder(page, '#skinRoot .pl-full .pl-lbl-name', st.name)]);
      await goMini(page, true);
      seen.push(['mini', st.name, await wordOrder(page, '#skinRoot .pl-45-name', st.name)]);
      await goMini(page, false);
    }
    for (const [where, name, r] of seen) {
      expect(r.missing, `${where}: ${name}`).toBeUndefined();
      expect(r.dir, `${where} dir: ${name}`).toBe(name === STATIONS.mixedDir.name ? 'rtl' : 'ltr');
      expect(r.skin, `${where}: ${name}`).toEqual(r.ref);
    }
    // the Latin words of the RTL name read "BBC World", not "World BBC"
    const rtlLabel = seen.find(x => x[0] === 'label' && x[1] === STATIONS.mixedDir.name)[2];
    expect(rtlLabel.skin.indexOf('BBC')).toBeLessThan(rtlLabel.skin.indexOf('World'));
  });

  test('mini: Enter on the 45 toggles after a drag that ended outside it', async ({ page }) => {
    await boot(page);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await goMini(page, true);
    const disc = page.locator('#skinRoot .pl-45');
    const b = await disc.boundingBox();
    const out = await page.evaluate(() => {
      const d = document.querySelector('#skinRoot .pl-45');
      for (let y = innerHeight - 2; y > 0; y -= 4) for (let x = 2; x < innerWidth; x += 4) {
        const e = document.elementFromPoint(x, y);
        if (e && !d.contains(e)) return { x, y };
      }
      return null;
    });
    expect(out).not.toBeNull();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(out.x, out.y, { steps: 12 });
    await page.mouse.up();
    expect((await snap(page)).transport).toBe('onair');      // the drag did nothing
    await disc.focus();
    await page.keyboard.press('Enter');
    await waitSnap(page, s => s.transport !== 'onair');
    await expect(disc).toHaveAttribute('aria-pressed', 'false');
  });

  test('disc label colour = hashColor(uuidOf(station)) for a raw API record (stationuuid only)', async ({ page }) => {
    await boot(page);
    const raw = { stationuuid: 'fx-raw-label', name: 'RAW RECORD FM', codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.example/raw.mp3' };
    await publish(page, { station: raw });
    const ok = await page.evaluate(async uuid => {
      const { hashColor } = await import('/js/ui/color.js');
      const c = hashColor(uuid);
      const l = document.querySelector('#skinRoot .pl-full .pl-label');
      const rgb = hex => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
      return { bg: getComputedStyle(l).backgroundColor, want: rgb(c.bg) };
    }, raw.stationuuid);
    expect(ok.bg).toBe(ok.want);
  });

  test('frame() draws with the 2D context cached at mount (no getContext per frame)', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
      const cv = document.querySelector('#skinRoot .pl-canvas');
      let calls = 0;
      const real = cv.getContext.bind(cv);
      cv.getContext = (...a) => { calls++; return real(...a); };
      const skin = (await import('/js/skins/platter/skin.js')).default;
      const an = { bins: () => 64, read: b => { b.fill(200); return true; } };
      for (let i = 0; i < 10; i++) skin.frame(i * 16, an);
      const during = calls;
      const px = real('2d').getImageData(0, 0, cv.width, cv.height).data;
      let lit = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i]) lit++;
      return { during, lit };
    });
    expect(r.during).toBe(0);
    expect(r.lit).toBeGreaterThan(0);
  });

  test('a sleeve carries its title once (on the tile, not again on the name)', async ({ page }) => {
    await boot(page);
    await openCrate(page);
    const sleeves = page.locator('#skinRoot [data-rr="list"] .pl-sleeve');
    await expect(sleeves.first()).toBeVisible();
    const r = await sleeves.evaluateAll(els => els.map(e => ({
      tile: e.getAttribute('title'), name: e.querySelector('.pl-sl-name').getAttribute('title'), text: e.querySelector('.pl-sl-name').textContent,
    })));
    expect(r.length).toBeGreaterThan(3);
    for (const s of r) {
      expect(s.tile).toBe(s.text);
      expect(s.name).toBeNull();
    }
  });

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
    const fire = (slot, type) => page.evaluate(({ slot, type }) => {
      const b = document.querySelector(`#skinRoot [data-rr="preset"][data-slot="${slot}"]`);
      const o = { bubbles: true, cancelable: true, button: type === 'contextmenu' ? 2 : 0, pointerType: 'touch', pointerId: 7, isPrimary: true };
      b.dispatchEvent(type === 'contextmenu' ? new MouseEvent(type, o) : new PointerEvent(type, o));
    }, { slot, type });
    // one plain right-click = one store; count its writes
    await fire(5, 'contextmenu');
    const one = await writes();
    expect(one).toBeGreaterThan(0);
    // touch: press, the 600 ms timer stores, then the OS contextmenu, then up
    await fire(6, 'pointerdown');
    await page.waitForTimeout(650);
    await fire(6, 'contextmenu');
    await fire(6, 'pointerup');
    expect(await writes()).toBe(2 * one);
    // the next right-click on that spine is a new press: it stores
    await fire(6, 'contextmenu');
    expect(await writes()).toBe(3 * one);
  });

  test('crate tabs: tablist / tab / tabpanel, roving tabindex, ←/→ Home/End (global keys untouched)', async ({ page }) => {
    await boot(page);
    await openCrate(page);
    const tab = id => page.locator(`#skinRoot [data-rr="tab"][data-tab="${id}"]`);
    const ids = ['browse', 'faves', 'history', 'log'];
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
    await expect(page.locator('#skinRoot [data-rr="list"] .pl-sleeve')).toHaveCount(SETS.normal.storage['rr.favorites'].length);
    await page.keyboard.press('End');
    await expectSel('log', true);
    await page.keyboard.press('ArrowRight');       // wraps
    await expectSel('browse', true);
    await page.keyboard.press('ArrowLeft');        // wraps back
    await expectSel('log', true);
    await page.keyboard.press('Home');
    await expectSel('browse', true);
    for (const id of ids) await expect(tab(id)).toHaveCount(1);
    // the tab keys never reached the global key map (no preset step, no volume)
    expect(await page.evaluate(() => window.__winKeys)).toBe(0);
    const after = await snap(page);
    expect([after.activePreset, after.volume, after.station && after.station.name])
      .toEqual([before.activePreset, before.volume, before.station && before.station.name]);
    // a click selects too and moves the roving tabindex
    await tab('history').click();
    await expectSel('history');
  });
});

/* T5.3: a long press that ended by pointerleave (no click) must not swallow
   the next KEYBOARD click on that slot (click.detail === 0) */
test.describe('PLATTER review fixes (T5.3)', () => {
  test('keyboard Enter on a preset tunes after a long press that ended by pointerleave', async ({ page }) => {
    await boot(page);
    const slot = i => page.locator(`#skinRoot [data-rr="preset"][data-slot="${i}"]`);
    await slot(1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(() => {
      window.__kp = 0;
      document.addEventListener('rr:play', () => { window.__kp++; });
    });
    const fire = (i, type) => page.evaluate(({ i, type }) => {
      const b = document.querySelector(`#skinRoot [data-rr="preset"][data-slot="${i}"]`);
      b.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', pointerId: 1, isPrimary: true }));
    }, { i, type });
    await fire(3, 'pointerdown');
    await page.waitForTimeout(700);                    // long press: stores, no click follows
    await fire(3, 'pointerleave');
    await waitSnap(page, (s, a) => s.presets[3] && s.presets[3].name === a, PLAIN[0].name);
    await slot(3).focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__kp), 'the keyboard click is not swallowed').toBe(1);
  });
});

/* ---------------------------------------------------------------- */
/* pixel-art rules (the DECK redraw recipe, adapted to PLATTER)      */
/* ---------------------------------------------------------------- */

const SPRITES = '/js/skins/platter/sprites/';

/* every element inside the skin root (incl. ::before/::after): blur radius of
   box-shadow / text-shadow, filter / backdrop-filter, radial gradients,
   masks, border-radius, and the font family of text-bearing elements */
const pixelAudit = page => page.evaluate(sprites => {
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
      if (/radial-gradient|conic-gradient\(from/.test(cs.backgroundImage)) out.push(`smooth radial/conic gradient on ${w}`);
      if (cs.maskImage && cs.maskImage !== 'none') out.push(`mask on ${w}`);
      if (parseFloat(cs.borderTopLeftRadius) > 0 || parseFloat(cs.borderBottomRightRadius) > 0) out.push(`border-radius on ${w}`);
      const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim()) || (pseudo && cs.content && cs.content !== '""');
      const first = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      if (hasText || el.matches('input, select')) fams.add(first);
      if ((hasText || el.matches('input, select')) && !/^(Press Start 2P|VT323)$/.test(first)) out.push(`font "${first}" on ${w}`);
    }
  }
  /* sprites: pixelated, same-origin */
  for (const el of root.querySelectorAll('.pl-device, .pl-platter, .pl-spin, .pl-arm, .pl-pivot, .pl-arc, .pl-sl-disc')) {
    const cs = getComputedStyle(el);
    if (cs.imageRendering !== 'pixelated') out.push(`sprite not pixelated: ${name(el)}`);
    if (!cs.backgroundImage.includes(location.origin + sprites)) out.push(`sprite not same-origin: ${name(el)} ${cs.backgroundImage}`);
  }
  return { out, fams: [...fams].sort() };
}, SPRITES);

/* every box of the drawn parts (not text runs) on the 2 px art grid */
const gridAudit = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const odd = v => Math.abs(Math.round(v) - v) > 0.01 || Math.round(v) % 2 !== 0;
  const parts = root.querySelectorAll('.pl-device, .pl-device *, .pl-crate, .pl-bar, .pl-tabs, .pl-tab, .pl-search, .pl-filter, .pl-list, .pl-sleeve, .pl-sl-disc, .pl-mini, .pl-mini *');
  for (const el of parts) {
    if (!el.getClientRects().length) continue;
    const bb = el.getBoundingClientRect();
    if (!bb.width || !bb.height) continue;                                              // empty readout
    if ([...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue;   // text runs: font metrics
    if (el.closest('.pl-lbl-text, .pl-mid, .pl-ic, .pl-wins') || el.matches('.pl-btn > span, .pl-run, .pl-w, .pl-spine-t')) continue;
    if ([bb.left, bb.top, bb.width, bb.height].some(odd)) out.push(`${el.className} @ ${bb.left},${bb.top} ${bb.width}x${bb.height}`);
  }
  return out;
});

test.describe('PLATTER pixel rules', () => {
  test('no blur, no radius, no smooth radial, only Press Start 2P / VT323 — full, on air, every finish, crate, mini', async ({ page }) => {
    await boot(page);
    const all = [];
    const famsSeen = new Set();
    const run = async where => { const r = await pixelAudit(page); all.push(...r.out.map(x => `${where}: ${x}`)); r.fams.forEach(f => famsSeen.add(f)); };
    await run('standby');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await run('on air walnut');
    await page.locator('body').click({ position: { x: 300, y: 6 } });
    await page.keyboard.press('F2');
    await run('on air maple');
    await page.keyboard.press('F2');
    await run('on air smoke');
    await openCrate(page);
    await run('crate grid');
    await page.locator('#skinRoot .pl-view').click();
    await run('crate list');
    await page.locator('#skinRoot [data-rr="tab"][data-tab="log"]').click();
    await run('crate log');
    await R(page, 'browse').click();
    await goMini(page, true);
    await run('mini');
    expect(all).toEqual([]);
    expect([...famsSeen].sort()).toEqual(['Press Start 2P', 'VT323']);
    expect(await page.evaluate(() => ['8px "Press Start 2P"', '20px VT323'].map(f => document.fonts.check(f)))).toEqual([true, true]);
  });

  test('every drawn part sits on the 2 px art grid (full in each arm state and volume, crate, mini)', async ({ page }) => {
    await boot(page);
    expect(await gridAudit(page)).toEqual([]);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    expect(await gridAudit(page)).toEqual([]);
    await publish(page, { transport: 'tuning' });
    expect(await gridAudit(page)).toEqual([]);
    for (const v of [0, 33, 61, 100]) {
      await publish(page, { volume: v });
      expect(await gridAudit(page), `volume ${v}`).toEqual([]);
    }
    await openCrate(page);
    expect(await gridAudit(page)).toEqual([]);
    await R(page, 'browse').click();
    await goMini(page, true);
    expect(await gridAudit(page)).toEqual([]);
  });

  test('sprites are small, same-origin PNGs drawn at art resolution (2x display)', async ({ page }) => {
    await boot(page);
    const names = ['platter', 'record', 'record45', 'arm', 'pivot', 'arc', 'sleeve-disc', 'wood-walnut', 'wood-maple', 'wood-smoke'];
    const info = await page.evaluate(async ([dir, names]) => {
      const out = {};
      for (const n of names) {
        const b = await (await fetch(`${dir}${n}.png`)).blob();
        const bmp = await createImageBitmap(b);
        out[n] = { bytes: b.size, w: bmp.width, h: bmp.height };
      }
      return out;
    }, [SPRITES, names]);
    const total = Object.values(info).reduce((s, x) => s + x.bytes, 0);
    expect(total).toBeLessThan(200 * 1024);
    expect(info.record).toEqual(expect.objectContaining({ w: 16 * 162, h: 162 }));    // 16 frames
    expect(info.record45).toEqual(expect.objectContaining({ w: 16 * 100, h: 100 }));
    expect(info.arm).toEqual(expect.objectContaining({ w: 3 * 100, h: 158 }));         // rest / cue / play
    expect(info.arc).toEqual(expect.objectContaining({ w: 21 * 100, h: 200 }));        // 0..20 segments x normal/muted
    expect(info.platter).toEqual(expect.objectContaining({ w: 178, h: 178 }));
    // displayed at exactly 2 CSS px per art pixel
    const sizes = await page.evaluate(() => Object.fromEntries(['.pl-platter', '.pl-spin', '.pl-arm', '.pl-pivot', '.pl-device']
      .map(s => [s, getComputedStyle(document.querySelector('#skinRoot ' + s)).backgroundSize.split(', ').pop()])));
    expect(sizes).toEqual({ '.pl-platter': '356px 356px', '.pl-spin': '5184px 324px', '.pl-arm': '600px 316px', '.pl-pivot': '64px 64px', '.pl-device': '192px 96px' });
  });

  test('stepped motion: disc steps(16), arm whole frames without transition, lamp step-end, fader 2 px, rim whole segments', async ({ page }) => {
    await boot(page);
    const spinTf = () => page.locator('#skinRoot .pl-full .pl-spin').evaluate(e => getComputedStyle(e).animationTimingFunction);
    const armPos = () => page.locator('#skinRoot .pl-arm').evaluate(e => getComputedStyle(e).backgroundPosition);
    expect(await armPos()).toBe('0px 0px');
    await publish(page, { transport: 'tuning', station: { uuid: 'x', name: 'X' } });
    await expect.poll(spinTf).toBe('steps(16)');
    expect(await armPos()).toBe('-200px 0px');
    expect(await page.locator('#skinRoot .pl-lamp').evaluate(e => getComputedStyle(e).animationTimingFunction)).toBe('steps(1)');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect.poll(spinTf).toBe('steps(16)');
    expect(await armPos()).toBe('-400px 0px');
    expect(await page.locator('#skinRoot .pl-arm').evaluate(e => getComputedStyle(e).transitionDuration)).toBe('0s');
    // the disc never turns as a transform (that would leave the grid): frames only
    expect(await page.locator('#skinRoot .pl-full .pl-spin').evaluate(e => getComputedStyle(e).transform)).toBe('none');
    // the fader cap moves in 2 px steps only
    for (const v of [1, 37, 62, 99]) {
      await publish(page, { volume: v });
      const top = await page.locator('#skinRoot .pl-thumb').evaluate(e => parseFloat(getComputedStyle(e).top));
      expect(top % 2, `volume ${v}`).toBe(0);
    }
    // mini rim: one whole frame per 5 volume, muted = the grey row
    await goMini(page, true);
    const arc = () => page.locator('#skinRoot .pl-arc').evaluate(e => getComputedStyle(e).backgroundPosition);
    await publish(page, { volume: 62, muted: false });
    expect(await arc()).toBe('-2400px 0px');
    await publish(page, { volume: 100, muted: true });
    expect(await arc()).toBe('-4000px -200px');
    // rr-still: nothing animates
    await page.evaluate(() => document.body.classList.add('rr-still'));
    expect(await page.locator('#skinRoot .pl-mini .pl-spin').evaluate(e => getComputedStyle(e).animationName)).toBe('none');
  });
});

/* PX_SHOTS=<dir>: the pixel redraw's review shots + old (baseline) vs new */
test.describe('PLATTER pixel review screenshots', () => {
  test.use({ deviceScaleFactor: 1 });
  test('full on air (walnut, maple, smoke), tonearm composite, crate, mini, old vs new', async ({ page }) => {
    const dir = process.env.PX_SHOTS;
    test.skip(!dir, 'set PX_SHOTS to write review screenshots');
    mkdirSync(dir, { recursive: true });
    const { readFileSync } = await import('node:fs');
    const pause = () => page.evaluate(() => document.querySelectorAll('#skinRoot .pl-spin').forEach(e => { e.style.animationPlayState = 'paused'; }));
    await boot(page, { set: SETS.normal });
    await page.evaluate(() => document.body.classList.add('tauri'));
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: 'Mariya Takeuchi - Plastic Love' });
    await page.evaluate(async () => {
      const sk = (await import('/js/skins/platter/skin.js')).default;
      const real = sk.frame;
      const bins = new Uint8Array(64).map((_, i) => 60 + ((i * 53) % 150));
      sk.frame = function (t) { return real.call(this, t, { bins: () => 64, read: a => { a.set(bins); return true; } }); };
    });
    await page.waitForTimeout(300);
    await pause();
    const shot = async n => { await page.mouse.move(1, 1); await page.screenshot({ path: join(dir, n) }); };
    await shot('px-full-onair-walnut.png');
    const arms = [];
    for (const [name, p] of [['standby', { transport: 'standby', statusKind: 'pause' }], ['tuning', { transport: 'tuning', statusKind: 'buf', song: null }],
      ['on air', { transport: 'onair', statusKind: null }], ['no signal', { transport: 'nosignal', statusKind: 'err' }]]) {
      await publish(page, p);
      await pause();
      arms.push([name, (await page.screenshot({ clip: { x: 0, y: 0, width: 500, height: 420 } })).toString('base64')]);
    }
    await publish(page, { transport: 'onair', statusKind: null, song: 'Mariya Takeuchi - Plastic Love' });
    await openCrate(page);
    await shot('px-crate.png');
    await page.locator('#skinRoot .pl-view').click();
    await shot('px-crate-list.png');
    await page.locator('#skinRoot .pl-view').click();
    await R(page, 'browse').click();
    await page.setViewportSize({ width: W, height: H });
    await goMini(page, true);
    await pause();
    await shot('px-mini.png');
    await goMini(page, false);
    await page.locator('body').click({ position: { x: 300, y: 6 } });
    await page.keyboard.press('F2');
    await pause();
    await shot('px-full-onair-maple.png');
    await page.keyboard.press('F2');
    await pause();
    await shot('px-full-onair-smoke.png');
    const b64 = n => readFileSync(n).toString('base64');
    const oldPng = b64(join(import.meta.dirname, 'skin-kit/baselines.spec.mjs-snapshots/platter-full-onair-win32.png'));
    const newPng = b64(join(dir, 'px-full-onair-walnut.png'));
    await page.setViewportSize({ width: 2050, height: 480 });
    await page.setContent(`<!doctype html><body style="margin:0;background:#202124;font:16px monospace;color:#ddd">
      <div style="display:grid;grid-template-columns:repeat(4,500px);gap:10px;padding:10px">
      ${arms.map(([n]) => `<div>${n}</div>`).join('')}
      ${arms.map(([, b]) => `<img src="data:image/png;base64,${b}" style="image-rendering:pixelated">`).join('')}
      </div></body>`);
    await page.screenshot({ path: join(dir, 'px-tonearm-states.png'), fullPage: true });
    await page.setViewportSize({ width: 1480, height: 520 });
    await page.setContent(`<!doctype html><body style="margin:0;background:#202124;font:16px monospace;color:#ddd">
      <div style="display:grid;grid-template-columns:720px 720px;gap:20px;padding:10px">
        <div>OLD PLATTER (baseline)</div><div>PLATTER pixel redraw</div>
        <img src="data:image/png;base64,${oldPng}" style="image-rendering:pixelated">
        <img src="data:image/png;base64,${newPng}" style="image-rendering:pixelated">
      </div></body>`);
    await page.screenshot({ path: join(dir, 'compare-full-onair.png'), fullPage: true });
  });
});
