/* Engine library (skin-evolution T1.4): app/js/engine/library.js owns the
   SERVICE logic — settings toggles, M3U + v2 backup builders, import/restore,
   ADD STATION validation/creation, session data estimate. The CLASSIC panel
   (app/js/skins/classic/service.js) only paints and calls in.
   Same boot/mocking approach as smoke.spec.mjs (copied: that file has no
   exports). Engine calls run in-page through the module itself. */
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

async function mockAPI(page) {
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) return route.fulfill({ json: PAGE_A });
    if (path.includes('/countries')) return route.fulfill({ json: [{ iso_3166_1: 'TS', name: 'Testland', stationcount: 42 }] });
    if (path.includes('/tags')) return route.fulfill({ json: [{ name: 'pop', stationcount: 500 }] });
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

/* capture clipboard writes (readText back needs a permission headless denies) */
const CLIP_STUB = `
  window.__copies = [];
  const orig = navigator.clipboard.writeText.bind(navigator.clipboard);
  navigator.clipboard.writeText = t => { window.__copies.push(String(t)); return orig(t); };
`;

/* ---- the seeded store (non-ASCII, a missing name, a custom station, sparse slots) ---- */
const FAV_A = { uuid: 'uuid-900', name: 'CAFÉ — NOCTURNE "FM"', country: 'France', countrycode: 'FR', tags: 'jazz,lounge', codec: 'AAC', bitrate: 64, url_resolved: 'https://stream.example/cafe.aac' };
const FAV_B = { uuid: 'custom-attic-pirate-99-9', name: 'ATTIC PIRATE 99.9', country: 'CUSTOM', url_resolved: 'https://stream.example/custom/attic.mp3', url: 'https://stream.example/custom/attic.mp3' };
const FAV_C = { uuid: 'uuid-901', name: '', country: 'Testland', countrycode: 'TS', tags: '', codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.example/noname.mp3' };
const HIST = [{ uuid: 'uuid-902', name: 'ゆめ RADIO', country: 'Japan', countrycode: 'JP', tags: 'jpop', codec: 'MP3', bitrate: 192, url_resolved: 'https://stream.example/yume.mp3' }];
const SEED = {
  'rr.favorites': [FAV_A, FAV_B, FAV_C],
  'rr.history': HIST,
  'rr.presets': [FAV_A, null, null, FAV_B, null, null, null, null],
  'rr.volume': 62,
  'rr.theme': 'walnut',
};

/* recorded from the PRE-SPLIT app/js/service.js (COPY BACKUP on this seed,
   working tree at 38c5510 + T1.1 snapshot edits) before library.js existed.
   The split must keep this byte-identical. */
const EXPECTED_BACKUP =
  "{\"app\":\"radio-tron-3000\",\"version\":2,\"favorites\":[{\"uuid\":\"uuid-900\",\"name\":\"CAFÉ — NOCTURNE \\\"FM\\\"\",\"country\":\"France\",\"countrycode\":\"FR\",\"tags\":\"jazz,lounge\",\"codec\":\"AAC\",\"bitrate\":64,\"url_resolved\":\"https://stream.example/cafe.aac\"},{\"uuid\":\"custom-attic-pirate-99-9\",\"name\":\"ATTIC PIRATE 99.9\",\"country\":\"CUSTOM\",\"url_resolved\":\"https://stream.example/custom/attic.mp3\",\"url\":\"https://stream.example/custom/attic.mp3\"},{\"uuid\":\"uuid-901\",\"name\":\"\",\"country\":\"Testland\",\"countrycode\":\"TS\",\"tags\":\"\",\"codec\":\"MP3\",\"bitrate\":128,\"url_resolved\":\"https://stream.example/noname.mp3\"}],\"history\":[{\"uuid\":\"uuid-902\",\"name\":\"ゆめ RADIO\",\"country\":\"Japan\",\"countrycode\":\"JP\",\"tags\":\"jpop\",\"codec\":\"MP3\",\"bitrate\":192,\"url_resolved\":\"https://stream.example/yume.mp3\"}],\"presets\":[{\"uuid\":\"uuid-900\",\"name\":\"CAFÉ — NOCTURNE \\\"FM\\\"\",\"country\":\"France\",\"countrycode\":\"FR\",\"tags\":\"jazz,lounge\",\"codec\":\"AAC\",\"bitrate\":64,\"url_resolved\":\"https://stream.example/cafe.aac\"},null,null,{\"uuid\":\"custom-attic-pirate-99-9\",\"name\":\"ATTIC PIRATE 99.9\",\"country\":\"CUSTOM\",\"url_resolved\":\"https://stream.example/custom/attic.mp3\",\"url\":\"https://stream.example/custom/attic.mp3\"},null,null,null,null],\"volume\":62,\"theme\":\"walnut\"}";

const EXPECTED_M3U =
  '#EXTM3U\n' +
  '#EXTINF:-1,CAFÉ — NOCTURNE "FM"\nhttps://stream.example/cafe.aac\n' +
  '#EXTINF:-1,ATTIC PIRATE 99.9\nhttps://stream.example/custom/attic.mp3\n' +
  '#EXTINF:-1,UNKNOWN\nhttps://stream.example/noname.mp3\n';

async function boot(page, seed = SEED) {
  await mockAPI(page);
  await page.addInitScript(AUDIO_STUB);
  await page.addInitScript(CLIP_STUB);
  await page.addInitScript(s => {
    if (sessionStorage.getItem('__seeded')) return;
    sessionStorage.setItem('__seeded', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, JSON.stringify(v));
  }, seed);
  await page.goto(PAGE);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
}

/* run fn(libraryModule) in-page (module passed as a handle: the CSP forbids eval) */
const lib = async (page, fn) => {
  const m = await page.evaluateHandle(() => import('/js/engine/library.js'));
  return page.evaluate(fn, m);
};
const snap = page => page.evaluate(() => import('/js/engine/snapshot.js').then(m => m.getState()));

/* ---- tests ---- */

test('library: COPY BACKUP on the seeded store equals the recorded v2 string', async ({ page }) => {
  await boot(page);
  await page.locator('#btnService').click();
  await page.locator('#servicePanel button', { hasText: 'COPY BACKUP' }).click();
  await expect.poll(() => page.evaluate(() => window.__copies.length)).toBe(1);
  const text = await page.evaluate(() => window.__copies[0]);
  expect(text).toBe(EXPECTED_BACKUP);
});

test('library: engine backup builder and M3U builder (no DOM)', async ({ page }) => {
  await boot(page);
  const r = await lib(page, m => ({
    backup: m.backupText(document.body.dataset.theme),
    obj: m.backupObject('walnut'),
    m3u: m.m3uText(),
  }));
  expect(r.backup).toBe(EXPECTED_BACKUP);
  expect(Object.keys(r.obj)).toEqual(['app', 'version', 'favorites', 'history', 'presets', 'volume', 'theme']);
  expect(r.m3u).toBe(EXPECTED_M3U);
});

test('library: importing the recorded backup restores the same store', async ({ page }) => {
  await boot(page, {});            // empty install, CRT, volume 80
  await expect(page.locator('#presetCount')).toHaveText('0');
  const backup = JSON.parse(EXPECTED_BACKUP);
  await page.locator('#btnService').click();
  await page.locator('#servicePanel input[type=file]').setInputFiles({
    name: 'backup.json', mimeType: 'application/json',
    buffer: Buffer.from(EXPECTED_BACKUP),
  });
  await expect(page.locator('body')).toHaveAttribute('data-theme', 'walnut');
  await expect(page.locator('#vol')).toHaveValue('62');
  await expect(page.locator('#volPct')).toHaveText('62');
  await expect(page.locator('#presetCount')).toHaveText('3');
  const ls = await page.evaluate(() => ({
    fav: JSON.parse(localStorage.getItem('rr.favorites')),
    hist: JSON.parse(localStorage.getItem('rr.history')),
    presets: JSON.parse(localStorage.getItem('rr.presets')),
    vol: JSON.parse(localStorage.getItem('rr.volume')),
    theme: localStorage.getItem('rr.theme'),
    audioVol: document.querySelector('audio').volume,
  }));
  expect(ls.fav).toEqual(backup.favorites);
  expect(ls.hist).toEqual(backup.history);
  expect(ls.presets).toEqual(backup.presets);
  expect(ls.vol).toBe(62);
  expect(ls.theme).toContain('walnut');
  expect(ls.audioVol).toBeCloseTo(0.62);
  // the snapshot follows (volume via setVolume, presets via refreshPresets)
  const s = await snap(page);
  expect(s.volume).toBe(62);
  expect(s.presets[0].uuid).toBe('uuid-900');
  expect(s.presets[3].uuid).toBe('custom-attic-pirate-99-9');
  // a fresh export from the restored store is byte-identical
  const again = await lib(page, m => m.backupText(document.body.dataset.theme));
  expect(again).toBe(EXPECTED_BACKUP);
});

test('library: import validation drops bad records; v1 leaves presets alone', async ({ page }) => {
  await boot(page);
  const r = await lib(page, m => {
    window.__applied = [];
    m.importBackup({
      version: 1,
      favorites: [{ uuid: 'x', url_resolved: 'https://a.example/x' }, { uuid: 'nourl' }, null, 'str'],
      history: 'nope',
      presets: [],
      volume: 250,
      theme: 7,
    }, { setVolume: v => { window.__applied.push(['vol', v]); }, applyTheme: t => { window.__applied.push(['theme', t]); } });
    return import('/js/state.js').then(s => ({
      fav: s.store.favorites.map(f => f.uuid),
      hist: s.store.history.length,
      presets: s.store.presets.map(p => p && p.uuid),
      applied: window.__applied,
    }));
  });
  expect(r.fav).toEqual(['x']);
  expect(r.hist).toBe(1);                               // history not an array → untouched
  expect(r.presets).toEqual(['uuid-900', null, null, 'custom-attic-pirate-99-9', null, null, null, null]);
  expect(r.applied).toEqual([['vol', 100]]);             // clamped; non-string theme ignored
});

test('library: ADD STATION validation and creation results', async ({ page }) => {
  await boot(page);
  const r = await lib(page, m => ({
    noName: m.addStation('   ', 'https://x.example/a'),
    badUrl: m.addStation('X', 'ftp://x.example/a'),
    spaceUrl: m.addStation('X', 'https://x.example/a b'),
    dupe: m.addStation('Other', ' https://stream.example/cafe.aac '),
    slug1: m.slugUnique('Attic Pirate 99.9'),
    slugEmpty: m.slugUnique('***'),
    slugLong: m.slugUnique('A very long station name that keeps going'),
    ok: m.addStation('  Attic   Pirate 99.9 ', ' HTTPS://new.example/live '),
  }));
  expect(r.noName).toEqual({ ok: false, error: 'NAME REQUIRED', field: 'name' });
  expect(r.badUrl).toEqual({ ok: false, error: 'HTTP(S) URL REQUIRED', field: 'url' });
  expect(r.spaceUrl).toEqual({ ok: false, error: 'HTTP(S) URL REQUIRED', field: 'url' });
  expect(r.dupe).toEqual({ ok: false, error: 'ALREADY IN FAVORITES', field: null });
  expect(r.slug1).toBe('custom-attic-pirate-99-9-2');
  expect(r.slugEmpty).toBe('custom-station');
  expect(r.slugLong).toBe('custom-a-very-long-station-name');
  expect(r.ok.ok).toBe(true);
  expect(r.ok.station).toEqual({
    uuid: 'custom-attic-pirate-99-9-2', name: 'Attic   Pirate 99.9', country: 'CUSTOM',
    url_resolved: 'HTTPS://new.example/live', url: 'HTTPS://new.example/live',
  });
  const favs = await page.evaluate(() => JSON.parse(localStorage.getItem('rr.favorites')));
  expect(favs).toHaveLength(4);
  expect(favs[3].uuid).toBe('custom-attic-pirate-99-9-2');
});

test('library: settings toggles persist; LOW BW publishes lowBw and paints body.lowbw', async ({ page }) => {
  await boot(page);
  expect((await snap(page)).lowBw).toBe(false);
  const r = await lib(page, m => ({
    sfx: m.toggleSetting('sfx'),
    auto: m.toggleSetting('autoplay'),
    low: m.toggleSetting('datasaver'),
    bogus: m.toggleSetting('volume'),
    get: [m.getSetting('sfx'), m.getSetting('autoplay'), m.getSetting('datasaver')],
  }));
  expect(r).toEqual({ sfx: false, auto: true, low: true, bogus: undefined, get: [false, true, true] });
  const ls = await page.evaluate(() => ['rr.sfx', 'rr.autoplay', 'rr.datasaver'].map(k => localStorage.getItem(k)));
  expect(ls).toEqual(['false', 'true', 'true']);
  await expect.poll(async () => (await snap(page)).lowBw).toBe(true);
  await expect(page.locator('body')).toHaveClass(/\blowbw\b/);
  await lib(page, m => m.toggleSetting('datasaver'));
  await expect.poll(async () => (await snap(page)).lowBw).toBe(false);
  await expect(page.locator('body')).not.toHaveClass(/\blowbw\b/);
});

test('library: session data estimate getter', async ({ page }) => {
  await boot(page);
  const r = await lib(page, async m => {
    const s = await import('/js/state.js');
    s.store.estBytes = 3 * 1048576 + 524288;
    return m.sessionMB();
  });
  expect(r).toBeCloseTo(3.5);
  await page.locator('#btnService').click();
  await expect(page.locator('#servicePanel .svc-note').first()).toHaveText('SESSION DATA: 3.5 MB (EST)');
});
