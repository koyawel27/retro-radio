/* Engine state snapshot (skin-evolution T1.1): app/js/engine/snapshot.js is
   kept current by the existing modules and fires a coalesced 'rr:state'.
   Same boot/mocking approach as smoke.spec.mjs (copied: that file has no
   exports). The snapshot is read in-page through the module itself. */
import { test, expect } from '@playwright/test';

const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';

function station(i) {
  return {
    stationuuid: `uuid-${String(i).padStart(3, '0')}`,
    name: `TEST STATION ${String(i).padStart(2, '0')}`,
    country: 'Testland',
    countrycode: 'TS',
    tags: 'pop,rock',
    codec: 'MP3',
    bitrate: 128,
    favicon: '',
    homepage: `https://example.example/station${i}`,
    url_resolved: `https://stream.example/${i}.mp3`,
  };
}
const PAGE_A = Array.from({ length: 30 }, (_, i) => station(i));
const PAGE_B = Array.from({ length: 12 }, (_, i) => station(30 + i));
const COUNTRIES = [{ iso_3166_1: 'TS', name: 'Testland', stationcount: 42 }];
const TAGS = [{ name: 'pop', stationcount: 500 }];

async function mockAPI(page, { searchPages = [PAGE_A], fail = false } = {}) {
  let call = 0;
  await page.route(API, route => {
    if (fail) return route.abort();
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) {
      const batch = searchPages[Math.min(call++, searchPages.length - 1)];
      return route.fulfill({ json: batch });
    }
    if (path.includes('/countries')) return route.fulfill({ json: COUNTRIES });
    if (path.includes('/tags')) return route.fulfill({ json: TAGS });
    return route.fulfill({ json: [] });
  });
}

/* fake transport (smoke.spec pattern): no network media requests */
const AUDIO_STUB = `
  const proto = HTMLMediaElement.prototype;
  const realSrc = Object.getOwnPropertyDescriptor(proto, 'src');
  Object.defineProperty(proto, 'src', {
    get() { return realSrc.get.call(this); },
    set(v) { this.__stubSrc = v; },
    configurable: true,
  });
  proto.load = function () {};
  proto.play = function () {
    Object.defineProperty(this, 'paused', { value: false, configurable: true });
    this.dispatchEvent(new Event('play'));
    if (!window.__holdPlaying) this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  };
  proto.pause = function () {
    Object.defineProperty(this, 'paused', { value: true, configurable: true });
    this.dispatchEvent(new Event('pause'));
  };
`;

/* minimal __TAURI__ (tauri-sim.spec pattern) so proxy.js wires the real
   song-title paths: the 'stream-meta' listener and the get_last_title poll.
   The audio stub above neuters src, so the fake proxy port is never hit. */
const TAURI_STUB = `
  window.__FAKE_TITLE = null;
  window.__listeners = {};
  window.__TAURI__ = {
    core: {
      invoke: (cmd) => {
        if (cmd === 'get_proxy_port') return Promise.resolve(9);
        if (cmd === 'get_last_title') return Promise.resolve(window.__FAKE_TITLE);
        if (cmd === 'get_mini_mode') return Promise.resolve(false);
        if (cmd === 'get_playpause_count') return Promise.resolve(0);
        if (cmd === 'toggle_mini_mode') return Promise.resolve(false);
        return Promise.resolve(null);
      },
    },
    event: {
      listen: (name, fn) => { window.__listeners[name] = fn; return Promise.resolve(() => {}); },
    },
  };
`;

async function boot(page, opts = {}) {
  await mockAPI(page, opts);
  await page.addInitScript(AUDIO_STUB);
  if (opts.tauri) await page.addInitScript(TAURI_STUB);
  await page.goto(PAGE);
  const first = opts.fail ? 'SOMA FM GROOVE SALAD' : 'TEST STATION 00';
  await expect(page.locator('#list .row').first()).toContainText(first);
}

const snap = page => page.evaluate(() => import('/js/engine/snapshot.js').then(m => m.getState()));
const pollSnap = (page, pick, opts) => expect.poll(async () => pick(await snap(page)), opts);

/* ---- tests ---- */

test('engine state: initial snapshot after boot', async ({ page }) => {
  await boot(page);
  await pollSnap(page, s => s.search.status).toBe('ok');
  const s = await snap(page);
  expect(s).toMatchObject({
    transport: 'standby', statusKind: 'off', statusText: 'OFF', notice: null,
    station: null, song: null, meta: '', localTime: '', onAirSince: null,
    playing: false, volume: 80, muted: false, activePreset: -1,
    sleep: { active: false, remaining: 0, minutes: 0 },
    search: { status: 'ok', hasMore: true, count: 30, filtersFailed: false },
    net: true, mini: false, pinned: false, lowBw: false,
  });
  expect(s.presets).toHaveLength(8);
  expect(s.presets.every(p => p === null)).toBe(true);
});

test('engine state: getState() is frozen', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    const m = await import('/js/engine/snapshot.js');
    const s = m.getState();
    try { s.volume = 1; } catch { /* strict callers throw */ }
    return {
      frozen: Object.isFrozen(s), sleepFrozen: Object.isFrozen(s.sleep),
      searchFrozen: Object.isFrozen(s.search), presetsFrozen: Object.isFrozen(s.presets),
      unchanged: s.volume === 80 && m.getState().volume === 80,
    };
  });
  expect(r).toEqual({ frozen: true, sleepFrozen: true, searchFrozen: true, presetsFrozen: true, unchanged: true });
});

test('engine state: tuning → onair → paused → stopped, onAirSince set then cleared', async ({ page }) => {
  await page.addInitScript(() => { window.__holdPlaying = true; });
  await boot(page);
  await page.locator('#list .row').first().click();
  await pollSnap(page, s => s.transport).toBe('tuning');
  let s = await snap(page);
  expect(s).toMatchObject({ statusKind: 'buf', statusText: 'TUNING...', onAirSince: null, song: null });
  expect(s.station).toEqual({
    uuid: 'uuid-000', name: 'TEST STATION 00', country: 'Testland', countrycode: 'TS',
    codec: 'MP3', bitrate: 128, favicon: '', homepage: 'https://example.example/station0', tags: 'pop,rock',
  });
  expect(s.meta).toBe('MP3 128K · TS');

  // the stream starts flowing
  const before = Date.now();
  await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('playing')));
  await pollSnap(page, s => s.transport).toBe('onair');
  s = await snap(page);
  expect(s).toMatchObject({ statusKind: 'on', statusText: 'ON AIR', playing: true });
  expect(s.onAirSince).toBeGreaterThanOrEqual(before - 1000);
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR');

  // a second 'playing' while already on air keeps the original timestamp
  const since = s.onAirSince;
  await page.evaluate(() => document.querySelector('audio').dispatchEvent(new Event('playing')));
  expect((await snap(page)).onAirSince).toBe(since);

  await page.locator('#btnPlay').click();               // pause
  await pollSnap(page, s => s.statusText).toBe('PAUSED');
  s = await snap(page);
  expect(s).toMatchObject({ transport: 'standby', statusKind: 'pause', playing: false, onAirSince: null });
  expect(s.station.uuid).toBe('uuid-000');

  await page.locator('#btnStop').click();
  await pollSnap(page, s => s.statusText).toBe('OFF');
  s = await snap(page);
  expect(s).toMatchObject({ transport: 'standby', statusKind: 'off', station: null, song: null, meta: '', localTime: '', onAirSince: null, playing: false });
});

test('engine state: song title arrives (stream-meta event and get_last_title poll)', async ({ page }) => {
  await boot(page, { tauri: true });
  await page.locator('#list .row').first().click();
  await pollSnap(page, s => s.transport).toBe('onair');
  expect((await snap(page)).song).toBeNull();
  // instant path: proxy.js's stream-meta listener → audio.js applyTitle
  await page.evaluate(() => window.__listeners['stream-meta']({ payload: 'Artist — One' }));
  await pollSnap(page, s => s.song).toBe('Artist — One');
  await expect(page.locator('#lcdSong')).toContainText('ARTIST');
  // authoritative path: the 3 s get_last_title poll
  await page.evaluate(() => { window.__FAKE_TITLE = 'Artist — Two'; });
  await pollSnap(page, s => s.song, { timeout: 8000 }).toBe('Artist — Two');
  // a new station resets the song
  await page.evaluate(() => { window.__FAKE_TITLE = null; });
  await page.locator('#list .row').nth(1).click();
  await pollSnap(page, s => s.station && s.station.uuid).toBe('uuid-001');
  expect((await snap(page)).song).toBeNull();
});

test('engine state: volume and mute', async ({ page }) => {
  await boot(page);
  await page.locator('#vol').fill('40');
  await pollSnap(page, s => s.volume).toBe(40);
  await page.locator('#btnMute').click();
  await pollSnap(page, s => s.muted).toBe(true);
  expect((await snap(page)).volume).toBe(40);
  await page.locator('#btnMute').click();
  await pollSnap(page, s => s.muted).toBe(false);
});

test('engine state: sleep 15 min is active and counts down', async ({ page }) => {
  await boot(page);
  await page.locator('#btnSleep').click();
  await pollSnap(page, s => s.sleep.active).toBe(true);
  let s = await snap(page);
  expect(s.sleep.minutes).toBe(15);
  expect(s.sleep.remaining).toBeGreaterThan(890);
  expect(s.sleep.remaining).toBeLessThanOrEqual(900);
  await pollSnap(page, s => s.sleep.remaining, { timeout: 4000 }).toBeLessThan(900);
  // cycle through 30, 60, off
  for (let i = 0; i < 3; i++) await page.locator('#btnSleep').click();
  await pollSnap(page, s => s.sleep).toEqual({ active: false, remaining: 0, minutes: 0 });
});

test('engine state: search hasMore true then false after a partial MORE page', async ({ page }) => {
  await boot(page, { searchPages: [PAGE_A, PAGE_B] });
  await pollSnap(page, s => s.search).toEqual({ status: 'ok', hasMore: true, count: 30, filtersFailed: false });
  await page.locator('#btnMore').click();
  await pollSnap(page, s => s.search).toEqual({ status: 'ok', hasMore: false, count: 42, filtersFailed: false });
  await expect(page.locator('#btnMore')).toBeHidden();
});

test('engine state: API failure → emergency status, filtersFailed, net offline', async ({ page }) => {
  await boot(page, { fail: true });
  await pollSnap(page, s => s.search.status).toBe('emergency');
  const s = await snap(page);
  expect(s.search).toEqual({ status: 'emergency', hasMore: false, count: 10, filtersFailed: true });
  expect(s.net).toBe(false);
});

test('engine state: net follows offline/online', async ({ page, context }) => {
  await boot(page);
  await pollSnap(page, s => s.net).toBe(true);
  await context.setOffline(true);
  await pollSnap(page, s => s.net).toBe(false);
  await expect(page.locator('#netStatus')).toHaveText('NET: OFFLINE');
  await context.setOffline(false);
  await pollSnap(page, s => s.net).toBe(true);
});

test('engine state: rr:status notice set and cleared', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'SCANNING...', kind: 'buf' } })));
  await pollSnap(page, s => s.notice).toEqual({ text: 'SCANNING...', kind: 'buf' });
  expect((await snap(page)).statusText).toBe('OFF');       // transport status is untouched
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { restore: true } })));
  await pollSnap(page, s => s.notice).toBeNull();
  await expect(page.locator('#lcdStatus')).toHaveText('OFF');
});

test('engine state: a burst of publishes fires rr:state once', async ({ page }) => {
  await boot(page);
  await page.waitForTimeout(300);                            // let boot traffic settle
  const r = await page.evaluate(async () => {
    const m = await import('/js/engine/snapshot.js');
    const seen = [];
    const off = m.subscribe(s => seen.push(s));
    const was = m.getState().pinned;
    m.publish({ pinned: !was });
    m.publish({ pinned: was });
    m.publish({ pinned: !was, lowBw: m.getState().lowBw });  // unchanged key is ignored
    const sync = seen.length;
    await new Promise(res => setTimeout(res, 50));
    const after = seen.length;
    m.publish({ pinned: !was });                             // no change → no event
    await new Promise(res => setTimeout(res, 50));
    const noop = seen.length;
    off();
    m.publish({ pinned: was });
    await new Promise(res => setTimeout(res, 50));
    // AbortSignal unsubscribes too
    const ac = new AbortController();
    let viaSignal = 0;
    m.subscribe(() => viaSignal++, ac.signal);
    ac.abort();
    m.publish({ pinned: !was });
    await new Promise(res => setTimeout(res, 50));
    m.publish({ pinned: was });
    return { sync, after, noop, final: seen.length, pinned: seen[0] && seen[0].pinned, expected: !was, viaSignal, frozen: Object.isFrozen(seen[0]) };
  });
  expect(r.sync).toBe(0);           // dispatched in a microtask, not synchronously
  expect(r.after).toBe(1);
  expect(r.noop).toBe(1);
  expect(r.final).toBe(1);          // unsubscribed listener gets nothing
  expect(r.pinned).toBe(r.expected);
  expect(r.viaSignal).toBe(0);
  expect(r.frozen).toBe(true);
});

test('engine state: PIN, LOW BW and presets/activePreset', async ({ page }) => {
  await boot(page);
  await page.locator('#btnPin').click();
  await pollSnap(page, s => s.pinned).toBe(true);
  await page.locator('#btnPin').click();
  await pollSnap(page, s => s.pinned).toBe(false);

  await page.locator('#btnService').click();
  await page.locator('.svc-toggle', { hasText: 'LOW BW' }).click();
  await pollSnap(page, s => s.lowBw).toBe(true);
  await page.locator('.svc-toggle', { hasText: 'LOW BW' }).click();
  await pollSnap(page, s => s.lowBw).toBe(false);
  await page.keyboard.press('Escape');

  // store P1 (render.js storePreset). It does not call syncTransport, so the
  // snapshot picks the new slot up on the next transport sync (here: pause).
  await page.locator('#list .row').first().click();
  await pollSnap(page, s => s.transport).toBe('onair');
  await page.keyboard.press('Shift+1');
  await expect(page.locator('#presetStrip .pkey').first()).toContainText('TEST STATION 00');
  await page.locator('#btnPlay').click();
  await pollSnap(page, s => s.activePreset).toBe(0);
  const s = await snap(page);
  expect(s.presets[0].uuid).toBe('uuid-000');
  // another station → no active preset
  await page.locator('#list .row').nth(1).click();
  await pollSnap(page, s => s.activePreset).toBe(-1);
});
