/* TIMBER — the wooden analog receiver skin (skin-evolution T5.2, CONCEPTS §4).
   Drives app/js/skins/timber/ through its data-rr role markers
   (SKIN-CONTRACT §7) plus the dial's own controls. The skin is registered
   from the spec (the registry entry is the orchestrator's), the API is
   mocked with the content fixtures and <audio> is stubbed so play() reaches
   'playing' at once (same stub as tests/platter.spec.mjs).
   Plain browser: the drawer test sets the viewport to 900×680 itself (what
   the window does under Tauri); mini is simulated like platter.spec:
   snapshot publish({mini}) + body.mini, viewport 400×120.
   TIMBER_SHOTS=<dir> also writes the review screenshots (off by default). */
import { test, expect } from '@playwright/test';
import { mkdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SETS, STATIONS, PLAIN, SONGS, seedStorage, mockApi } from './fixtures/content/index.mjs';

const PAGE = 'http://127.0.0.1:8931';
const W = 900;
const H = 400;
const DRAWER = 280;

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
  window.__plays = [];
  document.addEventListener('rr:play', e => window.__plays.push((e.detail && (e.detail.uuid || e.detail.stationuuid)) || ''));
`;

const REGISTER = async () => {
  (await import('/js/skins/registry.js')).registerSkin({
    id: 'timber', label: 'TIMBER', load: () => import('/js/skins/timber/skin.js'),
  });
};

async function boot(page, { set = SETS.normal, storage, clock = false, viewport = { width: W, height: H } } = {}) {
  await page.setViewportSize(viewport);
  if (clock) await page.clock.install();
  await page.addInitScript(AUDIO_STUB);
  await seedStorage(page, { 'rr.sfx': false, ...set.storage, ...(storage || {}) });
  const seen = await mockApi(page, set);
  await page.goto(PAGE);
  await page.waitForFunction(() => !!window.__rrSkins);
  await expect.poll(async () => (await snap(page)).search.status, { timeout: 15000 }).not.toBe('loading');
  await page.evaluate(REGISTER);
  const active = await page.evaluate(() => window.__rrSkins.request('timber'));
  expect(active).toBe('timber');
  await page.evaluate(() => document.fonts.ready);
  // a paused clock: dial rest timers only run when the test advances time
  if (clock) await page.clock.pauseAt(new Date(Date.now() + 60000));
  return seen;
}

const R = (page, role) => page.locator(`#skinRoot [data-rr="${role}"]`);
const P = (page, i) => page.locator(`#skinRoot [data-rr="preset"][data-slot="${i}"]`);
const TUNE = page => page.locator('#skinRoot .tb-tune');
const KEY = (page, b) => page.locator(`#skinRoot .tb-bandkey[data-band="${b}"]`);
const snap = page => page.evaluate(async () => JSON.parse(JSON.stringify((await import('/js/engine/snapshot.js')).getState())));
const waitSnap = (page, fn, arg) => expect.poll(async () => !!fn(await snap(page), arg), { timeout: 5000 }).toBe(true);
const publish = (page, partial) => page.evaluate(async p => (await import('/js/engine/snapshot.js')).publish(p), partial);
const getDial = page => page.evaluate(async () => JSON.parse(JSON.stringify((await import('/js/engine/dial.js')).getDial())));
const band = (page, b) => page.evaluate(async b => (await import('/js/engine/dial.js')).stations(b).map(s => (s ? { uuid: s.uuid || s.stationuuid, name: s.name } : null)), b);
const plays = page => page.evaluate(() => window.__plays.slice());

async function openCard(page) {
  await page.setViewportSize({ width: W, height: H + DRAWER });
  await R(page, 'browse').click();
  await expect(page.locator('#skinRoot .tb-card')).toBeVisible();
}

async function goMini(page, on) {
  await page.setViewportSize(on ? { width: 400, height: 120 } : { width: W, height: H });
  await page.evaluate(async v => {
    document.body.classList.toggle('mini', v);
    (await import('/js/engine/snapshot.js')).publish({ mini: v });
  }, on);
  await page.waitForFunction(v => document.querySelector('#skinRoot .tb-host').classList.contains('tb-is-mini') === v, on);
}

const FULL_ROLES = ['play', 'stop', 'mute', 'volume', 'fav', 'scan', 'sleep', 'mini', 'pin', 'service',
  'picker', 'browse', 'station', 'song', 'status', 'meta', 'drag'];
const MINI_ROLES = ['play', 'stop', 'volume', 'mini', 'station', 'song', 'status', 'drag'];

test.describe('TIMBER skin', () => {
  test('mounts with every role once; drag region; honest sliders; window buttons only under Tauri', async ({ page }) => {
    await boot(page);
    for (const role of FULL_ROLES) await expect(R(page, role), role).toHaveCount(1);
    for (const role of FULL_ROLES) await expect(R(page, role), role).toBeVisible();
    for (const role of ['list', 'search', 'more']) await expect(R(page, role), role).toHaveCount(1);
    for (let i = 0; i < 8; i++) await expect(P(page, i)).toBeVisible();
    await expect(R(page, 'tab')).toHaveCount(4);
    await expect(R(page, 'filter')).toHaveCount(4);
    await expect(R(page, 'drag')).toHaveAttribute('data-tauri-drag-region', '');
    const box = await page.locator('#skinRoot .tb-device').boundingBox();
    expect([box.width, box.height]).toEqual([W, H]);
    // exactly two sliders: VOLUME and the TUNING dial
    await expect(page.locator('#skinRoot [role="slider"]')).toHaveCount(2);
    await expect(R(page, 'volume')).toHaveAttribute('aria-label', 'Volume');
    await expect(TUNE(page)).toHaveAttribute('aria-label', 'Tuning dial');
    // every button has a name and data-sfx
    const bad = await page.evaluate(() => [...document.querySelectorAll('#skinRoot button')]
      .filter(b => !(b.getAttribute('aria-label') || b.textContent.trim()) || !b.hasAttribute('data-sfx'))
      .map(b => b.outerHTML.slice(0, 80)));
    expect(bad).toEqual([]);
    await expect(page.locator('#skinRoot .tb-full .tb-wins')).toBeHidden();
    await page.evaluate(() => document.body.classList.add('tauri'));
    const wins = page.locator('#skinRoot .tb-full .tb-wins button');
    await expect(wins).toHaveCount(2);
    await expect(wins.nth(0)).toHaveAttribute('aria-label', 'Minimise window');
    await expect(wins.nth(1)).toHaveAttribute('aria-label', 'Close window');
    expect(await page.locator('.masthead').isVisible()).toBe(false);
    expect(await page.locator('audio').count()).toBe(1);
  });

  test('dial: 10 quick TUNING steps → one tune after a 400 ms rest; plaque names the needle station first', async ({ page }) => {
    await boot(page, { clock: true });
    await KEY(page, 'world').click();
    await expect(KEY(page, 'world')).toHaveAttribute('aria-pressed', 'true');
    const world = await band(page, 'world');
    expect(world.length).toBeGreaterThan(11);
    const d0 = await getDial(page);
    expect(d0.band).toBe('world');
    const before = (await plays(page)).length;
    await TUNE(page).focus();
    for (let k = 0; k < 10; k++) await page.keyboard.press('ArrowRight');
    const target = d0.index + 10;
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', String(target));
    await expect(TUNE(page)).toHaveAttribute('aria-valuetext', world[target].name);
    // the needle follows the dial index on the WORLD band
    const pos = await page.locator('#skinRoot .tb-full .tb-track').evaluate(e => Number(e.style.getPropertyValue('--tb-pos')));
    expect(pos).toBeCloseTo(target / world.length, 5);
    // the plaque names the station under the needle BEFORE anything tunes
    await expect(R(page, 'station')).toHaveText(world[target].name);
    expect((await plays(page)).length).toBe(before);
    await page.clock.runFor(399);
    expect((await plays(page)).length, 'no tune before the needle rested 400 ms').toBe(before);
    await page.clock.runFor(2);
    await expect.poll(async () => (await plays(page)).slice(before)).toEqual([world[target].uuid]);
    await waitSnap(page, s => s.transport === 'onair' && s.station.uuid === world[target].uuid);
    await page.clock.runFor(2000);
    expect((await plays(page)).length - before, 'exactly one stream for ten steps').toBe(1);
    // wheel on the knob steps too (and stops at the band end, no wrap)
    await TUNE(page).hover();
    await page.mouse.wheel(0, -100);
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', String(target + 1));
    // ←/→ with nothing focused step the dial in the full layout
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', String(target - 1));
    await page.clock.runFor(450);
    await expect.poll(async () => (await plays(page)).length - before).toBe(2);
  });

  test('dial: tick click jumps; band keys switch bands and keep the needle on the playing station', async ({ page }) => {
    await boot(page, { clock: true });
    const faves = await band(page, 'faves');
    const before = (await plays(page)).length;
    await page.locator('#skinRoot .tb-ticks[data-band="faves"] .tb-tick').nth(3).click();
    await expect(KEY(page, 'faves')).toHaveAttribute('aria-pressed', 'true');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '3');
    await expect(R(page, 'station')).toHaveText(faves[3].name);
    await page.clock.runFor(401);
    await expect.poll(async () => (await plays(page)).slice(before)).toEqual([faves[3].uuid]);
    // preset slot 2 = PLAIN[2]: also favourite #2 and WORLD #3
    await P(page, 2).click();
    await waitSnap(page, s => s.station && s.station.uuid === PLAIN[2].stationuuid);
    await expect(KEY(page, 'presets')).toHaveAttribute('aria-pressed', 'true');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '2');
    await KEY(page, 'faves').click();
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '2');
    await KEY(page, 'world').click();
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '3');
    await expect(page.locator('#skinRoot .tb-band[data-band="world"]')).toHaveClass(/\bon\b/);
    await KEY(page, 'presets').click();
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '2');
    const n = (await plays(page)).length;
    await page.clock.runFor(1000);
    expect((await plays(page)).length, 'switching bands never tunes').toBe(n);
    // presets band: stepping skips the empty slot 5
    await TUNE(page).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '6');
  });

  test('presets: ticks tune immediately; right-click stores; long-press stores once', async ({ page }) => {
    await boot(page);
    await expect(P(page, 0).locator('.tb-tname')).toHaveText('Northern');
    await expect(P(page, 0)).toHaveAttribute('title', `P1 ${STATIONS.normal.name}`);
    await expect(P(page, 5).locator('.tb-tname')).toHaveText('empty');
    const before = (await plays(page)).length;
    await P(page, 1).click();
    await expect.poll(async () => (await plays(page)).length).toBe(before + 1);
    await waitSnap(page, s => s.activePreset === 1 && s.transport === 'onair');
    await expect(P(page, 1)).toHaveAttribute('aria-pressed', 'true');
    // names are ≤ 8 characters on the scale, VT323 ≥ 15 px (pixel redraw:
    // was 11 px bold serif), and every filled name fits its tick uncut
    const names = await page.locator('#skinRoot .tb-ptick.filled .tb-tname').allTextContents();
    for (const t of names) expect([...t].length).toBeLessThanOrEqual(8);
    const f = await P(page, 1).locator('.tb-tname').evaluate(e => { const c = getComputedStyle(e); return [parseFloat(c.fontSize), c.fontFamily.split(',')[0].replace(/["']/g, '').trim()]; });
    expect(f[0]).toBeGreaterThanOrEqual(15);
    expect(f[1]).toBe('VT323');
    const cut = await page.locator('#skinRoot .tb-ptick.filled .tb-tname').evaluateAll(es => es.filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent));
    expect(cut, 'preset names shown whole').toEqual([]);
    // right-click stores the current station in the empty slot 5
    await P(page, 5).click({ button: 'right' });
    await waitSnap(page, s => s.presets[5] && s.presets[5].uuid === PLAIN[0].stationuuid);
    // long press stores; the touch contextmenu of the same press does not store again
    const clear = () => page.evaluate(async () => (await import('/js/engine/presets.js')).clearPreset(6));
    await clear();
    await waitSnap(page, s => !s.presets[6]);
    const box = await P(page, 6).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.up();
    await waitSnap(page, s => s.presets[6] && s.presets[6].uuid === PLAIN[0].stationuuid);
    await clear();
    await waitSnap(page, s => !s.presets[6]);
    await P(page, 6).dispatchEvent('contextmenu');
    await page.waitForTimeout(100);
    expect((await snap(page)).presets[6], 'no second store from the same press').toBeNull();
    await P(page, 6).click({ button: 'right' });
    await waitSnap(page, s => s.presets[6] && s.presets[6].uuid === PLAIN[0].stationuuid);
    // presets stay present when another band is selected
    await KEY(page, 'world').click();
    for (let i = 0; i < 8; i++) await expect(P(page, i)).toBeVisible();
  });

  test('magic eye and backlight follow the transport (not signal strength)', async ({ page }) => {
    await boot(page);
    // pixel redraw: the eye is one sprite sheet, the state is the FRAME
    // (background-position: 0 dark, -34/-68 flicker, -102 ring, -136 sliver)
    const eye = () => page.locator('#skinRoot .tb-eye').evaluate(e => {
      const c = getComputedStyle(e);
      return { bg: c.backgroundPosition, img: c.backgroundImage, anim: c.animationName, label: e.getAttribute('aria-label') };
    });
    const glass = () => page.locator('#skinRoot .tb-full .tb-glass').evaluate(e => getComputedStyle(e).backgroundImage);
    const standby = await eye();
    expect(standby.bg).toBe('0px 0px');
    expect(standby.img).toContain('/js/skins/timber/sprites/eye.png');
    expect(standby.label).toBe('Magic eye: standby');
    const dim = await glass();
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    const onair = await eye();
    expect(onair.bg).toBe('-102px 0px');
    expect(onair.anim).toBe('none');
    expect(await glass()).not.toBe(dim);
    await publish(page, { transport: 'tuning', statusKind: 'buf' });
    await expect.poll(async () => (await eye()).anim).toBe('tb-flick');
    const tuning = await eye();
    expect(tuning.bg).not.toBe(onair.bg);
    await page.evaluate(() => document.body.classList.add('rr-still'));
    expect((await eye()).anim).toBe('none');
    await publish(page, { transport: 'nosignal', statusKind: 'err' });
    await expect.poll(async () => (await eye()).label).toBe('Magic eye: no signal');
    const ns = await eye();
    expect(ns.bg).not.toBe(onair.bg);
    expect(ns.bg).not.toBe(tuning.bg);
    await expect(R(page, 'status')).toHaveText('NO SIGNAL');
    await expect(R(page, 'status')).toHaveAttribute('data-kind', 'nosignal');
  });

  test('static flicker on the glass for each needle move (rr:dialtick), never under rr-still', async ({ page }) => {
    await boot(page);
    await KEY(page, 'world').click();
    await TUNE(page).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#skinRoot .tb-full .tb-glass')).toHaveClass(/tb-static/);
    const anim = await page.locator('#skinRoot .tb-full .tb-glass').evaluate(e => getComputedStyle(e, '::after').animationName);
    expect(anim).toBe('tb-static');
    await expect(page.locator('#skinRoot .tb-full .tb-glass')).not.toHaveClass(/tb-static/);
    await page.evaluate(() => document.body.classList.add('rr-still'));
    await page.keyboard.press('ArrowRight');
    const still = await page.locator('#skinRoot .tb-full .tb-glass').evaluate(e => getComputedStyle(e, '::after').animationName);
    expect(still).toBe('none');
  });

  test('no frequency numerals or band names anywhere in the skin furniture', async ({ page }) => {
    await boot(page);
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await openCard(page);
    const FREQ = /\b\d{2,3}(\.\d)?\s?(MHz|kHz)\b|\bFM\b|\bAM\b/;
    const collect = () => page.evaluate(() => {
      const root = document.getElementById('skinRoot');
      // user content (names from the public database) is excluded
      const USER = '[data-rr="station"], [data-rr="song"], [data-rr="meta"], [data-rr="list"], .tb-tname, option';
      const out = [];
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (!n.parentElement.closest(USER)) out.push(n.nodeValue);
      for (const e of root.querySelectorAll('[title], [aria-label], [placeholder]')) {
        if (e.closest(USER) || e.matches('.tb-tick') || e.closest('[data-rr="preset"]')) continue;
        out.push(e.title || '', e.getAttribute('aria-label') || '', e.getAttribute('placeholder') || '');
      }
      return out.join('\n');
    });
    const full = await collect();
    expect(full).toContain('TUNING');
    expect(full).not.toMatch(FREQ);
    expect(full).not.toMatch(/MHz|kHz|signal strength|frequen/i);
    await R(page, 'browse').click();
    await goMini(page, true);
    expect(await collect()).not.toMatch(FREQ);
  });

  test('LOG CARD: tabs, search → WORLD band, four filters, MORE, ARIA tabs keyboard', async ({ page }) => {
    const seen = await boot(page, { set: { ...SETS.extremes.variants.rows300, storage: SETS.normal.storage } });
    await openCard(page);
    await expect(R(page, 'browse')).toHaveAttribute('aria-expanded', 'true');
    const list = R(page, 'list');
    const rows = list.locator('.tb-row');
    await expect(rows).toHaveCount(30);
    // two columns
    const xs = await rows.evaluateAll(rs => [...new Set(rs.slice(0, 4).map(r => Math.round(r.getBoundingClientRect().left)))]);
    expect(xs.length).toBe(2);
    // the card fits the 280 px drawer
    const card = await page.locator('#skinRoot .tb-card').boundingBox();
    expect(Math.round(card.height)).toBe(DRAWER);
    expect(Math.round(card.y)).toBe(H);
    // MORE pages
    await R(page, 'more').click();
    await expect(rows).toHaveCount(60);
    await expect(page.locator('#skinRoot .tb-count')).toHaveText('60+ STATIONS');
    // tabs
    const tab = t => page.locator(`#skinRoot [data-rr="tab"][data-tab="${t}"]`);
    await expect(tab('browse')).toHaveText('WORLD');
    await expect(tab('log')).toHaveText('HEARD');
    await tab('faves').click();
    await expect(list).toContainText(PLAIN[2].name);
    await tab('history').click();
    await expect(list).toContainText(PLAIN[1].name);
    await tab('log').click();
    await expect(list).toContainText('Midnight Runner');
    // ARIA tabs: tablist/tab/tabpanel, roving tabindex, ←/→ stay in the tablist
    await expect(page.locator('#skinRoot [role="tablist"] [role="tab"]')).toHaveCount(4);
    await expect(tab('log')).toHaveAttribute('aria-selected', 'true');
    await expect(tab('log')).toHaveAttribute('tabindex', '0');
    await expect(tab('faves')).toHaveAttribute('tabindex', '-1');
    await expect(tab('log')).toHaveAttribute('aria-controls', 'tb-panel');
    await expect(page.locator('#tb-panel')).toHaveAttribute('role', 'tabpanel');
    await expect(page.locator('#tb-panel')).toHaveAttribute('aria-labelledby', 'tb-tab-log');
    const d0 = await getDial(page);
    await tab('log').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(tab('history')).toHaveAttribute('aria-selected', 'true');
    await expect(tab('history')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(tab('browse')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(tab('log')).toBeFocused();
    expect((await getDial(page)).index, 'tab arrows never move the dial').toBe(d0.index);
    // search: debounced; results become the WORLD band
    await R(page, 'search').fill('SYNTHWAVE');
    await expect.poll(() => seen.searches.some(u => /name=SYNTHWAVE/i.test(u))).toBe(true);
    await expect(tab('browse')).toHaveAttribute('aria-selected', 'true');
    await expect.poll(async () => (await getDial(page)).band).toBe('world');
    // four filters change the engine search
    for (const f of ['country', 'tag', 'sort', 'bitrate']) {
      const el = page.locator(`#skinRoot [data-rr="filter"][data-filter="${f}"]`);
      await expect.poll(() => el.locator('option').count()).toBeGreaterThan(1);
      const v = await el.evaluate(e => [...e.options].map(o => o.value).find(x => x !== e.value));
      await el.selectOption(v);
      await expect.poll(() => page.evaluate(async f => (await import('/js/state.js')).search[f], f)).toBe(v);
    }
    // a row click tunes; the HEARD tab copies
    await R(page, 'search').fill('');
    await page.locator(`#skinRoot [data-rr="filter"][data-filter="country"]`).selectOption('');
    await page.locator(`#skinRoot [data-rr="filter"][data-filter="tag"]`).selectOption('');
    await page.locator(`#skinRoot [data-rr="filter"][data-filter="bitrate"]`).selectOption('');
    await expect(rows.first()).toBeVisible();
    await rows.first().click();
    await waitSnap(page, s => s.transport === 'onair');
    // ↑/↓ move the list cursor while the card is open
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('ArrowDown');
    await expect(list.locator('.tb-row.selected')).toHaveCount(1);
    // closing returns to 900×400
    await R(page, 'browse').click();
    await expect(page.locator('#skinRoot .tb-card')).toBeHidden();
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
    await expect(R(page, 'meta')).toContainText('MP3');
    await publish(page, { song: null });
    await expect(R(page, 'song')).toHaveText('No song title received');
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby');
    await expect(R(page, 'song')).toHaveText('');
    await publish(page, { transport: 'tuning', station: { uuid: 'x', name: 'X' }, song: null });
    await expect(R(page, 'song')).toHaveText('');
  });

  test('ON/OFF latches; with nothing loaded it plays the station the plaque names', async ({ page }) => {
    await boot(page);
    await KEY(page, 'faves').click();
    const faves = await band(page, 'faves');
    const d = await getDial(page);
    await expect(R(page, 'station')).toHaveText(faves[d.index].name);
    await R(page, 'play').click();
    await waitSnap(page, (s, u) => s.transport === 'onair' && s.station.uuid === u, faves[d.index].uuid);
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'true');
    await expect(R(page, 'play')).toHaveAttribute('aria-label', 'Pause');
    await R(page, 'play').click();
    await waitSnap(page, s => !s.playing);
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'false');
    // volume knob: wheel, keys
    const v0 = (await snap(page)).volume;
    await R(page, 'volume').hover();
    await page.mouse.wheel(0, -100);
    await waitSnap(page, (s, v) => s.volume === Math.min(100, v + 5), v0);
    await R(page, 'volume').focus();
    await page.keyboard.press('ArrowDown');
    await waitSnap(page, (s, v) => s.volume === Math.min(100, v + 5) - 1, v0);
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', String(d.index));
  });

  test('mini 400×120 dial strip: roles, numbered presets with needle, play, restore', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => document.body.classList.add('tauri'));
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await goMini(page, true);
    await expect(page.locator('#skinRoot .tb-full')).toHaveCount(0);
    for (const role of MINI_ROLES) await expect(R(page, role), role).toBeVisible();
    await expect(R(page, 'drag')).toHaveAttribute('data-tauri-drag-region', '');
    const box = await page.locator('#skinRoot .tb-mini').boundingBox();
    expect([box.width, box.height]).toEqual([400, 120]);
    await expect(page.locator('#skinRoot .tb-mini .tb-wins button')).toHaveCount(2);
    await expect(page.locator('#skinRoot .tb-mticks .tb-tname')).toHaveText(['1', '2', '3', '4', '5', '6', '7', '8']);
    await expect(R(page, 'station')).toHaveText(PLAIN[0].name);
    await expect(R(page, 'song')).toHaveText(SONGS.normal);
    const pos = await page.locator('#skinRoot .tb-mini .tb-track').evaluate(e => Number(e.style.getPropertyValue('--tb-pos')));
    expect(pos).toBeCloseTo(1 / 8, 5);
    // every text inside the strip and at or above the floors
    const fit = await page.evaluate(() => {
      const root = document.querySelector('#skinRoot .tb-mini');
      const r = root.getBoundingClientRect();
      const bad = [];
      for (const e of root.querySelectorAll('*')) {
        if (!e.childNodes.length || ![...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue;
        const b = e.getBoundingClientRect();
        if (!b.width) continue;
        if (parseFloat(getComputedStyle(e).fontSize) < 10) bad.push('small ' + e.className);
        if (b.bottom > r.bottom + 0.5 || b.right > r.right + 0.5) bad.push('outside ' + e.className);
      }
      return bad;
    });
    expect(fit).toEqual([]);
    // click a numbered tick tunes that preset; ←/→ step presets (engine keys)
    await P(page, 3).click();
    await waitSnap(page, s => s.activePreset === 3);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('ArrowRight');
    await waitSnap(page, s => s.activePreset === 4);
    // play / pause from the key and from the plaque
    await R(page, 'play').click();
    await waitSnap(page, s => !s.playing);
    await page.locator('#skinRoot .tb-mini .tb-plaque').click();
    await waitSnap(page, s => s.playing);
    // wheel on the knob
    const v0 = (await snap(page)).volume;
    await R(page, 'volume').hover();
    await page.mouse.wheel(0, 100);
    await waitSnap(page, (s, v) => s.volume === Math.max(0, v - 5), v0);
    await goMini(page, false);
    await expect(page.locator('#skinRoot .tb-mini')).toHaveCount(0);
    await expect(R(page, 'preset')).toHaveCount(8);
  });

  test('F2 cycles WALNUT → TEAK → BAKELITE finishes', async ({ page }) => {
    await boot(page);
    const root = page.locator('#skinRoot > .skin-root');
    await expect(root).toHaveAttribute('data-finish', 'walnut');
    const wood0 = await root.evaluate(e => e.style.getPropertyValue('--tb-wood-a'));
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'teak');
    expect(await root.evaluate(e => e.style.getPropertyValue('--tb-wood-a'))).not.toBe(wood0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rr.finish')))).toEqual({ timber: 'teak' });
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'bakelite');
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'walnut');
  });

  test('long / Unicode names: textContent, dir=auto, <b> literal, one text node per name', async ({ page }) => {
    await boot(page, { set: SETS.unicode });
    await P(page, 5).click();   // Arabic
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'station')).toHaveText(STATIONS.arabic.name);
    await expect(R(page, 'station')).toHaveAttribute('dir', 'auto');
    expect(await R(page, 'station').evaluate(e => e.childNodes.length)).toBe(1);
    await expect(P(page, 5)).toHaveAttribute('title', `P6 ${STATIONS.arabic.name}`);
    await openCard(page);
    await page.locator('#skinRoot [data-rr="tab"][data-tab="history"]').click();
    const html = page.locator('#skinRoot [data-rr="list"] .tb-row', { hasText: '<b>' });
    await expect(html).toHaveCount(1);
    expect(await html.locator('b').count()).toBe(0);
  });

  test('missing metadata leaves no stray separators', async ({ page }) => {
    await boot(page, { set: SETS.missingMeta });
    await P(page, 5).click();   // BARE CARRIER
    await waitSnap(page, s => s.transport === 'onair');
    const meta = await R(page, 'meta').textContent();
    expect(meta).not.toMatch(/undefined|· ·|^ ·|· $| 0K/);
    await openCard(page);
    await page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]').click();
    const metas = await page.locator('#skinRoot [data-rr="list"] .tb-rmeta').allTextContents();
    for (const m of metas) expect(m).not.toMatch(/undefined|· ·|^ ?·|· ?$|\b0K/);
  });

  test('switching CLASSIC → TIMBER → CLASSIC keeps the same <audio> playing', async ({ page }) => {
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
    await page.evaluate(() => window.__rrSkins.request('timber'));
    await expect(R(page, 'station')).toHaveText(STATIONS.normal.name);
    await expect(R(page, 'play')).toHaveAttribute('aria-pressed', 'true');
    await expect(TUNE(page)).toHaveAttribute('aria-valuetext', STATIONS.normal.name);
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

  test('measured text contrast >= 4.5:1 in every finish, layout and transport state', async ({ page }) => {
    test.setTimeout(150000);
    await boot(page, { set: SETS.normal });
    await page.evaluate(() => document.body.classList.add('rr-still'));
    const decoder = await page.context().newPage();
    await decoder.goto('about:blank');
    const HIDE = '#skinRoot *, #skinRoot *::before, #skinRoot *::after, #skinRoot *::placeholder '
      + '{ color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; text-decoration-color: transparent !important; }';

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
        if (el.closest(':disabled, [aria-disabled="true"]')) continue;   // WCAG exempts disabled controls
        const range = document.createRange();
        range.selectNodeContents(n);
        const cs = getComputedStyle(el);
        add(el, n.nodeValue, cs.color, [...range.getClientRects()], cs);
      }
      for (const el of root.querySelectorAll('select')) {
        if (!vis(el)) continue;
        const r = el.getBoundingClientRect();
        const o = el.options[el.selectedIndex];
        add(el, o ? o.text : '', getComputedStyle(el).color, [{ left: r.left + 4, top: r.top + 5, right: r.right - 20, bottom: r.bottom - 5 }], getComputedStyle(el));
      }
      for (const el of root.querySelectorAll('input[placeholder]')) {
        if (!vis(el) || el.value) continue;
        const r = el.getBoundingClientRect();
        const p = getComputedStyle(el, '::placeholder');
        add(el, el.placeholder, p.color, [{ left: r.left + 6, top: r.top + 4, right: Math.min(r.right, r.left + 6 + el.placeholder.length * 6), bottom: r.bottom - 4 }], p);
      }
      return out;
    });

    /* per element: the 10th percentile of the per-pixel ratios over a grid
       of up to 60 points (the kit's rule: a stray tick, rule line or the
       needle crossing a word does not decide the result) */
    const measure = async where => {
      await page.mouse.move(0, 0);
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
          const pts = [];
          const area = it.rects.reduce((s, r) => s + (r.r - r.l) * (r.b - r.t), 0);
          const stepPx = Math.max(1, Math.sqrt(area / 60));
          for (const r of it.rects) {
            for (let y = r.t + 1 + stepPx / 2; y < r.b - 1; y += stepPx) {
              for (let x = r.l + 1 + stepPx / 2; x < r.r - 1; x += stepPx) {
                const X = Math.floor(x), Y = Math.floor(y);
                if (X < 0 || Y < 0 || X >= cv.width || Y >= cv.height) continue;
                const i = (Y * cv.width + X) * 4;
                const br = px[i], bg = px[i + 1], bb = px[i + 2];
                const l1 = lum(a * it.color[0] + (1 - a) * br, a * it.color[1] + (1 - a) * bg, a * it.color[2] + (1 - a) * bb);
                const l2 = lum(br, bg, bb);
                pts.push({ c: (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05), at: [br, bg, bb] });
              }
            }
          }
          if (!pts.length) return null;
          pts.sort((p, q) => p.c - q.c);
          const p10 = pts[Math.floor(pts.length * 0.1)];
          return { ...it, worst: p10.c, at: p10.at };
        }).filter(Boolean);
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
      notitle: async () => { await publish(page, { song: null }); },
      tuning: async () => { await publish(page, { transport: 'tuning', statusKind: 'buf', song: null }); },
      nosignal: async () => { await publish(page, { transport: 'nosignal', statusKind: 'err', song: null }); },
    };
    const all = [];
    for (let f = 0; f < 3; f++) {
      const finish = await page.locator('#skinRoot > .skin-root').getAttribute('data-finish');
      for (const name of ['standby', 'onair', 'notitle', 'tuning', 'nosignal']) {
        await states[name]();
        all.push(...await measure(`${finish} full ${name}`));
        await goMini(page, true);
        all.push(...await measure(`${finish} mini ${name}`));
        await goMini(page, false);
      }
      // the log card on air (a row is active), then the cursor row and HEARD
      await states.onair();
      await openCard(page);
      all.push(...await measure(`${finish} card world`));
      await page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]').click();
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.keyboard.press('ArrowDown');
      all.push(...await measure(`${finish} card faves + cursor`));
      await page.locator('#skinRoot [data-rr="tab"][data-tab="log"]').click();
      all.push(...await measure(`${finish} card heard`));
      await page.locator('#skinRoot [data-rr="tab"][data-tab="browse"]').click();
      await R(page, 'browse').click();
      await page.setViewportSize({ width: W, height: H });
      await page.evaluate(() => document.activeElement && document.activeElement.blur());
      await page.keyboard.press('F2');
    }
    await decoder.close();
    all.sort((a, b) => (a.ratio - a.floor) - (b.ratio - b.floor));
    if (process.env.TIMBER_CONTRAST) {
      const seen = new Set();
      const distinct = all.filter(x => { const k = x.cls + x.text + x.where.split(' ')[0]; if (seen.has(k)) return false; seen.add(k); return true; });
      console.log(distinct.slice(0, 12).map(x => `${x.ratio}:1 (floor ${x.floor}) ${x.cls} "${x.label}" ${x.text} on ${x.bg} — ${x.where}`).join('\n'),
        `\n${all.length} text boxes measured`);
    }
    expect(all.length).toBeGreaterThan(400);
    const bad = all.filter(x => x.ratio < x.floor);
    expect(bad, 'text below its contrast floor').toEqual([]);
  });

  test('review screenshots (TIMBER_SHOTS=<dir>)', async ({ page }) => {
    const dir = process.env.TIMBER_SHOTS;
    test.skip(!dir, 'set TIMBER_SHOTS to write review screenshots');
    mkdirSync(dir, { recursive: true });
    await boot(page, { set: SETS.normal });
    await page.evaluate(() => document.body.classList.add('tauri', 'rr-still'));
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(dir, 'timber-full-onair.png') });
    // bands composite: PRESETS / FAVES / WORLD selected, standby, each finish
    const parts = [];
    for (const b of ['presets', 'faves', 'world']) {
      await KEY(page, b).click();
      await page.mouse.move(0, 0);
      parts.push((await page.screenshot()).toString('base64'));
    }
    await R(page, 'play').click();                      // paused (the state the user showed)
    await waitSnap(page, s => !s.playing);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(dir, 'timber-full-paused.png') });
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby');
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(dir, 'timber-full-standby.png') });
    await page.keyboard.press('F2');
    parts.push((await page.screenshot()).toString('base64'));
    await page.keyboard.press('F2');
    await P(page, 2).click();
    await waitSnap(page, s => s.transport === 'onair');
    await page.mouse.move(0, 0);
    parts.push((await page.screenshot()).toString('base64'));
    await page.screenshot({ path: join(dir, 'timber-full-onair-bakelite.png') });
    await page.keyboard.press('F2');
    const composite = await page.context().newPage();
    await composite.setViewportSize({ width: W, height: H * parts.length });
    await composite.setContent(`<body style="margin:0;background:#000">${parts.map(p => `<img style="display:block" src="data:image/png;base64,${p}">`).join('')}</body>`);
    await composite.screenshot({ path: join(dir, 'timber-bands.png'), fullPage: true });
    await composite.close();
    await publish(page, { song: SONGS.normal });
    await openCard(page);
    await page.mouse.move(0, 0);
    await page.screenshot({ path: join(dir, 'timber-logcard.png') });
    await R(page, 'browse').click();
    await goMini(page, true);
    await page.screenshot({ path: join(dir, 'timber-mini.png') });
    // old (accepted kit baseline) left, new right
    const old = join(process.cwd(), 'tests', 'skin-kit', 'baselines.spec.mjs-snapshots', 'timber-full-onair-win32.png');
    if (existsSync(old)) {
      const b64 = f => readFileSync(f).toString('base64');
      const cmp = await page.context().newPage();
      await cmp.setViewportSize({ width: W * 2 + 30, height: H + 40 });
      await cmp.setContent(`<body style="margin:0;background:#202124;font:16px monospace;color:#ddd"><div style="display:grid;grid-template-columns:${W}px ${W}px;gap:10px;padding:10px">
        <div>TIMBER before (kit baseline)</div><div>TIMBER pixel redraw</div>
        <img src="data:image/png;base64,${b64(old)}"><img src="data:image/png;base64,${b64(join(dir, 'timber-full-onair.png'))}"></div></body>`);
      await cmp.screenshot({ path: join(dir, 'compare-full-onair.png'), fullPage: true });
      await cmp.close();
    }
  });
});

/* ---- T5.3 review fixes ---- */
test.describe('TIMBER review fixes (T5.3)', () => {
  test('OFF while the needle rests cancels the pending tune', async ({ page }) => {
    await boot(page, { clock: true });
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await KEY(page, 'world').click();
    await TUNE(page).focus();
    await page.keyboard.press('ArrowRight');
    expect((await getDial(page)).pending).toBe(true);
    const before = (await plays(page)).length;
    await page.clock.runFor(200);
    await R(page, 'play').click();                     // OFF
    await page.clock.runFor(1000);
    expect((await plays(page)).length, 'nothing tunes after OFF').toBe(before);
    expect((await getDial(page)).pending).toBe(false);
    await waitSnap(page, s => !s.playing);
  });

  test('a pending dial tune does not fire after switching skin away', async ({ page }) => {
    await boot(page, { clock: true });
    await KEY(page, 'world').click();
    await TUNE(page).focus();
    await page.keyboard.press('ArrowRight');
    expect((await getDial(page)).pending).toBe(true);
    const before = (await plays(page)).length;
    await page.evaluate(() => window.__rrSkins.request('classic'));
    await page.clock.runFor(1000);
    expect((await plays(page)).length).toBe(before);
    expect((await getDial(page)).pending).toBe(false);
  });

  test('unmount clears the glass static timer', async ({ page }) => {
    await boot(page, { clock: true });
    await KEY(page, 'world').click();
    const r = await page.evaluate(async () => {
      const set = window.setTimeout;
      const clr = window.clearTimeout;
      const ids = [];
      const cleared = new Set();
      window.setTimeout = function (fn, ms, ...a) { const id = set.call(this, fn, ms, ...a); if (ms === 170) ids.push(id); return id; };
      window.clearTimeout = function (id) { cleared.add(id); return clr.call(this, id); };
      (await import('/js/engine/dial.js')).step(1);            // rr:dialtick → static flicker armed
      const armed = ids.slice();
      await window.__rrSkins.request('classic');
      window.setTimeout = set;
      window.clearTimeout = clr;
      return { armed: armed.length, cleared: armed.length > 0 && cleared.has(armed[armed.length - 1]) };
    });
    expect(r).toEqual({ armed: 1, cleared: true });
  });

  test('window ←/→ step the dial only from the skin or the page body, not from a panel or the station menu', async ({ page }) => {
    await boot(page);
    await KEY(page, 'world').click();
    const idx = async () => (await getDial(page)).index;
    const i0 = await idx();
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('ArrowRight');
    await expect.poll(idx).toBe(i0 + 1);                        // body: steps
    // SERVICE panel focused: arrows are the panel's, never the dial's
    await R(page, 'service').click();
    const btnInPanel = page.locator('#servicePanel button:not([disabled])').first();
    await expect(btnInPanel).toBeVisible();
    await btnInPanel.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    expect(await idx()).toBe(i0 + 1);
    await page.keyboard.press('Escape');
    await expect(page.locator('#servicePanel')).toHaveCount(0);
    // station menu focused
    await openCard(page);
    await R(page, 'list').locator('.tb-row').first().click({ button: 'right' });
    const item = page.locator('#stationMenu button:not([disabled])').first();
    await expect(item).toBeVisible();
    await item.focus();
    await page.keyboard.press('ArrowRight');
    expect(await idx()).toBe(i0 + 1);
    // a control inside the skin still steps
    await page.keyboard.press('Escape');
    await KEY(page, 'world').focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(idx).toBe(i0 + 2);
  });

  test('TUNING Home / End jump to the first / last filled position', async ({ page }) => {
    await boot(page);
    await page.evaluate(async () => {
      const p = await import('/js/engine/presets.js');
      p.clearPreset(0);
      p.clearPreset(7);
    });
    await waitSnap(page, s => !s.presets[0] && !s.presets[7]);
    await KEY(page, 'presets').click();
    await TUNE(page).focus();
    await page.keyboard.press('End');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '6');
    await page.keyboard.press('Home');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '1');
    await KEY(page, 'world').click();
    const n = (await band(page, 'world')).length;
    await TUNE(page).focus();
    await page.keyboard.press('End');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', String(n - 1));
    await page.keyboard.press('Home');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '0');
  });

  test('mini plaque is a keyboard button: role, tabindex, label, Enter / Space toggle', async ({ page }) => {
    await boot(page);
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    await goMini(page, true);
    const plaque = page.locator('#skinRoot .tb-mini .tb-plaque');
    await expect(plaque).toHaveAttribute('role', 'button');
    await expect(plaque).toHaveAttribute('tabindex', '0');
    await expect(plaque).toHaveAttribute('aria-label', /play|pause/i);
    await plaque.focus();
    await page.keyboard.press('Enter');
    await waitSnap(page, s => !s.playing);
    await page.keyboard.press(' ');
    await waitSnap(page, s => s.playing);
  });

  test('keyboard Enter on a preset tunes after a long press that ended by pointerleave', async ({ page }) => {
    await boot(page);
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    const fire = (slot, type) => page.evaluate(({ slot, type }) => {
      const b = document.querySelector(`#skinRoot [data-rr="preset"][data-slot="${slot}"]`);
      b.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse', pointerId: 1, isPrimary: true }));
    }, { slot, type });
    await fire(3, 'pointerdown');
    await page.waitForTimeout(700);                    // long press: stores, no click follows
    await fire(3, 'pointerleave');
    await waitSnap(page, s => s.presets[3] && s.presets[3].uuid === PLAIN[0].stationuuid);
    const before = (await plays(page)).length;
    await P(page, 3).focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await plays(page)).length, 'the keyboard click is not swallowed').toBe(before + 1);
  });
});

/* ---------------------------------------------------------------- */
/* pixel-art rules (the DECK pixel redraw's rules, adapted)          */
/* ---------------------------------------------------------------- */

/* every element inside the skin root (incl. ::before/::after): blur radius of
   box-shadow / text-shadow, filter / backdrop-filter, smooth radial
   gradients, border-radius and font families; every sprite background
   pixelated and same-origin */
const pixelAudit = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const name = el => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '');
  const blurs = v => {
    if (!v || v === 'none') return [];
    return v.split(/,(?![^(]*\))/).map(s => s.replace(/rgba?\([^)]*\)|#[0-9a-f]+|\binset\b/gi, '').trim().split(/\s+/).map(parseFloat))
      .map(n => n[2] || 0).filter(b => b > 0);
  };
  const fams = new Set();
  let sprites = 0;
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
      if (/url\(/.test(cs.backgroundImage)) {
        sprites++;
        if (cs.imageRendering !== 'pixelated') out.push(`sprite not pixelated: ${w}`);
        if (!cs.backgroundImage.includes(location.origin + '/js/skins/timber/sprites/')) out.push(`sprite not same-origin: ${w} ${cs.backgroundImage}`);
      }
      const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim()) || (pseudo && cs.content && cs.content !== '""');
      const first = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      if (hasText || el.matches('input, select')) fams.add(first);
      if ((hasText || el.matches('input, select')) && !/^(Press Start 2P|VT323)$/.test(first)) out.push(`font "${first}" on ${w}`);
    }
  }
  return { out, fams: [...fams].sort(), sprites };
});

/* every box of the drawn parts (not text runs) on the 2 px art grid */
const gridAudit = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const odd = v => Math.abs(Math.round(v) - v) > 0.01 || Math.round(v) % 2 !== 0;
  const parts = root.querySelectorAll('.tb-device, .tb-device *, .tb-card, .tb-card *, .tb-mini, .tb-mini *');
  for (const el of parts) {
    if (!el.getClientRects().length) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;                                                 // empty readout
    if ([...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue;   // text runs: font metrics
    if (el.closest('.tb-ic') || el.closest('option')) continue;
    if (el.matches('[data-rr="song"], [data-rr="meta"], [data-rr="station"], [data-rr="status"]')) continue;   // text readouts (empty or not)
    if ([r.left, r.top, r.width, r.height].some(odd)) out.push(`${el.className} @ ${r.left},${r.top} ${r.width}x${r.height}`);
  }
  return out;
});

const SPRITE = page => page.evaluate(() => Object.fromEntries(['.tb-full .tb-eye', '.tb-full .tb-knob[data-rr="volume"]', '.tb-tune']
  .map(s => [s, getComputedStyle(document.querySelector('#skinRoot ' + s)).backgroundPosition])));

/* the needle's left values while it moves to dial index i (MutationObserver) */
const needleRun = (page, i, ms) => page.evaluate(async ([i, ms]) => {
  const n = document.querySelector('#skinRoot .tb-full .tb-needle');
  const seen = [];
  const mo = new MutationObserver(() => seen.push(n.style.left));
  mo.observe(n, { attributes: true, attributeFilter: ['style'] });
  (await import('/js/engine/dial.js')).setIndex(i);
  await new Promise(r => setTimeout(r, ms));
  mo.disconnect();
  return { seen, raf: n._raf || 0 };
}, [i, ms]);

test.describe('TIMBER pixel rules', () => {
  test('no blur, no radius, no smooth radial, only Press Start 2P / VT323, sprites pixelated — every finish, state, card, mini', async ({ page }) => {
    await boot(page);
    const all = [];
    const famsSeen = new Set();
    const run = async where => {
      const r = await pixelAudit(page);
      all.push(...r.out.map(x => `${where}: ${x}`));
      r.fams.forEach(f => famsSeen.add(f));
      expect(r.sprites, `${where}: sprites in use`).toBeGreaterThanOrEqual(2);
    };
    await run('standby');
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await run('on air walnut');
    await publish(page, { transport: 'tuning', statusKind: 'buf' });
    await run('tuning');
    await publish(page, { transport: 'nosignal', statusKind: 'err' });
    await run('no signal');
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('F2');
    await run('teak');
    await page.keyboard.press('F2');
    await run('bakelite');
    await page.keyboard.press('F2');
    await openCard(page);
    await run('log card');
    await page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]').click();
    await run('log card faves');
    await R(page, 'browse').click();
    await goMini(page, true);
    await run('mini');
    expect(all).toEqual([]);
    expect([...famsSeen].sort()).toEqual(['Press Start 2P', 'VT323']);
    expect(await page.evaluate(() => ['8px "Press Start 2P"', '20px VT323'].map(f => document.fonts.check(f)))).toEqual([true, true]);
  });

  test('every drawn part sits on the 2 px art grid (full on each band, log card, mini)', async ({ page }) => {
    await boot(page);
    expect(await gridAudit(page)).toEqual([]);
    await P(page, 1).click();
    await waitSnap(page, s => s.transport === 'onair');
    for (const b of ['faves', 'world', 'presets']) {
      await KEY(page, b).click();
      // the needle comes to rest on a whole art pixel after its stepped glide
      await expect.poll(() => page.locator('#skinRoot .tb-full .tb-needle').evaluate(n => n._raf || 0)).toBe(0);
      expect(await gridAudit(page), `band ${b}`).toEqual([]);
    }
    await openCard(page);
    expect(await gridAudit(page)).toEqual([]);
    await R(page, 'browse').click();
    await goMini(page, true);
    expect(await gridAudit(page)).toEqual([]);
  });

  test('sprites are small, same-origin PNGs drawn at art resolution (2x display); finishes swap them', async ({ page }) => {
    await boot(page);
    const info = await page.evaluate(async () => {
      const out = {};
      for (const n of ['wood-walnut', 'wood-teak', 'wood-bakelite', 'spk-walnut', 'spk-teak', 'spk-bakelite', 'eye', 'knob', 'mknob']) {
        const r = await fetch(`/js/skins/timber/sprites/${n}.png`);
        const b = await r.blob();
        const bmp = await createImageBitmap(b);
        out[n] = { bytes: b.size, w: bmp.width, h: bmp.height };
      }
      return out;
    });
    const total = Object.values(info).reduce((s, x) => s + x.bytes, 0);
    expect(total).toBeLessThan(100 * 1024);
    expect(info.eye).toEqual(expect.objectContaining({ w: 85, h: 17 }));          // 5 frames × 17
    expect(info.knob).toEqual(expect.objectContaining({ w: 576, h: 36 }));        // 16 frames × 36
    expect(info.mknob).toEqual(expect.objectContaining({ w: 320, h: 20 }));       // 16 frames × 20
    for (const f of ['walnut', 'teak', 'bakelite']) {
      expect(info[`wood-${f}`]).toEqual(expect.objectContaining({ w: 64, h: 48 }));
      expect(info[`spk-${f}`]).toEqual(expect.objectContaining({ w: 125, h: 172 }));
    }
    // displayed at exactly 2 CSS px per art pixel
    const sizes = await page.evaluate(() => {
      const q = s => document.querySelector('#skinRoot ' + s);
      return {
        eye: getComputedStyle(q('.tb-eye')).backgroundSize,
        knob: getComputedStyle(q('.tb-tune')).backgroundSize,
        speaker: getComputedStyle(q('.tb-speaker')).backgroundSize,
        wood: getComputedStyle(q('.tb-device'), '::before').backgroundSize.split(', ').pop(),
      };
    });
    expect(sizes).toEqual({ eye: '170px 34px', knob: '1152px 72px', speaker: '250px 344px', wood: '128px 96px' });
    await goMini(page, true);
    expect(await page.locator('#skinRoot .tb-mknob').evaluate(e => getComputedStyle(e).backgroundSize)).toBe('640px 40px');
    await goMini(page, false);
    // finishes swap the cabinet tile and the speaker panel (palette swap)
    const img = () => page.evaluate(() => [getComputedStyle(document.querySelector('#skinRoot .tb-device'), '::before').backgroundImage,
      getComputedStyle(document.querySelector('#skinRoot .tb-speaker')).backgroundImage].join(' '));
    expect(await img()).toMatch(/wood-walnut\.png.*spk-walnut\.png/);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('F2');
    expect(await img()).toMatch(/wood-teak\.png.*spk-teak\.png/);
    await page.keyboard.press('F2');
    expect(await img()).toMatch(/wood-bakelite\.png.*spk-bakelite\.png/);
  });

  test('stepped motion: knobs 16 frames, eye frames + 2-frame flicker, needle hunts 1 art px and glides in 2 px steps, stepped static; rr-still freezes', async ({ page }) => {
    await boot(page);
    // VOLUME knob: one of 16 frames picked from the volume (72 px per frame)
    const vol = () => SPRITE(page).then(s => s['.tb-full .tb-knob[data-rr="volume"]']);
    await R(page, 'volume').focus();
    await page.keyboard.press('Home');
    await waitSnap(page, s => s.volume === 0);
    expect(await vol()).toBe('0px 0px');
    for (let k = 0; k < 5; k++) await page.keyboard.press('PageUp');
    await waitSnap(page, s => s.volume === 50);
    expect(await vol()).toBe(`${-8 * 72}px 0px`);
    for (let k = 0; k < 12; k++) await page.keyboard.press('ArrowUp');
    await waitSnap(page, s => s.volume === 62);
    expect(await vol()).toBe(`${-9 * 72}px 0px`);
    await page.keyboard.press('End');
    await waitSnap(page, s => s.volume === 100);
    expect(await vol()).toBe(`${-15 * 72}px 0px`);
    // TUNING knob: the index into the band picks the frame
    await KEY(page, 'presets').click();
    await TUNE(page).focus();
    await page.keyboard.press('Home');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '0');
    expect((await SPRITE(page))['.tb-tune']).toBe('0px 0px');
    await page.keyboard.press('End');
    await expect(TUNE(page)).toHaveAttribute('aria-valuenow', '7');
    expect((await SPRITE(page))['.tb-tune']).toBe(`${-15 * 72}px 0px`);
    // the needle: on the tick line in whole art pixels, glides in 2 px steps
    await expect.poll(() => page.locator('#skinRoot .tb-full .tb-needle').evaluate(n => n.style.left)).toBe(`${7 * 64}px`);
    const glide = await needleRun(page, 0, 700);
    expect(glide.seen.length, 'the needle glides over several frames').toBeGreaterThan(2);
    for (const s of glide.seen) expect(parseFloat(s) % 2, `needle at ${s}`).toBe(0);
    expect(glide.seen[glide.seen.length - 1]).toBe('0px');
    // tuning: the eye flickers between two frames, the needle hunts, both stepped
    await page.evaluate(async () => (await import('/js/engine/dial.js')).cancel());
    await P(page, 0).click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { transport: 'tuning', statusKind: 'buf' });
    const tun = () => page.evaluate(() => {
      const e = getComputedStyle(document.querySelector('#skinRoot .tb-eye'));
      const n = getComputedStyle(document.querySelector('#skinRoot .tb-full .tb-needle'));
      return { eye: [e.animationName, e.animationTimingFunction], needle: [n.animationName, n.animationTimingFunction] };
    });
    await expect.poll(async () => (await tun()).eye[0]).toBe('tb-flick');
    expect(await tun()).toEqual({ eye: ['tb-flick', 'steps(1)'], needle: ['tb-hunt', 'steps(1)'] });
    const frames = await page.evaluate(() => {
      const seen = new Set();
      const e = document.querySelector('#skinRoot .tb-eye');
      return new Promise(r => {
        const t0 = performance.now();
        const loop = () => { seen.add(getComputedStyle(e).backgroundPosition); if (performance.now() - t0 < 800) requestAnimationFrame(loop); else r([...seen].sort()); };
        loop();
      });
    });
    expect(frames).toEqual(['-34px 0px', '-68px 0px']);
    const hunt = await page.evaluate(() => {
      const seen = new Set();
      const n = document.querySelector('#skinRoot .tb-full .tb-needle');
      return new Promise(r => {
        const t0 = performance.now();
        const loop = () => { const m = getComputedStyle(n).transform; seen.add(m === 'none' ? 0 : new DOMMatrix(m).m41); if (performance.now() - t0 < 800) requestAnimationFrame(loop); else r([...seen].sort()); };
        loop();
      });
    });
    expect(hunt).toEqual([0, 2]);                    // whole art pixel: 0 or 2 px, nothing between
    // the glass static: stepped keyframes
    await KEY(page, 'world').click();
    await TUNE(page).focus();
    await page.keyboard.press('ArrowRight');
    expect(await page.locator('#skinRoot .tb-full .tb-glass').evaluate(e => getComputedStyle(e, '::after').animationTimingFunction)).toBe('steps(1)');
    // rr-still: nothing runs, the eye rests on its first tuning frame, the needle jumps
    await page.evaluate(() => document.body.classList.add('rr-still'));
    const still = await tun();
    expect([still.eye[0], still.needle[0]]).toEqual(['none', 'none']);
    expect((await SPRITE(page))['.tb-full .tb-eye']).toBe('-34px 0px');
    const jump = await needleRun(page, 0, 300);
    expect(jump).toEqual({ seen: ['0px'], raf: 0 });
    expect(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running'
      && a.effect && a.effect.target && document.getElementById('skinRoot').contains(a.effect.target)).length)).toBe(0);
  });
});
