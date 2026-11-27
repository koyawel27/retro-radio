/* DECK — the cassette boombox skin (skin-evolution T2.5, CONCEPTS §5).
   Drives app/js/skins/deck/ through its data-rr role markers
   (SKIN-CONTRACT §7). The skin is registered from the spec (the registry
   entry is the orchestrator's), the API is mocked with the content fixtures
   (tests/fixtures/content) and <audio> is stubbed so play() reaches
   'playing' at once (same stub as tests/skin-host.spec.mjs).
   Plain browser: growHeight is a no-op, so drawer tests set the viewport to
   880×680 themselves (what the window does under Tauri); mini is simulated
   like skin-host.spec: snapshot publish({mini}) + body.mini, viewport 400×110.
   DECK_SHOTS=<dir> also writes three review screenshots (off by default).
   The pixel-art redraw adds: stepped motion (16 knob frames, reels steps(8),
   9 VU frames, 3 cone sizes) and pixel rules (no blur, pixel fonts only,
   2 px art grid, small same-origin pixelated sprites). */
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SETS, STATIONS, PLAIN, SONGS, seedStorage, mockApi } from './fixtures/content/index.mjs';

const PAGE = 'http://127.0.0.1:8931';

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

async function boot(page, { set = SETS.normal, storage, viewport = { width: 880, height: 420 } } = {}) {
  await page.setViewportSize(viewport);
  await page.addInitScript(AUDIO_STUB);
  await seedStorage(page, { ...set.storage, ...(storage || {}) });
  const seen = await mockApi(page, set);
  await page.goto(PAGE);
  await page.waitForFunction(() => !!window.__rrSkins);
  const active = await page.evaluate(async () => {
    (await import('/js/skins/registry.js')).registerSkin({
      id: 'deck', label: 'DECK', load: () => import('/js/skins/deck/skin.js'),
    });
    return window.__rrSkins.request('deck');
  });
  expect(active).toBe('deck');
  return seen;
}

const R = (page, role) => page.locator(`#skinRoot [data-rr="${role}"]`);
const snap = page => page.evaluate(async () => {
  const s = (await import('/js/engine/snapshot.js')).getState();
  return JSON.parse(JSON.stringify(s));
});
/* poll the snapshot from Node (the app's CSP forbids eval in the page) */
const waitSnap = (page, fn, arg) => expect.poll(async () => !!fn(await snap(page), arg), { timeout: 5000 }).toBe(true);
const publish = (page, partial) => page.evaluate(async p => (await import('/js/engine/snapshot.js')).publish(p), partial);

async function openDrawer(page) {
  await page.setViewportSize({ width: 880, height: 680 });
  await R(page, 'browse').click();
  await expect(page.locator('#skinRoot .dk-drawer')).toBeVisible();
}

async function goMini(page, on) {
  await page.setViewportSize(on ? { width: 400, height: 110 } : { width: 880, height: 420 });
  await page.evaluate(async v => {
    document.body.classList.toggle('mini', v);
    (await import('/js/engine/snapshot.js')).publish({ mini: v });
  }, on);
  await page.waitForFunction(v => document.querySelector('#skinRoot .dk-host').classList.contains('dk-is-mini') === v, on);
}

const FULL_ROLES = ['play', 'stop', 'mute', 'volume', 'fav', 'scan', 'sleep', 'mini', 'pin', 'service',
  'picker', 'browse', 'station', 'song', 'status', 'meta', 'drag'];
const DRAWER_ROLES = ['list', 'search', 'more'];

test.describe('DECK skin', () => {
  test('mounts with every role marker exactly once; drag region; window buttons hidden outside Tauri', async ({ page }) => {
    await boot(page);
    for (const role of FULL_ROLES) {
      await expect(R(page, role), role).toHaveCount(1);
    }
    for (const role of DRAWER_ROLES) await expect(R(page, role), role).toHaveCount(1);
    await expect(R(page, 'preset')).toHaveCount(8);
    for (let i = 0; i < 8; i++) await expect(page.locator(`#skinRoot [data-rr="preset"][data-slot="${i}"]`)).toHaveCount(1);
    await expect(R(page, 'tab')).toHaveCount(4);
    for (const t of ['browse', 'faves', 'history', 'log']) await expect(page.locator(`#skinRoot [data-rr="tab"][data-tab="${t}"]`)).toHaveCount(1);
    await expect(R(page, 'filter')).toHaveCount(4);
    for (const f of ['country', 'tag', 'sort', 'bitrate']) await expect(page.locator(`#skinRoot [data-rr="filter"][data-filter="${f}"]`)).toHaveCount(1);
    for (const role of FULL_ROLES.filter(r => !['song', 'meta'].includes(r))) await expect(R(page, role), role).toBeVisible();
    await expect(R(page, 'drag')).toHaveAttribute('data-tauri-drag-region', '');
    await expect(page.locator('#skinRoot .dk-wins').first()).toBeHidden();
    // no maximise for a fixed-size skin; no seeking/tape furniture
    const text = await page.locator('#skinRoot').innerText();
    expect(text).not.toMatch(/\b(REW|FF|REC|MAX)\b/);
    // every clickable control has a name and data-sfx
    const bad = await page.evaluate(() => [...document.querySelectorAll('#skinRoot button')]
      .filter(b => !(b.getAttribute('aria-label') || b.textContent.trim()) || !b.hasAttribute('data-sfx'))
      .map(b => b.outerHTML));
    expect(bad).toEqual([]);
    // CLASSIC hidden, one <audio>
    expect(await page.locator('.masthead').isVisible()).toBe(false);
    expect(await page.locator('audio').count()).toBe(1);
  });

  test('window buttons show (min + close, no maximise) when body.tauri', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => document.body.classList.add('tauri'));
    const wins = page.locator('#skinRoot .dk-full .dk-wins button');
    await expect(wins).toHaveCount(2);
    await expect(wins.nth(0)).toBeVisible();
    expect(await wins.evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')))).toEqual(['Minimise window', 'Close window']);
  });

  test('play / stop / mute / volume wheel + knob keys drive the snapshot', async ({ page }) => {
    await boot(page);
    await page.locator('#skinRoot [data-rr="preset"][data-slot="0"]').click();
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
    await expect(page.locator('#skinRoot .dk-volval')).toHaveText(`VOL ${v0 - 1}`);
  });

  test('presets: click tunes, right-click and long-press store, ◀/▶ TAPE step', async ({ page }) => {
    await boot(page);
    const P = i => page.locator(`#skinRoot [data-rr="preset"][data-slot="${i}"]`);
    await expect(P(5)).not.toHaveClass(/filled/);
    await P(1).click();
    await waitSnap(page, (s, a) => s.station && s.station.name === a && s.activePreset === 1, PLAIN[0].name);
    await expect(P(1)).toHaveClass(/\bon\b/);
    await expect(page.locator('#skinRoot .dk-jl-slot')).toHaveText('P2');
    await expect(page.locator('#skinRoot .dk-jl-name')).toHaveText(PLAIN[0].name);

    await P(5).click({ button: 'right' });
    await waitSnap(page, s => !!s.presets[5]);
    await expect(P(5)).toHaveClass(/filled/);
    expect((await snap(page)).presets[5].name).toBe(PLAIN[0].name);

    // long press (600 ms) on slot 0 stores the current station there, and
    // the click that ends the press does NOT also tune
    await P(0).hover();
    await page.mouse.down();
    await page.waitForTimeout(750);
    await page.mouse.up();
    await waitSnap(page, (s, a) => s.presets[0] && s.presets[0].name === a, PLAIN[0].name);

    // ◀ / ▶ TAPE walk the stored slots (0,1,2,3,4,5,6,7 all filled now)
    await page.locator('#skinRoot button[aria-label="Next preset"]').click();
    await waitSnap(page, s => s.activePreset >= 0);
    const after = (await snap(page)).station.name;
    expect(after).not.toBe('');
    await page.locator('#skinRoot button[aria-label="Previous preset"]').click();
    await waitSnap(page, (s, a) => s.station && s.station.name !== a, after);
  });

  test('FAV toggles the current station', async ({ page }) => {
    await boot(page);
    await expect(R(page, 'fav')).toBeDisabled();
    await page.locator('#skinRoot [data-rr="preset"][data-slot="0"]').click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'fav').click();
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'false');
    const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('rr.favorites')).map(f => f.name));
    expect(favs).not.toContain(STATIONS.normal.name);
    await R(page, 'fav').click();
    await expect(R(page, 'fav')).toHaveAttribute('aria-pressed', 'true');
  });

  test('sleep: click cycles and shows minutes; PIN pressed state; SERVICE and picker open the panel', async ({ page }) => {
    await boot(page);
    await R(page, 'sleep').click();
    await waitSnap(page, s => s.sleep.active && s.sleep.minutes === 15);
    await expect(page.locator('#skinRoot .dk-sleepmins')).toHaveText('15m');
    await R(page, 'sleep').click();
    await R(page, 'sleep').click();
    await R(page, 'sleep').click();
    await waitSnap(page, s => !s.sleep.active);
    await R(page, 'pin').click();
    await waitSnap(page, s => s.pinned === true);
    await expect(R(page, 'pin')).toHaveAttribute('aria-pressed', 'true');
    await R(page, 'service').click();
    await expect(page.locator('#servicePanel')).toBeVisible();
  });

  test('drawer: tabs, list rows from the mock API, search, filters, active row, hearts', async ({ page }) => {
    const seen = await boot(page);
    await openDrawer(page);
    await expect(R(page, 'browse')).toHaveAttribute('aria-expanded', 'true');
    const rows = page.locator('#skinRoot [data-rr="list"] .dk-spine');
    await expect(rows).toHaveCount(SETS.normal.api.length);
    // spine colour = hashColor(uuid) exactly
    const ok = await page.evaluate(async () => {
      const { hashColor } = await import('/js/ui/color.js');
      const r = document.querySelector('#skinRoot [data-rr="list"] .dk-spine');
      const band = r.querySelector('.dk-band');
      const c = hashColor(r.dataset.uuid);
      const rgb = hex => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;
      return getComputedStyle(band).backgroundColor === rgb(c.bg) && getComputedStyle(band).color === rgb(c.fg);
    });
    expect(ok).toBe(true);
    await expect(rows.first()).toHaveAttribute('title', STATIONS.normal.name);
    // click a spine → plays, active highlight
    await rows.nth(2).click();
    await waitSnap(page, (s, a) => s.station && s.station.name === a, PLAIN[1].name);
    await expect(rows.nth(2)).toHaveClass(/active/);
    // heart toggles a favourite in place
    const heart = rows.nth(2).locator('.dk-heart');
    await expect(heart).toHaveAttribute('aria-pressed', 'false');
    await heart.click();
    await expect(heart).toHaveAttribute('aria-pressed', 'true');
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
    await expect(rows).toHaveCount(SETS.normal.storage['rr.favorites'].length + 1);
    await page.locator('#skinRoot [data-rr="tab"][data-tab="history"]').click();
    await expect(rows.first()).toHaveAttribute('title', PLAIN[1].name);   // just played
    await page.locator('#skinRoot [data-rr="tab"][data-tab="log"]').click();
    await expect(page.locator('#skinRoot [data-rr="list"] .dk-logrow')).toHaveCount(SETS.normal.storage['rr.songs'].length);
    await expect(R(page, 'more')).toBeHidden();
    // keyboard: list cursor while the shelf is open
    await page.locator('#skinRoot [data-rr="tab"][data-tab="faves"]').click();
    await page.locator('body').click({ position: { x: 860, y: 670 } });
    await page.keyboard.press('ArrowDown');
    await expect(rows.first()).toHaveClass(/selected/);
    await page.keyboard.press('Enter');
    await waitSnap(page, (s, a) => s.station && s.station.name === a, STATIONS.normal.name);
    // close
    await R(page, 'browse').click();
    await expect(page.locator('#skinRoot .dk-drawer')).toBeHidden();
  });

  test('MORE pages through a 300-row result', async ({ page }) => {
    await boot(page, { set: { ...SETS.extremes.variants.rows300 } });
    await openDrawer(page);
    const rows = page.locator('#skinRoot [data-rr="list"] .dk-spine');
    await expect(rows).toHaveCount(30);
    await expect(R(page, 'more')).toBeVisible();
    await R(page, 'more').click();
    await expect(rows).toHaveCount(60);
    await expect(page.locator('#skinRoot .dk-count')).toHaveText('60+ TAPES');
  });

  test('song line: empty until on air, "No song title received" on air without a title, then the title', async ({ page }) => {
    await boot(page);
    await expect(R(page, 'song')).toHaveText('');
    await page.locator('#skinRoot [data-rr="preset"][data-slot="0"]').click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'song')).toHaveText('No song title received');
    await publish(page, { song: SONGS.long200 });
    await expect(R(page, 'song')).toHaveText(SONGS.long200);
    await expect(R(page, 'song')).toHaveAttribute('title', SONGS.long200);
    await expect(R(page, 'song')).toHaveAttribute('dir', 'auto');
    // ellipsis: the long title does not widen the strip
    const fits = await R(page, 'song').evaluate(e => e.getBoundingClientRect().width <= e.parentElement.getBoundingClientRect().width + 0.5);
    expect(fits).toBe(true);
    await publish(page, { song: null });
    await expect(R(page, 'song')).toHaveText('No song title received');
    await R(page, 'stop').click();
    await waitSnap(page, s => s.transport === 'standby');
    await expect(R(page, 'song')).toHaveText('');
    // tuning (not yet on air) shows nothing either
    await publish(page, { transport: 'tuning', station: { uuid: 'x', name: 'X' }, song: null });
    await expect(R(page, 'song')).toHaveText('');
  });

  test('reels and VU only move on air and never under rr-still', async ({ page }) => {
    await boot(page);
    const reel = page.locator('#skinRoot .dk-reel').first();
    const anim = () => reel.evaluate(e => getComputedStyle(e).animationName);
    const lvl = () => page.locator('#skinRoot .dk-full').evaluate(e => getComputedStyle(e).getPropertyValue('--dk-lvl').trim());
    expect(await anim()).toBe('none');
    await page.locator('#skinRoot [data-rr="preset"][data-slot="0"]').click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect.poll(anim).toBe('dk-rev');
    // frame() turns the analyser level into the needle/cone variable …
    const lvlAfter = (level, still) => page.evaluate(async ([lv, st]) => {
      const deck = (await import('/js/skins/deck/skin.js')).default;
      document.body.classList.toggle('rr-still', st);
      deck.frame(0, { level: () => lv });
      return getComputedStyle(document.querySelector('#skinRoot .dk-full')).getPropertyValue('--dk-lvl').trim();
    }, [level, still]);
    expect(Number(await lvlAfter(0.3, false))).toBeGreaterThan(0.5);
    // … rr-still freezes everything at rest
    expect(Number(await lvlAfter(0.4, true))).toBe(0);
    expect(await anim()).toBe('none');
    await page.evaluate(() => document.body.classList.remove('rr-still'));
    await expect.poll(anim).toBe('dk-rev');
    await R(page, 'play').click();   // pause
    await waitSnap(page, s => s.transport !== 'onair');
    expect(await anim()).toBe('none');
    expect(Number(await lvlAfter(0.4, false))).toBe(0);
    expect(await lvl()).toBe('0');
    // both spools are the same size
    const sizes = await page.locator('#skinRoot .dk-full .dk-reel').evaluateAll(rs => rs.map(r => r.getBoundingClientRect().width));
    expect(sizes[0]).toBe(sizes[1]);
  });

  test('ON AIR counter counts session time, never a tape position', async ({ page }) => {
    await boot(page);
    await expect(page.locator('#skinRoot .dk-counter')).toContainText('ON AIR');
    await expect(page.locator('#skinRoot .dk-time')).toHaveText('--:--:--');
    await page.locator('#skinRoot [data-rr="preset"][data-slot="0"]').click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(page.locator('#skinRoot .dk-time')).toHaveText(/^00:00:0\d$/);
  });

  test('mini 400×110: pocket player with its roles, wheel = volume, restore', async ({ page }) => {
    await boot(page);
    await goMini(page, true);
    await expect(page.locator('#skinRoot .dk-full')).toHaveCount(0);
    const mini = page.locator('#skinRoot .dk-mini');
    await expect(mini).toBeVisible();
    const box = await mini.boundingBox();
    expect([box.width, box.height]).toEqual([400, 110]);
    for (const role of ['play', 'stop', 'mute', 'volume', 'mini', 'station', 'song', 'status', 'drag']) {
      await expect(R(page, role), role).toHaveCount(1);
    }
    for (const role of ['play', 'stop', 'mute', 'volume', 'mini', 'status', 'drag']) await expect(R(page, role), role).toBeVisible();
    for (const role of ['preset', 'list', 'search', 'meta']) await expect(R(page, role), role).toHaveCount(0);
    expect(await page.evaluate(() => window.__rrSkins && true)).toBe(true);
    // every control inside 400×110
    const out = await page.evaluate(() => [...document.querySelectorAll('#skinRoot .dk-mini button, #skinRoot .dk-mini [data-rr]')]
      .filter(e => e.getClientRects().length)
      .filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > 400 || r.bottom > 110; })
      .map(e => e.outerHTML.slice(0, 80)));
    expect(out).toEqual([]);
    await R(page, 'play').click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'station')).not.toHaveText('');
    await expect(R(page, 'song')).toHaveText('No song title received');
    const v0 = (await snap(page)).volume;
    await page.mouse.move(60, 50);
    await page.mouse.wheel(0, -100);
    await waitSnap(page, (s, a) => s.volume === a, Math.min(100, v0 + 5));
    // ←/→ step presets in mini (keyContext().mini)
    const before = (await snap(page)).station.name;
    await page.locator('body').click({ position: { x: 60, y: 20 } });
    await page.keyboard.press('ArrowRight');
    await waitSnap(page, (s, a) => s.station && s.station.name !== a, before);
    await goMini(page, false);
    await expect(page.locator('#skinRoot .dk-mini')).toHaveCount(0);
    await expect(R(page, 'preset')).toHaveCount(8);
  });

  test('F2 cycles SILVER ↔ BLACK finishes', async ({ page }) => {
    await boot(page);
    const root = page.locator('#skinRoot > .skin-root');
    await expect(root).toHaveAttribute('data-finish', 'silver');
    const bg0 = await root.evaluate(e => e.style.getPropertyValue('--dk-body'));
    await page.locator('body').click({ position: { x: 440, y: 6 } });
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'black');
    expect(await root.evaluate(e => e.style.getPropertyValue('--dk-body'))).not.toBe(bg0);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('rr.finish')))).toEqual({ deck: 'black' });
    await page.keyboard.press('F2');
    await expect(root).toHaveAttribute('data-finish', 'silver');
  });

  test('long / Unicode / missing metadata: textContent, dir=auto, no stray separators', async ({ page }) => {
    await boot(page, { set: SETS.unicode });
    await page.locator('#skinRoot [data-rr="preset"][data-slot="5"]').click();   // Arabic
    await waitSnap(page, s => s.transport === 'onair');
    await expect(R(page, 'station')).toHaveText(STATIONS.arabic.name);
    await expect(R(page, 'station')).toHaveAttribute('dir', 'auto');
    await openDrawer(page);
    const html = page.locator('#skinRoot [data-rr="list"] .dk-spine', { hasText: '<b>' });
    await expect(html).toHaveCount(1);
    expect(await html.locator('b').count()).toBe(0);
  });

  test('missing metadata leaves no stray separators', async ({ page }) => {
    await boot(page, { set: SETS.missingMeta });
    await page.locator('#skinRoot [data-rr="preset"][data-slot="5"]').click();   // BARE CARRIER
    await waitSnap(page, s => s.transport === 'onair');
    const label = await page.locator('#skinRoot .dk-jl-meta').textContent();
    expect(label).toBe('');
    const meta = await R(page, 'meta').textContent();
    expect(meta).not.toMatch(/undefined|· ·|^ ·|· $| 0K/);
    await openDrawer(page);
    const metas = await page.locator('#skinRoot [data-rr="list"] .dk-sp-meta').allTextContents();
    for (const m of metas) expect(m).not.toMatch(/undefined|· ·|^ ?·|· ?$|\b0K/);
  });

  test('switching CLASSIC → DECK → CLASSIC keeps the same <audio> playing', async ({ page }) => {
    await page.setViewportSize({ width: 880, height: 420 });
    await page.addInitScript(AUDIO_STUB);
    await seedStorage(page, SETS.normal.storage);
    await mockApi(page, SETS.normal);
    await page.goto(PAGE);
    await page.waitForFunction(() => !!window.__rrSkins);
    await page.evaluate(st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })), STATIONS.normal);
    await waitSnap(page, s => s.transport === 'onair');
    await page.evaluate(() => { window.__a = document.querySelector('audio'); window.__sets = window.__srcSets; });
    await page.evaluate(async () => {
      (await import('/js/skins/registry.js')).registerSkin({ id: 'deck', label: 'DECK', load: () => import('/js/skins/deck/skin.js') });
      await window.__rrSkins.request('deck');
    });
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

  test('review screenshots (DECK_SHOTS=<dir>)', async ({ page }) => {
    const dir = process.env.DECK_SHOTS;
    test.skip(!dir, 'set DECK_SHOTS to write review screenshots');
    mkdirSync(dir, { recursive: true });
    await boot(page, { set: SETS.normal });
    await page.locator('#skinRoot [data-rr="preset"][data-slot="1"]').click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    // a steady fake level so the needles are visible (plain browser: level 0)
    await page.evaluate(async () => {
      const deck = (await import('/js/skins/deck/skin.js')).default;
      const real = deck.frame;
      deck.frame = function (t) { return real.call(this, t, { level: () => 0.26 }); };
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(dir, 'deck-full-onair.png') });
    await openDrawer(page);
    await page.screenshot({ path: join(dir, 'deck-drawer.png') });
    await R(page, 'browse').click();
    await goMini(page, true);
    await page.screenshot({ path: join(dir, 'deck-mini.png') });
    await goMini(page, false);
    await page.keyboard.press('F2');
    await page.screenshot({ path: join(dir, 'deck-full-black.png') });
  });
});

/* Phase 3 carry-overs (C1): long-press + contextmenu stores once, the full
   ARIA tab pattern on the shelf tabs */
test.describe('DECK carry-overs (Phase 3 gate)', () => {
  test('touch long-press then contextmenu stores the preset once; a later right-click still stores', async ({ page }) => {
    await boot(page);
    await page.locator('#skinRoot [data-rr="preset"][data-slot="1"]').click();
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
    await fire(5, 'contextmenu');
    const one = await writes();
    expect(one).toBeGreaterThan(0);
    await fire(6, 'pointerdown');
    await page.waitForTimeout(650);
    await fire(6, 'contextmenu');
    await fire(6, 'pointerup');
    expect(await writes()).toBe(2 * one);
    await fire(6, 'contextmenu');
    expect(await writes()).toBe(3 * one);
  });

  test('shelf tabs: tablist / tab / tabpanel, roving tabindex, ←/→ Home/End (global keys untouched)', async ({ page }) => {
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
    await expect(page.locator('#skinRoot [data-rr="list"] .dk-spine')).toHaveCount(SETS.normal.storage['rr.favorites'].length);
    await page.keyboard.press('End');
    await expectSel('log', true);
    await page.keyboard.press('ArrowRight');       // wraps
    await expectSel('browse', true);
    await page.keyboard.press('ArrowLeft');        // wraps back
    await expectSel('log', true);
    await page.keyboard.press('Home');
    await expectSel('browse', true);
    expect(await page.evaluate(() => window.__winKeys)).toBe(0);
    const after = await snap(page);
    expect([after.activePreset, after.volume, after.station && after.station.name])
      .toEqual([before.activePreset, before.volume, before.station && before.station.name]);
    await tab('history').click();
    await expectSel('history');
  });
});

/* T5.3: a long press that ended by pointerleave (no click) must not swallow
   the next KEYBOARD click on that slot (click.detail === 0) */
test.describe('DECK review fixes (T5.3)', () => {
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
/* pixel art (the redraw, formerly DECK-PX): art pixel = 2 CSS px  */
/* ---------------------------------------------------------------- */

test.describe('DECK pixel art: stepped motion', () => {
  test('knob shows one of 16 stepped sprite frames, never a free rotation', async ({ page }) => {
    await boot(page);
    // the knob is a sprite: one of 16 frames, never a free rotation
    for (const [v, f] of [[0, 0], [50, 8], [100, 15], [33, 5]]) {
      await page.evaluate(async x => (await import('/js/engine/player.js')).setVolume(x), v).catch(async () => {
        await page.keyboard.press(v === 0 ? 'Home' : 'End');
      });
      await waitSnap(page, (s, a) => s.volume === a, v);
      await expect(R(page, 'volume')).toHaveAttribute('data-kf', String(f));
      const k = await R(page, 'volume').evaluate(e => ({ bp: getComputedStyle(e).backgroundPosition, tf: getComputedStyle(e).transform }));
      expect(k).toEqual({ bp: `${-f * 80}px 0px`.replace('-0px', '0px'), tf: 'none' });
    }
  });

  test('stepped motion: reels steps(8) on air only; VU 9 frames + cone 3 sizes from frame(); rr-still freezes all', async ({ page }) => {
    await boot(page);
    const reel = page.locator('#skinRoot .dk-reel').first();
    const anim = () => reel.evaluate(e => {
      const cs = getComputedStyle(e);
      return cs.animationName === 'none' ? 'none' : `${cs.animationName} ${cs.animationTimingFunction}`;
    });
    const faces = () => page.locator('#skinRoot .dk-vuface').evaluateAll(fs => fs.map(f => getComputedStyle(f).backgroundPosition));
    const cones = () => page.locator('#skinRoot .dk-cone').evaluateAll(cs => cs.map(c => getComputedStyle(c).backgroundPosition));
    expect(await anim()).toBe('none');
    await page.locator('#skinRoot [data-rr="preset"][data-slot="0"]').click();
    await waitSnap(page, s => s.transport === 'onair');
    await expect.poll(anim).toBe('dk-rev steps(8)');
    const drive = (level, still) => page.evaluate(async ([lv, st, load]) => {
      const sk = (await import(load)).default;
      /* the host's rAF loop must not decay the level between our checks */
      if (!sk.__orig) { sk.__orig = sk.frame; sk.frame = () => {}; }
      document.body.classList.toggle('rr-still', st);
      for (let i = 0; i < 3; i++) sk.__orig.call(sk, 0, { level: () => lv });
      const r = document.querySelector('#skinRoot .dk-full');
      return { vu: r.dataset.vu, cone: r.dataset.cone };
    }, [level, still, '/js/skins/deck/skin.js']);
    // 0.3 × 2.2 = 0.66 → round(0.66 × 8) = 5, cone size 1
    expect(await drive(0.3, false)).toEqual({ vu: '5', cone: '1' });
    expect(await faces()).toEqual(['-260px 0px', '-260px 0px']);          // both faces = one mono level
    expect(await cones()).toEqual(['-164px 0px', '-144px 0px']);
    expect(await drive(1, false)).toEqual({ vu: '8', cone: '2' });
    expect(await faces()).toEqual(['-416px 0px', '-416px 0px']);
    // only whole frames ever: a level never produces a fractional sprite offset
    for (const lv of [0.01, 0.07, 0.123, 0.29, 0.333, 0.41]) {
      const f = await drive(lv, false);
      expect(Number.isInteger(Number(f.vu)) && Number(f.vu) >= 0 && Number(f.vu) <= 8).toBe(true);
    }
    // rr-still: everything at rest, reels stopped
    await drive(0.4, true);
    expect(await faces()).toEqual(['0px 0px', '0px 0px']);
    expect(await cones()).toEqual(['0px 0px', '0px 0px']);
    expect(await anim()).toBe('none');
    await page.evaluate(() => document.body.classList.remove('rr-still'));
    await expect.poll(anim).toBe('dk-rev steps(8)');
    await R(page, 'play').click();   // pause
    await waitSnap(page, s => s.transport !== 'onair');
    expect(await anim()).toBe('none');
    await drive(0.4, false);
    expect(await faces()).toEqual(['0px 0px', '0px 0px']);
    // both spools are the same size
    const sizes = await page.locator('#skinRoot .dk-full .dk-reel').evaluateAll(rs => rs.map(r => r.getBoundingClientRect().width));
    expect(sizes[0]).toBe(sizes[1]);
  });
});

/* every element inside the skin root (incl. ::before/::after): blur radius of
   box-shadow / text-shadow, filter / backdrop-filter, and font families */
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
      /* a text-bearing element must use one of the two pixel faces */
      const hasText = [...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim()) || (pseudo && cs.content && cs.content !== '""');
      const first = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
      if (hasText || el.matches('input, select')) fams.add(first);
      if ((hasText || el.matches('input, select')) && !/^(Press Start 2P|VT323)$/.test(first)) out.push(`font "${first}" on ${w}`);
    }
  }
  /* sprites: pixelated, same-origin */
  for (const el of root.querySelectorAll('.dk-cone, .dk-reel, .dk-vuface, .dk-knob')) {
    const cs = getComputedStyle(el);
    if (cs.imageRendering !== 'pixelated') out.push(`sprite not pixelated: ${name(el)}`);
    if (!cs.backgroundImage.includes(location.origin + '/js/skins/deck/sprites/')) out.push(`sprite not same-origin: ${name(el)} ${cs.backgroundImage}`);
  }
  return { out, fams: [...fams].sort() };
});

/* every box of the drawn parts (not text runs) on the 2 px art grid */
const gridAudit = page => page.evaluate(() => {
  const root = document.getElementById('skinRoot');
  const out = [];
  const odd = v => Math.abs(Math.round(v) - v) > 0.01 || Math.round(v) % 2 !== 0;
  const parts = root.querySelectorAll('.dk-device, .dk-device *, .dk-drawer, .dk-bar, .dk-bar2, .dk-tabs, .dk-tab, .dk-search, .dk-filter, .dk-list, .dk-mini, .dk-mini *');
  for (const el of parts) {
    if (!el.getClientRects().length) continue;
    const bb = el.getBoundingClientRect();
    if (!bb.width || !bb.height) continue;                                              // empty readout
    if ([...el.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim())) continue;   // text runs: font metrics
    if (el.matches('.dk-t, .dk-line, .dk-jl-foot, .dk-brand, .dk-volwrap, .dk-volcap, .dk-volval, .dk-counter, .dk-sleep, .dk-fav')) continue;
    if (el.closest('.dk-ic') || el.matches('.dk-cap, .dk-wins')) continue;
    const r = el.getBoundingClientRect();
    if ([r.left, r.top, r.width, r.height].some(odd)) out.push(`${el.className} @ ${r.left},${r.top} ${r.width}x${r.height}`);
  }
  return out;
});

test.describe('DECK pixel rules', () => {
  test('no blur, no radius, no smooth radial, only Press Start 2P / VT323 — full, on air, drawer, mini, both finishes', async ({ page }) => {
    await boot(page);
    const all = [];
    const famsSeen = new Set();
    const run = async where => { const r = await pixelAudit(page); all.push(...r.out.map(x => `${where}: ${x}`)); r.fams.forEach(f => famsSeen.add(f)); };
    await run('standby');
    await page.locator('#skinRoot [data-rr="preset"][data-slot="0"]').click();
    await waitSnap(page, s => s.transport === 'onair');
    await publish(page, { song: SONGS.normal });
    await run('on air');
    await page.locator('body').click({ position: { x: 440, y: 6 } });
    await page.keyboard.press('F2');
    await run('on air black');
    await openDrawer(page);
    await run('drawer');
    await R(page, 'browse').click();
    await goMini(page, true);
    await run('mini');
    expect(all).toEqual([]);
    expect([...famsSeen].sort()).toEqual(['Press Start 2P', 'VT323']);
    // the fonts really loaded (no silent fallback to a system face)
    expect(await page.evaluate(() => ['8px "Press Start 2P"', '20px VT323'].map(f => document.fonts.check(f)))).toEqual([true, true]);
  });

  test('every drawn part sits on the 2 px art grid (full, drawer, mini)', async ({ page }) => {
    await boot(page);
    expect(await gridAudit(page)).toEqual([]);
    await openDrawer(page);
    expect(await gridAudit(page)).toEqual([]);
    await R(page, 'browse').click();
    await goMini(page, true);
    expect(await gridAudit(page)).toEqual([]);
  });

  test('sprites are small, same-origin PNGs drawn at art resolution (2x display)', async ({ page }) => {
    await boot(page);
    const info = await page.evaluate(async () => {
      const out = {};
      for (const n of ['cone-l', 'cone-r', 'reel', 'vu', 'knob', 'mknob']) {
        const r = await fetch(`/js/skins/deck/sprites/${n}.png`);
        const b = await r.blob();
        const bmp = await createImageBitmap(b);
        out[n] = { bytes: b.size, w: bmp.width, h: bmp.height };
      }
      return out;
    });
    const total = Object.values(info).reduce((s, x) => s + x.bytes, 0);
    expect(total).toBeLessThan(200 * 1024);
    expect(info.reel).toEqual(expect.objectContaining({ w: 160, h: 20 }));     // 8 frames × 20
    expect(info.vu).toEqual(expect.objectContaining({ w: 234, h: 31 }));       // 9 frames × 26
    expect(info.knob).toEqual(expect.objectContaining({ w: 640, h: 40 }));     // 16 frames × 40
    expect(info['cone-l']).toEqual(expect.objectContaining({ w: 246, h: 82 })); // 3 sizes × 82
    // displayed at exactly 2 CSS px per art pixel
    const sizes = await page.evaluate(() => Object.fromEntries(['.dk-reel', '.dk-vuface', '.dk-knob', '.dk-cone-l', '.dk-cone-r']
      .map(s => [s, getComputedStyle(document.querySelector('#skinRoot ' + s)).backgroundSize])));
    expect(sizes).toEqual({ '.dk-reel': '320px 40px', '.dk-vuface': '468px 62px', '.dk-knob': '1280px 80px', '.dk-cone-l': '492px 164px', '.dk-cone-r': '432px 144px' });
  });
});

/* ---------------------------------------------------------------- */
/* the skin kit's checks, run for DECK from here                  */
/* ---------------------------------------------------------------- */
