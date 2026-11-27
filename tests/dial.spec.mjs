/* Engine dial tuning (skin-evolution T5.1): app/js/engine/dial.js moves a
   needle through presets / faves / world and opens ONE stream after the
   needle rests REST_MS. Boot/mocking copied from engine-state.spec.mjs (that
   file has no exports). Time is driven with page.clock, installed after boot
   so the app starts normally, then paused; the dial reads the global setTimeout at call
   time, so its rest timer runs on the fake clock. */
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
const PAGE_SHORT = Array.from({ length: 5 }, (_, i) => station(i));
const COUNTRIES = [{ iso_3166_1: 'TS', name: 'Testland', stationcount: 42 }];
const TAGS = [{ name: 'pop', stationcount: 500 }];

async function mockAPI(page, { searchPages = [PAGE_A] } = {}) {
  let call = 0;
  await page.route(API, route => {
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
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  };
  proto.pause = function () {
    Object.defineProperty(this, 'paused', { value: true, configurable: true });
    this.dispatchEvent(new Event('pause'));
  };
`;

/* boot, record every rr:play / rr:dialtick, then take over the clock */
async function boot(page, opts = {}) {
  await mockAPI(page, opts);
  await page.addInitScript(AUDIO_STUB);
  await page.addInitScript(() => {
    window.__plays = [];
    window.__ticks = 0;
    document.addEventListener('rr:play', e => {
      const s = e.detail || {};
      window.__plays.push(s.uuid || s.stationuuid || '');
    });
    document.addEventListener('rr:dialtick', () => { window.__ticks++; });
  });
  await page.goto(PAGE);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
  await freezeClock(page);
}

/* install the fake clock, then stop it: from here only runFor drives time.
   install() leaves the fake clock RUNNING in real time, and pauseAt(t)
   throws "Cannot fast-forward to the past" once the page clock has passed
   t. The old pauseAt(Date.now() + 1000) took t from Node before the
   round-trip, so a page that lagged > 1 s behind (machine under load) made
   boot() throw — the cancel() flake at this file's line 256. Take t from
   the page's own clock, and if load still makes us miss it, retry: pauseAt
   stops the clock before it checks t, so the retry reads a stopped clock. */
async function freezeClock(page) {
  await page.clock.install();
  for (let k = 0; ; k++) {
    const now = await page.evaluate(() => Date.now());
    try { await page.clock.pauseAt(now + 1000); return; } catch (e) {
      if (k >= 3 || !/past/i.test(String(e && e.message))) throw e;
    }
  }
}

/* run fn(dialModule, stateModule, arg) in the page (string expression:
   evaluated over CDP, so the page CSP does not apply) */
const dial = (page, fn, arg) => page.evaluate(
  `(async () => (${fn})(await import('/js/engine/dial.js'), await import('/js/state.js'), ${JSON.stringify(arg ?? null)}))()`);

const plays = page => page.evaluate(() => window.__plays.slice());
/* let rr:state microtasks settle */
const settle = page => page.evaluate(() => new Promise(r => queueMicrotask(() => queueMicrotask(r))));

/* ---- tests ---- */

test('dial: 10 steps within 400 ms then rest → ONE rr:play for the final station', async ({ page }) => {
  await boot(page);
  await dial(page, d => d.setBand('world'));
  for (let k = 0; k < 10; k++) {
    if (k) await page.clock.runFor(35);          // steps at t = 0, 35 … 315 ms
    await dial(page, d => d.step(1));
  }
  expect(await plays(page)).toEqual([]);
  expect(await dial(page, d => d.getDial())).toMatchObject({ band: 'world', index: 10, count: 30, pending: true });
  expect(await page.evaluate(() => window.__ticks)).toBe(10);
  await page.clock.runFor(399);
  expect(await plays(page)).toEqual([]);
  await page.clock.runFor(2);
  expect(await plays(page)).toEqual(['uuid-010']);
  await page.clock.runFor(2000);
  expect(await plays(page)).toEqual(['uuid-010']);
  await settle(page);
  expect(await dial(page, d => d.getDial())).toMatchObject({ index: 10, pending: false, station: { uuid: 'uuid-010' } });
  const snapDial = await page.evaluate(async () => (await import('/js/engine/snapshot.js')).getState().dial);
  expect(snapDial).toMatchObject({ band: 'world', index: 10, count: 30, pending: false });
});

test('dial: a step during the wait re-arms the timer (step at 300 → tune at 700)', async ({ page }) => {
  await boot(page);
  await dial(page, d => d.setBand('world'));
  await dial(page, d => d.step(1));
  await page.clock.runFor(300);
  await dial(page, d => d.step(1));
  await page.clock.runFor(150);                  // t = 450: the first timer would have fired
  expect(await plays(page)).toEqual([]);
  await page.clock.runFor(240);                  // t = 690
  expect(await plays(page)).toEqual([]);
  await page.clock.runFor(20);                   // t = 710
  expect(await plays(page)).toEqual(['uuid-002']);
});

test('dial: setIndex follows the same rest rule', async ({ page }) => {
  await boot(page);
  await dial(page, d => d.setBand('world'));
  expect(await dial(page, d => d.setIndex(7))).toBe(7);
  await page.clock.runFor(300);
  expect(await dial(page, d => d.setIndex(99))).toBe(29);   // clamped
  await page.clock.runFor(399);
  expect(await plays(page)).toEqual([]);
  await page.clock.runFor(2);
  expect(await plays(page)).toEqual(['uuid-029']);
});

test('dial: resting on the already-playing station opens nothing', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').nth(3).click();           // uuid-003 plays
  await settle(page);
  await page.evaluate(() => { window.__plays = []; });
  await dial(page, d => d.setBand('world'));
  expect(await dial(page, d => d.getDial().index)).toBe(3);
  await dial(page, d => d.step(1));
  await page.clock.runFor(100);
  await dial(page, d => d.step(-1));                          // back onto the playing one
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual([]);
  expect(await dial(page, d => d.getDial().pending)).toBe(false);
});

test('dial: presets band skips empty slots and clamps at the ends (no wrap)', async ({ page }) => {
  await boot(page);
  await dial(page, (d, st, list) => {
    st.setPreset(1, list[5]);
    st.setPreset(4, list[6]);
    st.setPreset(6, list[7]);
  }, PAGE_A);
  await dial(page, d => d.setBand('presets'));
  let g = await dial(page, d => d.getDial());
  expect(g).toMatchObject({ band: 'presets', index: 1, count: 8, station: { uuid: 'uuid-005' } });
  expect(await dial(page, d => d.stations().map(s => (s ? s.uuid : null))))
    .toEqual([null, 'uuid-005', null, null, 'uuid-006', null, 'uuid-007', null]);
  expect(await dial(page, d => d.step(1))).toBe(4);
  expect(await dial(page, d => d.step(1))).toBe(6);
  expect(await dial(page, d => d.step(1))).toBe(6);           // clamped, no wrap
  expect(await dial(page, d => d.step(5))).toBe(6);
  expect(await dial(page, d => d.step(-2))).toBe(1);
  expect(await dial(page, d => d.step(-1))).toBe(1);          // clamped at the low end
  await page.clock.runFor(401);
  expect(await plays(page)).toEqual(['uuid-005']);
});

test('dial: faves / world clamp at both ends', async ({ page }) => {
  await boot(page);
  await dial(page, (d, st, list) => { st.toggleFavorite(list[2]); st.toggleFavorite(list[9]); }, PAGE_A);
  await dial(page, d => d.setBand('faves'));
  expect(await dial(page, d => d.getDial())).toMatchObject({ band: 'faves', index: 0, count: 2 });
  expect(await dial(page, d => d.step(-1))).toBe(0);
  expect(await dial(page, d => d.step(5))).toBe(1);
  expect(await dial(page, d => d.step(1))).toBe(1);
  await page.clock.runFor(401);
  expect(await plays(page)).toEqual(['uuid-009']);
});

test('dial: setBand puts the needle on the playing station when it is in the band', async ({ page }) => {
  await boot(page);
  await dial(page, (d, st, list) => {
    st.toggleFavorite(list[1]); st.toggleFavorite(list[4]); st.toggleFavorite(list[8]);
    st.setPreset(2, list[8]);
  }, PAGE_A);
  await page.locator('#list .row').nth(8).click();           // uuid-008 plays
  await settle(page);
  await page.evaluate(() => { window.__plays = []; });
  expect(await dial(page, d => d.setBand('faves'))).toMatchObject({ band: 'faves', index: 2, pending: false });
  expect(await dial(page, d => d.setBand('presets'))).toMatchObject({ band: 'presets', index: 2 });
  expect(await dial(page, d => d.setBand('world'))).toMatchObject({ band: 'world', index: 8 });
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual([]);                      // setBand never tunes
  // a band without the playing station: index 0
  await dial(page, (d, st) => st.toggleFavorite(st.store.favorites[2]));
  expect(await dial(page, d => d.setBand('faves'))).toMatchObject({ index: 0, count: 2 });
});

test('dial: playback changed elsewhere moves the needle without tuning', async ({ page }) => {
  await boot(page);
  await dial(page, d => d.setBand('world'));
  const seen = await dial(page, d => {
    window.__dialSeen = [];
    d.onChange(x => window.__dialSeen.push(x.index));
    return d.getDial().index;
  });
  expect(seen).toBe(0);
  await page.locator('#list .row').nth(12).click();          // list click → rr:play from render
  await settle(page);
  expect(await dial(page, d => d.getDial())).toMatchObject({ index: 12, pending: false, station: { uuid: 'uuid-012' } });
  expect(await page.evaluate(() => window.__dialSeen)).toContain(12);
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual(['uuid-012']);           // only the click's own play
});

test('dial: an external play during the wait drops the pending tune', async ({ page }) => {
  await boot(page);
  await dial(page, d => d.setBand('world'));
  await dial(page, d => d.step(3));
  await page.clock.runFor(200);
  await page.locator('#list .row').nth(20).click();
  await settle(page);
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual(['uuid-020']);
  expect(await dial(page, d => d.getDial())).toMatchObject({ index: 20, pending: false });
});

test('dial: world band follows search results (index clamped)', async ({ page }) => {
  await boot(page, { searchPages: [PAGE_A, PAGE_SHORT] });
  await dial(page, d => d.setBand('world'));
  await dial(page, d => d.setIndex(20));
  await dial(page, d => d.cancel());
  expect(await dial(page, d => d.getDial())).toMatchObject({ index: 20, count: 30 });
  await page.evaluate(async () => (await import('/js/engine/search.js')).doSearch(true));
  await settle(page);
  expect(await dial(page, d => d.getDial())).toMatchObject({ band: 'world', index: 4, count: 5, station: { uuid: 'uuid-004' } });
  const snapDial = await page.evaluate(async () => (await import('/js/engine/snapshot.js')).getState().dial);
  expect(snapDial).toMatchObject({ index: 4, count: 5 });
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual([]);                      // clamping is not tuning
});

test('dial: cancel() prevents the pending tune', async ({ page }) => {
  await boot(page);
  await dial(page, d => d.setBand('world'));
  await dial(page, d => d.step(2));
  expect(await dial(page, d => d.getDial().pending)).toBe(true);
  await page.clock.runFor(200);
  await dial(page, d => d.cancel());
  expect(await dial(page, d => d.getDial())).toMatchObject({ index: 2, pending: false });
  await page.clock.runFor(2000);
  expect(await plays(page)).toEqual([]);
});

test('dial: onChange signal unsubscribes; bad band is ignored', async ({ page }) => {
  await boot(page);
  const r = await dial(page, d => {
    const ac = new AbortController();
    let n = 0;
    d.onChange(() => { n++; }, ac.signal);
    d.setBand('world');
    d.step(1);
    const before = n;
    ac.abort();
    d.step(1);
    d.cancel();
    const bad = d.setBand('nope').band;
    return { before, after: n, bad, bands: d.BANDS, rest: d.REST_MS };
  });
  expect(r.before).toBeGreaterThan(0);
  expect(r.after).toBe(r.before);
  expect(r.bad).toBe('world');
  expect(r.bands).toEqual(['presets', 'faves', 'world']);
  expect(r.rest).toBe(400);
});

/* ---- T5.3 review fixes ---- */

const PAGE_B = Array.from({ length: 30 }, (_, i) => station(100 + i));
const PAGE_SHIFT = [station(50), ...PAGE_A.slice(0, 29)];   // every old station one place later
const engine = (page, mod, fn, arg) => page.evaluate(
  `(async () => (${fn})(await import('/js/engine/${mod}.js'), await import('/js/state.js'), ${JSON.stringify(arg ?? null)}))()`);

test('dial: re-choosing the playing station cancels a pending dial tune', async ({ page }) => {
  await boot(page);
  await dial(page, (d, st, list) => { st.setPreset(0, list[1]); st.setPreset(2, list[3]); }, PAGE_A);
  await engine(page, 'presets', p => p.tunePreset(0));        // P1 plays
  await settle(page);
  await dial(page, d => d.setBand('presets'));
  expect(await dial(page, d => d.step(1))).toBe(2);           // needle toward P3
  await page.clock.runFor(200);
  await engine(page, 'presets', p => p.tunePreset(0));        // P1 again (same station)
  await settle(page);
  expect(await dial(page, d => d.getDial().pending)).toBe(false);
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual(['uuid-001', 'uuid-001']);   // no P3 tune
});

test('dial: pausing (OFF) during the wait cancels the pending tune', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').nth(1).click();            // uuid-001 plays
  await settle(page);
  await dial(page, d => d.setBand('world'));
  await dial(page, d => d.step(2));
  await page.clock.runFor(200);
  await engine(page, 'player', p => p.togglePlay());          // OFF
  await settle(page);
  expect(await engine(page, 'snapshot', s => s.getState().statusKind)).toBe('pause');
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual(['uuid-001']);
  expect(await dial(page, d => d.getDial().pending)).toBe(false);
});

test('dial: stepping while paused / stopped still tunes after the rest', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').nth(1).click();
  await settle(page);
  await engine(page, 'player', p => p.togglePlay());          // paused
  await settle(page);
  await dial(page, d => d.setBand('world'));
  await dial(page, d => d.step(2));
  await page.clock.runFor(401);
  expect(await plays(page)).toEqual(['uuid-001', 'uuid-003']);
  await engine(page, 'player', p => p.stopRadio());
  await settle(page);
  await dial(page, d => d.step(1));
  await page.clock.runFor(401);
  expect(await plays(page)).toEqual(['uuid-001', 'uuid-003', 'uuid-004']);
});

test('dial: WORLD results replaced under a pending needle → no tune of the new occupant', async ({ page }) => {
  await boot(page, { searchPages: [PAGE_A, PAGE_B] });
  await dial(page, d => d.setBand('world'));
  await dial(page, d => d.step(1));                            // armed on uuid-001
  await page.clock.runFor(100);
  await engine(page, 'search', s => s.doSearch(true));
  await expect.poll(() => dial(page, d => d.stations()[1] && d.stations()[1].stationuuid)).toBe('uuid-101');
  await settle(page);
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual([]);
  expect(await dial(page, d => d.getDial().pending)).toBe(false);
});

test('dial: FAVES — un-hearting the station under a pending needle → no tune', async ({ page }) => {
  await boot(page);
  await dial(page, (d, st, list) => { st.toggleFavorite(list[2]); st.toggleFavorite(list[9]); st.toggleFavorite(list[5]); }, PAGE_A);
  await dial(page, d => d.setBand('faves'));
  expect(await dial(page, d => d.step(1))).toBe(1);           // armed on uuid-009
  await page.clock.runFor(100);
  await engine(page, 'presets', (p, st) => p.toggleFavorite(st.store.favorites[1]));   // un-heart it
  await settle(page);
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual([]);                      // uuid-005 (now at index 1) not tuned
});

test('dial: PRESETS — the slot under a pending needle overwritten → no tune of the new occupant', async ({ page }) => {
  await boot(page);
  await dial(page, (d, st, list) => { st.setPreset(0, list[1]); st.setPreset(2, list[3]); }, PAGE_A);
  await dial(page, d => d.setBand('presets'));
  expect(await dial(page, d => d.step(1))).toBe(2);           // armed on uuid-003
  await page.clock.runFor(100);
  await dial(page, (d, st, list) => st.setPreset(2, list[8]), PAGE_A);   // overwritten (restore / other skin)
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual([]);                      // uuid-008 not tuned
});

test('dial: PRESETS — storePreset over the armed slot drops the pending tune at once', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').nth(7).click();            // uuid-007 plays
  await settle(page);
  await dial(page, (d, st, list) => { st.setPreset(0, list[1]); st.setPreset(2, list[3]); }, PAGE_A);
  await dial(page, d => d.setBand('presets'));
  expect(await dial(page, d => d.step(1))).toBe(2);           // armed on uuid-003
  await page.clock.runFor(100);
  await engine(page, 'presets', p => p.storePreset(2));       // slot 3 := uuid-007
  await settle(page);
  expect(await dial(page, d => d.getDial().pending)).toBe(false);
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual(['uuid-007']);
});

test('dial: a WORLD refresh with nothing pending puts the needle on the playing station (no tune)', async ({ page }) => {
  await boot(page, { searchPages: [PAGE_A, PAGE_SHIFT] });
  await page.locator('#list .row').nth(5).click();            // uuid-005 plays
  await settle(page);
  await dial(page, d => d.setBand('world'));
  expect(await dial(page, d => d.getDial().index)).toBe(5);
  await engine(page, 'search', s => s.doSearch(true));
  await expect.poll(() => dial(page, d => d.stations()[0] && d.stations()[0].stationuuid)).toBe('uuid-050');
  await settle(page);
  expect(await dial(page, d => d.getDial())).toMatchObject({ index: 6, pending: false, station: { uuid: 'uuid-005' } });
  await page.clock.runFor(1000);
  expect(await plays(page)).toEqual(['uuid-005']);
});

/* sfx.js: the static burst while turning (CONCEPTS §4). Every burst makes
   exactly one AudioBufferSourceNode, so count those. */
const BURST_COUNTER = `
  window.__bursts = 0;
  const Real = window.AudioContext || window.webkitAudioContext;
  if (Real) {
    window.AudioContext = class extends Real {
      createBufferSource() { window.__bursts++; return super.createBufferSource(); }
    };
  }
`;

test('dial: turning plays the static burst through the SFX gate, throttled', async ({ page }) => {
  await page.addInitScript(BURST_COUNTER);
  await boot(page);
  await dial(page, d => d.setBand('world'));
  const bursts = () => page.evaluate(() => window.__bursts);
  // 5 steps at once: one burst (at most one per 80 ms)
  let b0 = await bursts();
  await dial(page, d => { for (let k = 0; k < 5; k++) d.step(1); });
  expect(await bursts() - b0).toBe(1);
  // 5 quick steps 35 ms apart: at least one, no more than the steps
  await page.clock.runFor(100);
  b0 = await bursts();
  for (let k = 0; k < 5; k++) {
    if (k) await page.clock.runFor(35);
    await dial(page, d => d.step(1));
  }
  const n = await bursts() - b0;
  expect(n).toBeGreaterThanOrEqual(1);
  expect(n).toBeLessThan(5);
  // SFX off: silent (measured before any rest, so no rr:play burst counts)
  await page.clock.runFor(1000);
  await dial(page, (d, st) => { st.store.sfx = false; });
  b0 = await bursts();
  for (let k = 0; k < 5; k++) {
    await page.clock.runFor(100);
    await dial(page, d => d.step(1));
  }
  expect(await bursts() - b0).toBe(0);
});
