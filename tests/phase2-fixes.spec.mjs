/* Phase 2 review fixes (skin-evolution T2.7): one test per reviewer finding.
   1 boot marker cleared when a preparation loses to a later request
   2 remembered CLASSIC geometry (G4) travels in the profile on the way back
   3 MINI with the drawer open closes the drawer through setDrawer(false)
   4 Ctrl+Shift+F2 works with a text control focused
   6 the synthetic Escape at commit only when ui/panels.closePanels is missing
   (5 is Rust-only: src-tauri/src/main.rs unit tests.)
   Harness copied from skin-host.spec.mjs (spec files have no exports):
   fixture skins under /__fixtures/skins/*, optional __TAURI__ stub. */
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

const NOTICES = `
  window.__notices = [];
  document.addEventListener('rr:status', e => { if (e.detail && e.detail.text) window.__notices.push(e.detail.text); });
`;

/* Rust simulated: set_window_profile answers with the size it was asked
   for at window.__GEOM's position; get_window_geometry answers __GEOM */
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

async function setup(page, { tauri = false, before } = {}) {
  await page.addInitScript(NOTICES);
  if (tauri) await page.addInitScript(TAURI_STUB);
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
  await page.waitForFunction(() => !!window.__rrSkins);
  await page.evaluate(async () => {
    const reg = await import('/js/skins/registry.js');
    reg.registerSkin({
      id: 'ok', label: 'OK', load: () => import('/__fixtures/skins/generic.js?id=ok'), css: '/__fixtures/skins/skin.css',
    });
  });
}

const req = (page, id) => page.evaluate(id => window.__rrSkins.request(id), id);

test.describe('phase 2 fixes', () => {
  test('fix 1: request(deck) then classic before deck loads → no boot marker, no RESET on reload', async ({ page }) => {
    await setup(page, {
      before: p => p.route(/\/js\/skins\/deck\/skin\.js/, async route => {
        await new Promise(r => setTimeout(r, 800));
        return route.continue();
      }),
    });
    const r = await page.evaluate(async () => {
      const s = window.__rrSkins;
      const p = s.request('deck');
      await new Promise(res => setTimeout(res, 100));
      const during = localStorage.getItem('rr.skinBoot');
      const end = await s.request('classic');
      await p;
      return { during, end, active: s.active(), marker: localStorage.getItem('rr.skinBoot') };
    });
    expect(r).toEqual({ during: '"deck"', end: 'classic', active: 'classic', marker: null });
    await page.reload();
    await page.waitForFunction(() => !!window.__rrSkins);
    const after = await page.evaluate(() => ({ notices: window.__notices.slice(), active: window.__rrSkins.active() }));
    expect(after.active).toBe('classic');
    expect(after.notices.filter(n => /RESET TO CLASSIC/.test(n))).toEqual([]);
  });

  test('fix 1: a discarded preparation (A loses to B) leaves no marker for A', async ({ page }) => {
    await setup(page, {
      before: p => p.route(/\/js\/skins\/deck\/skin\.js/, async route => {
        await new Promise(r => setTimeout(r, 600));
        return route.continue();
      }),
    });
    const r = await page.evaluate(async () => {
      const s = window.__rrSkins;
      s.request('deck');
      await new Promise(res => setTimeout(res, 100));
      const end = await s.request('ok');
      return { end, marker: localStorage.getItem('rr.skinBoot') };
    });
    expect(r).toEqual({ end: 'ok', marker: null });
  });

  test('fix 2: CLASSIC 500×700 at (120,80) → device skin → CLASSIC gets that geometry back', async ({ page }) => {
    await setup(page, { tauri: true });
    await page.evaluate(() => { window.__GEOM = { w: 500, h: 700, x: 120, y: 80, mini: false, maximized: false }; });
    expect(await req(page, 'ok')).toBe('ok');
    // the device skin moved/resized the window
    await page.evaluate(() => { window.__GEOM = { w: 480, h: 300, x: 300, y: 200, mini: false, maximized: false }; });
    expect(await req(page, 'classic')).toBe('classic');
    const r = await page.evaluate(() => ({
      saved: JSON.parse(localStorage.getItem('rr.geom')),
      profiles: window.__invokes.filter(i => i.cmd === 'set_window_profile').map(i => i.args.profile),
    }));
    expect(r.saved.classic).toEqual({ x: 120, y: 80, w: 500, h: 700 });
    expect(r.profiles.length).toBe(2);
    // first visit of the device skin: nothing remembered for it yet
    expect(r.profiles[0].geom).toBeUndefined();
    // the way back: CLASSIC's numbers + CLASSIC's remembered geometry
    expect(r.profiles[1]).toEqual({
      full: { w: 430, h: 660, resize: 'both', min_w: 360, min_h: 520 },
      mini: { w: 400, h: 250 },
      geom: { x: 120, y: 80, w: 500, h: 700 },
    });
  });

  test('fix 3: MINI with the drawer open closes it via setDrawer(false) first; restore keeps it closed', async ({ page }) => {
    await setup(page);
    await req(page, 'ok');
    const r = await page.evaluate(async () => {
      const host = await import('/js/skinhost.js');
      const snap = await import('/js/engine/snapshot.js');
      const log = [];
      let on = false;
      host.TEST.win.toggleMini = async () => { on = !on; log.push('mini:' + on); snap.publish({ mini: on }); return on; };
      host.TEST.win.growHeight = async d => { log.push('grow:' + d); return null; };
      await host.setDrawer(true);
      await host.toggleMini();
      await new Promise(res => setTimeout(res, 30));
      await host.toggleMini();
      await new Promise(res => setTimeout(res, 30));
      return { log, fx: { setDrawer: window.__fx.ok.setDrawer, setMini: window.__fx.ok.setMini } };
    });
    expect(r.log).toEqual(['grow:200', 'grow:-200', 'mini:true', 'mini:false']);
    expect(r.fx.setDrawer).toEqual([true, false]);
    expect(r.fx.setMini).toEqual([false, true, false]);
    // drawer state closed: opening again goes through (grows by +h again)
    const again = await page.evaluate(async () => {
      const host = await import('/js/skinhost.js');
      const log = [];
      host.TEST.win.growHeight = async d => { log.push(d); return null; };
      await host.setDrawer(true);
      return { log, setDrawer: window.__fx.ok.setDrawer };
    });
    expect(again).toEqual({ log: [200], setDrawer: [true, false, true] });
  });

  test('fix 3: mini entered outside the host (tray) with the drawer open → drawer closed, height shrunk on restore', async ({ page }) => {
    await setup(page);
    await req(page, 'ok');
    const r = await page.evaluate(async () => {
      const host = await import('/js/skinhost.js');
      const snap = await import('/js/engine/snapshot.js');
      const log = [];
      host.TEST.win.growHeight = async d => { log.push('grow:' + d); return null; };
      await host.setDrawer(true);
      snap.publish({ mini: true });            // Rust already shrank the window
      await new Promise(res => setTimeout(res, 30));
      const inMini = { log: log.slice(), setDrawer: window.__fx.ok.setDrawer.slice() };
      snap.publish({ mini: false });           // restored at the drawer-open height
      await new Promise(res => setTimeout(res, 30));
      return { inMini, log, setDrawer: window.__fx.ok.setDrawer };
    });
    expect(r.inMini).toEqual({ log: ['grow:200'], setDrawer: [true, false] });
    expect(r.log).toEqual(['grow:200', 'grow:-200']);
    expect(r.setDrawer).toEqual([true, false]);
  });

  test('fix 4: Ctrl+Shift+F2 forces CLASSIC while DECK\'s search input has focus', async ({ page }) => {
    await setup(page);
    expect(await req(page, 'deck')).toBe('deck');
    await page.evaluate(async () => (await import('/js/skinhost.js')).setDrawer(true));
    const search = page.locator('#skinRoot [data-rr="search"]');
    await search.focus();
    expect(await page.evaluate(() => document.activeElement && document.activeElement.tagName)).toBe('INPUT');
    await page.keyboard.press('Control+Shift+F2');
    await page.waitForFunction(() => window.__rrSkins.active() === 'classic', null, { timeout: 3000 });
    expect(await page.evaluate(() => document.body.dataset.skin ?? null)).toBeNull();
  });

  test('fix 4: other keys in a focused text control are still ignored', async ({ page }) => {
    await setup(page);
    await req(page, 'deck');
    await page.evaluate(async () => (await import('/js/skinhost.js')).setDrawer(true));
    await page.locator('#skinRoot [data-rr="search"]').focus();
    const vol0 = await page.evaluate(async () => (await import('/js/state.js')).store.volume);
    await page.keyboard.press('KeyM');
    await page.keyboard.press('F2');
    const r = await page.evaluate(async () => ({
      muted: (await import('/js/engine/snapshot.js')).getState().muted,
      vol: (await import('/js/state.js')).store.volume,
      finish: localStorage.getItem('rr.finish'),
      active: window.__rrSkins.active(),
    }));
    expect(r).toEqual({ muted: false, vol: vol0, finish: null, active: 'deck' });
  });

  test('fix 6: no synthetic Escape at commit when ui/panels.closePanels exists', async ({ page }) => {
    await setup(page);
    await req(page, 'ok');
    await page.evaluate(() => {
      window.__esc = 0;
      document.addEventListener('keydown', e => { if (e.key === 'Escape') window.__esc++; }, true);
    });
    await req(page, 'classic');
    expect(await page.evaluate(() => window.__esc)).toBe(0);
  });

  test('fix 6: the synthetic Escape is still sent when ui/panels.js is unavailable', async ({ page }) => {
    await setup(page, { before: p => p.route(/\/js\/ui\/panels\.js/, route => route.fulfill({ status: 404, body: '' })) });
    const preloaded = await page.evaluate(() => performance.getEntriesByType('resource').some(e => /\/js\/ui\/panels\.js/.test(e.name)));
    test.skip(preloaded, 'ui/panels.js is part of CLASSIC boot; unavailability cannot be simulated');
    await req(page, 'ok');
    await page.evaluate(() => {
      window.__esc = 0;
      document.addEventListener('keydown', e => { if (e.key === 'Escape') window.__esc++; }, true);
    });
    await req(page, 'classic');
    expect(await page.evaluate(() => window.__esc)).toBe(1);
  });
});
