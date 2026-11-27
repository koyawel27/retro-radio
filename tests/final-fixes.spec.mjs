/* Final review fixes (skin-evolution T6.1): one test (or two) per finding.
   S1 CLASSIC bars stop drawing while a device skin is shown, resume after
   S2 engine loadFilters: in-flight dedupe + filterSeq latest-wins
   N1 CLASSIC left MAXIMIZED comes back maximized (geom.maximized)
   N2 booting into a device skin keeps CLASSIC's remembered geometry
   N3 a corrupted rr.finish (JSON primitive) does not break F2
   N4 a skinhost.js load error does not stop CLASSIC booting
   (N1 / N5 Rust halves: src-tauri/src/main.rs final_fix_tests.)
   Harness copied from phase2-fixes.spec.mjs / skin-host.spec.mjs (spec files
   have no exports): fixture skins under /__fixtures/skins/*, optional
   __TAURI__ stub, stubbed media element. */
import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const API = /api\.radio-browser\.info\/json\//;
const PAGE = 'http://127.0.0.1:8931';
const FIX = fileURLToPath(new URL('./fixtures/skins/', import.meta.url));
const HIDE_RULE = 'body[data-skin]:not([data-skin="classic"]) :is(.flicker, #crt, .masthead, #lcd, .deck, #tapeLog, #seekRow, main.screen, footer.statusbar) { display: none !important; }';

function station(i) {
  return {
    stationuuid: `uuid-${String(i).padStart(3, '0')}`,
    name: `TEST STATION ${String(i).padStart(2, '0')}`,
    country: 'Testland', countrycode: 'TS', tags: 'pop,rock', codec: 'MP3', bitrate: 128, favicon: '',
    homepage: `https://example.example/station${i}`, url_resolved: `https://stream.example/${i}.mp3`,
  };
}
const STATIONS = Array.from({ length: 30 }, (_, i) => station(i));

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

/* every 2D draw call on CLASSIC's #viz canvas (S1) */
const VIZ_SPY = `
  window.__vizDraws = 0;
  for (const m of ['fillRect', 'clearRect']) {
    const real = CanvasRenderingContext2D.prototype[m];
    CanvasRenderingContext2D.prototype[m] = function (...a) {
      if (this.canvas && this.canvas.id === 'viz') window.__vizDraws++;
      return real.apply(this, a);
    };
  }
`;

/* Rust simulated (phase2-fixes pattern): set_window_profile answers with the
   size it was asked for at window.__GEOM's position */
const TAURI_STUB = `
  window.__invokes = [];
  window.__MINI = false;
  window.__GEOM = { w: 430, h: 660, x: 100, y: 50, mini: false, maximized: false };
  window.__TAURI__ = {
    core: {
      invoke: (cmd, args) => {
        window.__invokes.push({ cmd, args: args ? JSON.parse(JSON.stringify(args)) : null });
        if (cmd === 'get_proxy_port') return Promise.resolve(1);
        if (cmd === 'get_last_title') return Promise.resolve(null);
        if (cmd === 'get_mini_mode') return Promise.resolve(window.__MINI);
        if (cmd === 'get_playpause_count') return Promise.resolve(0);
        if (cmd === 'toggle_mini_mode') { window.__MINI = !window.__MINI; return Promise.resolve(window.__MINI); }
        if (cmd === 'set_window_profile') {
          const f = args.profile.full;
          return Promise.resolve({ ...window.__GEOM, w: f.w, h: f.h });
        }
        if (cmd === 'get_window_geometry') return Promise.resolve({ ...window.__GEOM });
        if (cmd === 'set_window_height_delta') return Promise.resolve({ ...window.__GEOM, h: window.__GEOM.h + args.delta });
        return Promise.resolve(null);
      },
    },
    event: { listen: () => Promise.resolve(() => {}) },
  };
`;

async function setup(page, { tauri = false, seed, before, waitHost = true, inits = [] } = {}) {
  await page.addInitScript(AUDIO_STUB);
  for (const s of inits) await page.addInitScript(s);
  if (tauri) await page.addInitScript(TAURI_STUB);
  if (seed) await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, seed);
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) return route.fulfill({ json: STATIONS });
    if (path.includes('/countries')) return route.fulfill({ json: [{ iso_3166_1: 'TS', name: 'Testland', stationcount: 42 }] });
    if (path.includes('/tags')) return route.fulfill({ json: [{ name: 'pop', stationcount: 500 }] });
    return route.fulfill({ json: [] });
  });
  await page.route(`${PAGE}/__fixtures/skins/**`, async route => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    try {
      const body = await readFile(FIX + name, 'utf8');
      return route.fulfill({ status: 200, contentType: name.endsWith('.css') ? 'text/css' : 'text/javascript', body });
    } catch {
      return route.fulfill({ status: 404, body: 'not found' });
    }
  });
  await page.route(`${PAGE}/ui.css`, async route => {
    const res = await route.fetch();
    if (res.status() === 200) return route.fulfill({ response: res });
    return route.fulfill({ status: 200, contentType: 'text/css', body: HIDE_RULE });
  });
  if (before) await before(page);
  await page.goto(PAGE);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
  if (!waitHost) return;
  await page.waitForFunction(() => !!window.__rrSkins);
  await page.evaluate(async () => {
    const reg = await import('/js/skins/registry.js');
    reg.registerSkin({
      id: 'ok', label: 'OK', load: () => import('/__fixtures/skins/generic.js?id=ok'), css: '/__fixtures/skins/skin.css',
    });
  });
}

const req = (page, id) => page.evaluate(id => window.__rrSkins.request(id), id);
const onAir = page => page.waitForFunction(async () => (await import('/js/engine/snapshot.js')).getState().transport === 'onair');
const draws = page => page.evaluate(() => window.__vizDraws);
const profiles = page => page.evaluate(() => window.__invokes.filter(i => i.cmd === 'set_window_profile').map(i => i.args.profile));

test.describe('final review fixes', () => {
  test('S1: CLASSIC bars draw nothing while a device skin is shown, resume after CLASSIC returns', async ({ page }) => {
    await setup(page, { inits: [VIZ_SPY] });
    await page.evaluate(st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })), STATIONS[0]);
    await onAir(page);
    // sanity: on air in CLASSIC the bars loop draws
    let before = await draws(page);
    await page.waitForTimeout(300);
    expect(await draws(page)).toBeGreaterThan(before);

    expect(await req(page, 'ok')).toBe('ok');
    await page.waitForTimeout(100);            // the frame already queued may land
    before = await draws(page);
    await page.waitForTimeout(600);
    expect(await draws(page) - before).toBe(0);

    expect(await req(page, 'classic')).toBe('classic');
    before = await draws(page);
    await page.waitForTimeout(400);
    expect(await draws(page)).toBeGreaterThan(before);
    expect(await page.evaluate(() => document.querySelector('audio').paused)).toBe(false);
  });

  test('S2: loadFilters while one is in flight returns the same promise — one request', async ({ page }) => {
    await setup(page, { waitHost: false });
    await page.waitForFunction(async () => (await import('/js/engine/search.js')).getFilterLists().countries.length > 0);
    let hits = 0;
    await page.route(u => u.pathname.includes('/json/countries'), async route => {
      hits++;
      await new Promise(r => setTimeout(r, 400));
      return route.fulfill({ json: [{ iso_3166_1: 'TS', name: 'Testland', stationcount: 42 }] });
    });
    const r = await page.evaluate(async () => {
      const s = await import('/js/engine/search.js');
      const p1 = s.loadFilters();
      const p2 = s.loadFilters();           // a device skin asking while the lists are empty
      await Promise.all([p1, p2]);
      return { same: p1 === p2, lists: s.getFilterLists() };
    });
    expect(r.same).toBe(true);
    expect(hits).toBe(1);
    expect(r.lists.failed).toBe(false);
    expect(r.lists.countries).toEqual([{ code: 'TS', name: 'Testland', count: 42 }]);
  });

  test('S2: an older failing load never overwrites a newer success (explicit RETRY is fresh)', async ({ page }) => {
    await setup(page, { waitHost: false });
    await page.waitForFunction(async () => (await import('/js/engine/search.js')).getFilterLists().countries.length > 0);
    let hits = 0;
    await page.route(u => u.pathname.includes('/json/countries'), async route => {
      const n = ++hits;
      // hit 2 = the RETRY: succeeds at once. Every other hit belongs to the
      // first load (hit 1 slow, then api.js's mirror failover): all fail
      if (n === 2) return route.fulfill({ json: [{ iso_3166_1: 'TS', name: 'Testland', stationcount: 42 }] });
      if (n === 1) await new Promise(r => setTimeout(r, 600));
      return route.abort();
    });
    const r = await page.evaluate(async () => {
      const s = await import('/js/engine/search.js');
      const snap = await import('/js/engine/snapshot.js');
      const p1 = s.loadFilters();
      await new Promise(res => setTimeout(res, 50));
      // explicit RETRY while the first is still in flight: a fresh load
      const p2 = typeof s.retryFilters === 'function' ? s.retryFilters() : s.loadFilters({ fresh: true });
      await Promise.allSettled([p1, p2]);
      return { lists: s.getFilterLists(), failedSnap: snap.getState().search.filtersFailed };
    });
    expect(hits).toBeGreaterThanOrEqual(2);
    expect(r.lists.failed).toBe(false);
    expect(r.failedSnap).toBe(false);
    expect(r.lists.countries).toEqual([{ code: 'TS', name: 'Testland', count: 42 }]);
    await expect(page.locator('#selCountry option')).toHaveText(['ALL COUNTRIES', 'TESTLAND']);
  });

  test('N1: CLASSIC left maximized → the profile on return carries maximized:true (+ last normal geometry)', async ({ page }) => {
    await setup(page, { tauri: true, seed: { 'rr.geom': JSON.stringify({ classic: { x: 120, y: 80, w: 500, h: 700 } }) } });
    await page.evaluate(() => { window.__GEOM = { w: 1280, h: 680, x: 0, y: 0, mini: false, maximized: true }; });
    expect(await req(page, 'ok')).toBe('ok');
    await page.evaluate(() => { window.__GEOM = { w: 480, h: 300, x: 300, y: 200, mini: false, maximized: false }; });
    expect(await req(page, 'classic')).toBe('classic');
    const p = await profiles(page);
    expect(p[p.length - 1]).toEqual({
      full: { w: 430, h: 660, resize: 'both', min_w: 360, min_h: 520 },
      mini: { w: 400, h: 250 },
      geom: { x: 120, y: 80, w: 500, h: 700, maximized: true },
    });
  });

  test('N1: maximized with no remembered geometry → geom {maximized:true} only (Rust centres 430×660)', async ({ page }) => {
    await setup(page, { tauri: true });
    await page.evaluate(() => { window.__GEOM = { w: 1280, h: 680, x: 0, y: 0, mini: false, maximized: true }; });
    expect(await req(page, 'ok')).toBe('ok');
    await page.evaluate(() => { window.__GEOM = { w: 480, h: 300, x: 300, y: 200, mini: false, maximized: false }; });
    expect(await req(page, 'classic')).toBe('classic');
    const p = await profiles(page);
    expect(p[p.length - 1].geom).toEqual({ maximized: true });
  });

  test('N2: booting straight into a device skin leaves rr.geom.classic untouched', async ({ page }) => {
    const classic = { x: 120, y: 80, w: 500, h: 700 };
    await setup(page, {
      tauri: true,
      seed: { 'rr.skin': JSON.stringify('deck'), 'rr.geom': JSON.stringify({ classic }) },
    });
    await page.waitForFunction(() => window.__rrSkins.active() === 'deck');
    await page.waitForTimeout(100);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('rr.geom')));
    expect(saved.classic).toEqual(classic);
    // and the way back to CLASSIC uses it
    expect(await req(page, 'classic')).toBe('classic');
    const p = await profiles(page);
    expect(p[p.length - 1].geom).toEqual(classic);
  });

  test('N3: a corrupted rr.finish (JSON primitive) → F2 in a device skin still saves the finish', async ({ page }) => {
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await setup(page, { seed: { 'rr.finish': '"x"' } });
    expect(await req(page, 'ok')).toBe('ok');
    await page.keyboard.press('F2');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('rr.finish'))).toBe(JSON.stringify({ ok: 'two' }));
    expect(errors).toEqual([]);
  });

  test('N4: skinhost.js failing to load does not stop CLASSIC booting', async ({ page }) => {
    const logs = [];
    page.on('console', m => { if (m.type() === 'error') logs.push(m.text()); });
    await setup(page, {
      waitHost: false,
      before: p => p.route(/\/js\/skinhost\.js(\?|$)/, route => route.fulfill({ status: 500, body: 'boom' })),
    });
    await expect(page.locator('#list .row')).toHaveCount(30);
    await page.locator('#list .row').first().click();
    await onAir(page);
    expect(await page.evaluate(() => document.querySelector('audio').paused)).toBe(false);
    expect(await page.evaluate(() => window.__rrSkins)).toBeUndefined();
    expect(logs.some(t => t.includes('[skinhost]'))).toBe(true);
  });
});
