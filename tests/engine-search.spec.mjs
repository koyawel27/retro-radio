/* Engine search + presets + shared station list (skin-evolution T1.5/T1.6):
   app/js/engine/search.js (latest-query-wins, MORE serialisation, EMERGENCY,
   filter lists), app/js/engine/presets.js (store / clear / step publish the
   snapshot at once) and app/js/ui/stationlist.js (grid layout).
   Same boot/mocking approach as smoke.spec.mjs (copied: that file has no
   exports). Engine calls run in-page through the modules themselves. */
import { test, expect } from '@playwright/test';

const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';

function station(i, prefix = 'TEST STATION') {
  return {
    stationuuid: `uuid-${String(i).padStart(3, '0')}`,
    name: `${prefix} ${String(i).padStart(2, '0')}`,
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
const COUNTRIES = [
  { iso_3166_1: 'TS', name: 'Testland', stationcount: 42 },
  { iso_3166_1: 'XX', name: 'Tinyland', stationcount: 2 },        // ≤ 4 stations: dropped
];
const TAGS = [{ name: 'pop', stationcount: 500 }];

/* search handler: `search(url)` → {json, delay} */
async function mockAPI(page, { search, fail = false } = {}) {
  await page.route(API, async route => {
    if (fail) return route.abort();
    const url = new URL(route.request().url());
    if (url.pathname.includes('/stations/search')) {
      const r = search ? search(url) : { json: url.searchParams.get('offset') === '0' ? PAGE_A : PAGE_B };
      if (r.delay) await new Promise(res => setTimeout(res, r.delay));
      return route.fulfill({ json: r.json });
    }
    if (url.pathname.includes('/countries')) return route.fulfill({ json: COUNTRIES });
    if (url.pathname.includes('/tags')) return route.fulfill({ json: TAGS });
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
    this.dispatchEvent(new Event('playing'));
    return Promise.resolve();
  };
  proto.pause = function () {
    Object.defineProperty(this, 'paused', { value: true, configurable: true });
    this.dispatchEvent(new Event('pause'));
  };
`;

async function boot(page, opts = {}) {
  await mockAPI(page, opts);
  await page.addInitScript(AUDIO_STUB);
  if (opts.seed) {
    await page.addInitScript(seed => {
      if (sessionStorage.getItem('__seeded')) return;
      sessionStorage.setItem('__seeded', '1');
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, JSON.stringify(v));
    }, opts.seed);
  }
  await page.goto(PAGE);
  const first = opts.fail ? 'SOMA FM GROOVE SALAD' : (opts.first || 'TEST STATION 00');
  await expect(page.locator('#list .row').first()).toContainText(first);
}

const snap = page => page.evaluate(() => import('/js/engine/snapshot.js').then(m => m.getState()));
const pollSnap = (page, pick, opts) => expect.poll(async () => pick(await snap(page)), opts);

/* ---- search ---- */

test('engine search: latest query wins — a slow stale response is discarded', async ({ page }) => {
  await boot(page, {
    search: url => {
      const name = url.searchParams.get('name');
      if (name === 'slow') return { json: Array.from({ length: 5 }, (_, i) => station(100 + i, 'STALE')), delay: 1500 };
      if (name === 'fast') return { json: Array.from({ length: 3 }, (_, i) => station(200 + i, 'FRESH')) };
      return { json: PAGE_A };
    },
  });
  await page.evaluate(async () => {
    const s = await import('/js/engine/search.js');
    s.setQuery('  slow ');
    s.setQuery('fast');
  });
  await expect(page.locator('#list .row').first()).toContainText('FRESH 200');
  await pollSnap(page, s => s.search).toEqual({ status: 'ok', hasMore: false, count: 3, filtersFailed: false });
  await page.waitForTimeout(2000);                         // the stale reply lands and is dropped
  await expect(page.locator('#list .row')).toHaveCount(3);
  await expect(page.locator('#list')).not.toContainText('STALE');
  const st = await page.evaluate(async () => {
    const s = await import('/js/state.js');
    return { query: s.search.query, n: s.search.stations.length, loading: s.search.loading };
  });
  expect(st).toEqual({ query: 'fast', n: 3, loading: false });
  await expect(page.locator('#hits')).toHaveText('3');
});

test('engine search: MORE is serialised — one page fetch at a time', async ({ page }) => {
  let moreCalls = 0;
  await boot(page, {
    search: url => {
      if (url.searchParams.get('offset') === '0') return { json: PAGE_A };
      moreCalls++;
      return { json: PAGE_B, delay: 800 };
    },
  });
  await expect(page.locator('#hits')).toHaveText('30+');
  await page.evaluate(async () => {
    const s = await import('/js/engine/search.js');
    s.more(); s.more(); s.more();
  });
  await expect(page.locator('#list .row')).toHaveCount(42);
  expect(moreCalls).toBe(1);
  await pollSnap(page, s => s.search).toEqual({ status: 'ok', hasMore: false, count: 42, filtersFailed: false });
  await expect(page.locator('#hits')).toHaveText('42');
  await expect(page.locator('#btnMore')).toBeHidden();
});

test('engine search: filters, filter lists and setFilter', async ({ page }) => {
  await boot(page);
  const lists = await page.evaluate(async () => (await import('/js/engine/search.js')).getFilterLists());
  expect(lists).toEqual({ countries: [{ code: 'TS', name: 'Testland', count: 42 }], tags: [{ name: 'pop', count: 500 }], failed: false });
  await expect(page.locator('#selCountry option')).toHaveText(['ALL COUNTRIES', 'TESTLAND']);
  const req = page.waitForRequest(r => r.url().includes('countrycode=TS') && r.url().includes('tag=pop'));
  await page.evaluate(async () => {
    const s = await import('/js/engine/search.js');
    s.setFilter('tag', 'pop');
    s.setFilter('nonsense', 'x');                        // ignored
    s.setFilter('country', 'TS');
    return s.buildQuery(0);
  });
  await req;
  const q = await page.evaluate(async () => (await import('/js/engine/search.js')).buildQuery(0));
  expect(q).toContain('countrycode=TS');
  expect(q).not.toContain('nonsense');
});

test('engine search: total failure → emergency status, hint and failed lists', async ({ page }) => {
  await boot(page, { fail: true });
  await pollSnap(page, s => s.search).toEqual({ status: 'emergency', hasMore: false, count: 10, filtersFailed: true });
  await expect(page.locator('#list .hint').first()).toHaveText('DATABASE OFFLINE — EMERGENCY STATIONS LOADED');
  await expect(page.locator('#btnRetryFilters')).toBeVisible();
  await expect(page.locator('#hits')).toHaveText('10');
  const lists = await page.evaluate(async () => (await import('/js/engine/search.js')).getFilterLists());
  expect(lists).toEqual({ countries: [], tags: [], failed: true });
});

/* ---- presets ---- */

const FAV_A = { uuid: 'uuid-900', name: 'ALPHA FM', country: 'Testland', countrycode: 'TS', tags: '', codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.example/a.mp3' };
const FAV_B = { uuid: 'uuid-901', name: 'BRAVO FM', country: 'Testland', countrycode: 'TS', tags: '', codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.example/b.mp3' };

test('engine presets: store / clear update the snapshot immediately', async ({ page }) => {
  await boot(page);
  await page.locator('#list .row').first().click();
  await pollSnap(page, s => s.transport).toBe('onair');
  const r = await page.evaluate(async () => {
    const p = await import('/js/engine/presets.js');
    const { getState } = await import('/js/engine/snapshot.js');
    const out = {};
    out.stored = p.storePreset(2);
    let s = getState();                                  // same tick: no transport sync in between
    out.afterStore = { slot: s.presets[2] && s.presets[2].uuid, active: s.activePreset };
    p.clearPreset(2);
    s = getState();
    out.afterClear = { slot: s.presets[2], active: s.activePreset };
    return out;
  });
  expect(r).toEqual({ stored: true, afterStore: { slot: 'uuid-000', active: 2 }, afterClear: { slot: null, active: -1 } });
  await expect(page.locator('#presetStrip .pkey').nth(2)).toHaveClass(/empty/);
  // storing without a station is refused
  const refused = await page.evaluate(async () => {
    const s = await import('/js/state.js');
    const saved = s.store.current;
    s.store.current = null;
    const ok = (await import('/js/engine/presets.js')).storePreset(0);
    s.store.current = saved;
    return ok;
  });
  expect(refused).toBe(false);
});

test('engine presets: stepPreset skips empty slots and wraps; tunePreset', async ({ page }) => {
  await boot(page, { seed: { 'rr.presets': [null, FAV_A, null, null, FAV_B, null, null, null], 'rr.favorites': [FAV_A, FAV_B] } });
  const got = await page.evaluate(async () => {
    const p = await import('/js/engine/presets.js');
    const s = await import('/js/state.js');
    const seen = [];
    const h = e => seen.push(e.detail.uuid);
    document.addEventListener('rr:play', h);
    const step = (cur, dir) => { s.store.current = cur; p.stepPreset(dir); };
    step(null, 1);                           // no preset loaded → first stored slot
    step(s.store.presets[1], 1);             // P2 → P5 (skips P3, P4)
    step(s.store.presets[4], 1);             // P5 → wraps to P2
    step(s.store.presets[1], -1);            // P2 ← wraps to P5
    const empty = p.tunePreset(0);           // empty slot: nothing
    const tuned = p.tunePreset(4);
    document.removeEventListener('rr:play', h);
    return { seen, empty, tuned };
  });
  expect(got).toEqual({ seen: ['uuid-900', 'uuid-901', 'uuid-900', 'uuid-901', 'uuid-901'], empty: false, tuned: true });
});

test('engine presets: media prev/next go straight to engine stepPreset (no stepper hook)', async ({ page }) => {
  await page.addInitScript(() => {
    window.__mediaHandlers = {};
    const ms = navigator.mediaSession;
    if (ms && ms.setActionHandler) {
      const orig = ms.setActionHandler.bind(ms);
      ms.setActionHandler = (name, fn) => { window.__mediaHandlers[name] = fn; try { orig(name, fn); } catch { /* */ } };
    }
  });
  await boot(page, { seed: { 'rr.presets': [FAV_A, null, FAV_B, null, null, null, null, null], 'rr.favorites': [FAV_A, FAV_B] } });
  const has = await page.evaluate(async () => ({
    stepper: 'setPresetStepper' in (await import('/js/engine/player.js')),
    next: typeof window.__mediaHandlers.nexttrack,
  }));
  expect(has).toEqual({ stepper: false, next: 'function' });
  await page.evaluate(() => window.__mediaHandlers.nexttrack());
  await pollSnap(page, s => s.station && s.station.uuid).toBe('uuid-900');
  await page.evaluate(() => window.__mediaHandlers.nexttrack());
  await pollSnap(page, s => s.station && s.station.uuid).toBe('uuid-901');
  await pollSnap(page, s => s.activePreset).toBe(2);
});

/* ---- ui/stationlist ---- */

test('ui/stationlist: grid layout renders rows with textContent and plays via onPlay', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    const ui = await import('/js/ui/stationlist.js');
    const box = document.createElement('div');
    document.body.appendChild(box);
    const items = [
      { stationuuid: 'g-1', name: '<b>BOLD</b> FM' },
      { uuid: 'g-2', name: 'SECOND' },
    ];
    const played = [];
    const list = ui.createStationList(box, () => items, {
      layout: 'grid',
      row: st => { const d = document.createElement('div'); d.className = 'tile'; d.textContent = st.name; return d; },
      onPlay: st => played.push(st.name),
      empty: '<div class="hint">EMPTY</div>',
    });
    const n = list.render();
    const out = {
      n,
      grid: box.classList.contains('sl-grid'),
      tiles: box.querySelectorAll('.tile').length,
      bold: box.querySelectorAll('b').length,
      text: box.firstElementChild.textContent,
      uuids: list.rows().map(t => t.dataset.uuid),
    };
    list.cursorMove(1);
    list.cursorMove(1);
    list.cursorPlay();
    box.firstElementChild.click();
    list.refreshActive({ uuid: 'g-2' }, true);
    out.selected = list.rows().map(t => t.classList.contains('selected'));
    out.active = list.rows().map(t => t.className);
    out.played = played;
    items.length = 0;
    out.emptyN = list.render();
    out.emptyText = box.textContent;
    box.remove();
    return out;
  });
  expect(r).toEqual({
    n: 2, grid: true, tiles: 2, bold: 0, text: '<b>BOLD</b> FM', uuids: ['g-1', 'g-2'],
    selected: [false, true], active: ['tile', 'tile selected active playing'],
    played: ['SECOND', '<b>BOLD</b> FM'], emptyN: 0, emptyText: 'EMPTY',
  });
});
