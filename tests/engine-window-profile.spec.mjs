/* Window profiles (skin-evolution T2.1): app/js/engine/window.js
   applyProfile / getGeometry / growHeight → the Rust commands
   set_window_profile / get_window_geometry / set_window_height_delta.
   Asserts exact command names + argument shapes, that Rust's RETURN VALUE
   (AppliedGeometry) is passed through untouched, and plain-browser nulls.
   Boot/mocking copied from engine-window.spec.mjs (spec files have no
   exports); the IPC stub follows tauri-sim.spec.mjs. */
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

/* Rust side simulated: each geometry command returns a distinct object so
   pass-through is observable; __FAIL makes them reject (Err(String)). */
const TAURI_STUB = `
  window.__invokes = [];
  window.__MINI = false;
  window.__FAIL = false;
  window.__GEOM = { w: 430, h: 660, x: 100, y: 50, mini: false, maximized: false };
  window.__TAURI__ = {
    core: {
      invoke: (cmd, args) => {
        window.__invokes.push({ cmd, args });
        if (cmd === 'get_proxy_port') return Promise.resolve(1);
        if (cmd === 'get_last_title') return Promise.resolve(null);
        if (cmd === 'get_mini_mode') return Promise.resolve(window.__MINI);
        if (cmd === 'get_playpause_count') return Promise.resolve(0);
        if (cmd === 'toggle_mini_mode') { window.__MINI = !window.__MINI; return Promise.resolve(window.__MINI); }
        if (cmd === 'set_tray_tooltip' || cmd === 'set_tray_eq') return Promise.resolve(null);
        if (cmd.startsWith('win_')) return Promise.resolve(null);
        if (cmd === 'set_window_profile' || cmd === 'get_window_geometry' || cmd === 'set_window_height_delta') {
          if (window.__FAIL) return Promise.reject('main window not found');
          const g = { ...window.__GEOM, via: cmd };
          if (cmd === 'set_window_height_delta') g.h += args.delta;
          return Promise.resolve(g);
        }
        return Promise.reject(new Error('unknown cmd ' + cmd));
      },
    },
    event: { listen: () => Promise.resolve(() => {}) },
  };
`;

async function boot(page, { tauri = false } = {}) {
  await mockAPI(page);
  if (tauri) await page.addInitScript(TAURI_STUB);
  await page.goto(PAGE);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
}

const invoked = (page, cmd) => page.evaluate(c => window.__invokes.filter(i => i.cmd === c), cmd);

test('CLASSIC_PROFILE carries CLASSIC\'s current numbers in the contract shape', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    const w = await import('/js/engine/window.js');
    return { p: w.CLASSIC_PROFILE, frozen: Object.isFrozen(w.CLASSIC_PROFILE) && Object.isFrozen(w.CLASSIC_PROFILE.full),
      rust: w.toRustProfile(w.CLASSIC_PROFILE) };
  });
  expect(r.p).toEqual({
    full: { w: 430, h: 660, resize: 'both' },
    mini: { w: 400, h: 250 },
    drawer: { h: 0 },
    minFull: { w: 360, h: 520 },
  });
  expect(r.frozen).toBe(true);
  // = Rust's WindowProfile::default()
  expect(r.rust).toEqual({
    full: { w: 430, h: 660, resize: 'both', min_w: 360, min_h: 520 },
    mini: { w: 400, h: 250 },
  });
});

test('plain browser: applyProfile / getGeometry / growHeight resolve null without throwing', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    const w = await import('/js/engine/window.js');
    return [await w.applyProfile(w.CLASSIC_PROFILE), await w.getGeometry(), await w.growHeight(260),
      await w.applyProfile(undefined), await w.growHeight('junk')];
  });
  expect(r).toEqual([null, null, null, null, null]);
});

test('tauri: exact command names + argument shapes; return values passed through', async ({ page }) => {
  await boot(page, { tauri: true });
  const r = await page.evaluate(async () => {
    const w = await import('/js/engine/window.js');
    const deck = {
      full: { w: 880, h: 420, resize: 'none' },
      mini: { w: 400, h: 110 },
      drawer: { h: 260 },
      minFull: { w: 880, h: 420 },
    };
    const tall = { full: { w: 500, h: 600, resize: 'height' }, mini: { w: 440, h: 28 }, minFull: { w: 500, h: 400 } };
    const noMin = { full: { w: 300, h: 200, resize: 'both' }, mini: { w: 200, h: 28 } };
    return {
      classic: await w.applyProfile(w.CLASSIC_PROFILE),
      deck: await w.applyProfile(deck),
      tall: await w.applyProfile(tall),
      noMin: await w.applyProfile(noMin),
      geom: await w.getGeometry(),
      grow: await w.growHeight(260),
      shrink: await w.growHeight(-260),
    };
  });

  const prof = (await invoked(page, 'set_window_profile')).map(i => i.args);
  expect(prof).toEqual([
    { profile: { full: { w: 430, h: 660, resize: 'both', min_w: 360, min_h: 520 }, mini: { w: 400, h: 250 } } },
    { profile: { full: { w: 880, h: 420, resize: 'none', min_w: 880, min_h: 420 }, mini: { w: 400, h: 110 } } },
    { profile: { full: { w: 500, h: 600, resize: 'height', min_w: 500, min_h: 400 }, mini: { w: 440, h: 28 } } },
    // no minFull: the full size is the minimum
    { profile: { full: { w: 300, h: 200, resize: 'both', min_w: 300, min_h: 200 }, mini: { w: 200, h: 28 } } },
  ]);
  const geo = await invoked(page, 'get_window_geometry');
  expect(geo.length).toBe(1);
  expect(geo[0].args).toBeUndefined();
  expect((await invoked(page, 'set_window_height_delta')).map(i => i.args)).toEqual([{ delta: 260 }, { delta: -260 }]);

  const base = { w: 430, h: 660, x: 100, y: 50, mini: false, maximized: false };
  expect(r.classic).toEqual({ ...base, via: 'set_window_profile' });
  expect(r.deck).toEqual({ ...base, via: 'set_window_profile' });
  expect(r.geom).toEqual({ ...base, via: 'get_window_geometry' });
  expect(r.grow).toEqual({ ...base, h: 920, via: 'set_window_height_delta' });
  expect(r.shrink).toEqual({ ...base, h: 400, via: 'set_window_height_delta' });
});

test('tauri: a rejected command (Rust Err) resolves null; mini state untouched by profiles', async ({ page }) => {
  await boot(page, { tauri: true });
  await page.evaluate(() => { window.__FAIL = true; });
  const r = await page.evaluate(async () => {
    const w = await import('/js/engine/window.js');
    return [await w.applyProfile(w.CLASSIC_PROFILE), await w.getGeometry(), await w.growHeight(10), w.isMini()];
  });
  expect(r).toEqual([null, null, null, false]);
  await expect(page.locator('body')).not.toHaveClass(/\bmini\b/);
  // existing behaviour unchanged: toggleMini still applies its RETURN value
  const on = await page.evaluate(async () => (await import('/js/engine/window.js')).toggleMini());
  expect(on).toBe(true);
  await expect(page.locator('body')).toHaveClass(/\bmini\b/);
});

test('tauri: optional geom {x,y,w,h} is passed through to Rust; invalid geom dropped (G4)', async ({ page }) => {
  await boot(page, { tauri: true });
  await page.evaluate(async () => {
    const w = await import('/js/engine/window.js');
    await w.applyProfile({ ...w.CLASSIC_PROFILE, geom: { x: 120, y: -8, w: 500, h: 700, junk: 1 } });
    await w.applyProfile({ ...w.CLASSIC_PROFILE, geom: { x: 1, y: 2, w: NaN, h: 700 } });
    await w.applyProfile({ ...w.CLASSIC_PROFILE, geom: null });
  });
  const prof = (await invoked(page, 'set_window_profile')).map(i => i.args.profile);
  const classic = { full: { w: 430, h: 660, resize: 'both', min_w: 360, min_h: 520 }, mini: { w: 400, h: 250 } };
  expect(prof).toEqual([{ ...classic, geom: { x: 120, y: -8, w: 500, h: 700 } }, classic, classic]);
});
