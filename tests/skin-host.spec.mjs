/* Skin host (skin-evolution T2.2): app/js/skinhost.js — the switch
   transaction, latest-wins queue and every failure row of ARCHITECTURE §6.3,
   driven with fake skins from tests/fixtures/skins/ (§6.4).
   The static server only serves app/, so the fixtures are served through
   page.route at /__fixtures/skins/* and registered with the test-only
   registerSkin() from app/js/skins/registry.js. ui.css (T2.3, written in
   parallel) is passed through when it exists; otherwise the contract's
   CLASSIC hide rule (SKIN-CONTRACT §2) is served in its place so the
   visibility assertions are deterministic.
   Timeouts: skinhost.js exports TIMEOUTS; tests lower them through
   page.evaluate BEFORE requesting (slowImport: import 300 ms). */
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
  // every host notice, in order (the rr:status path)
  window.__notices = [];
  document.addEventListener('rr:status', e => { if (e.detail && e.detail.text) window.__notices.push(e.detail.text); });
`;

/* id → [file, extra entry fields] */
const FIXTURES = {
  ok: ['generic.js?id=ok'],
  a: ['generic.js?id=a'],
  b: ['generic.js?id=b'],
  c: ['generic.js?id=c'],
  m: ['generic.js?id=m'],
  slowimport: ['generic.js?id=slowimport'],
  missingcss: ['generic.js?id=missingcss', { css: '/__fixtures/skins/missing.css' }],
  throwonimport: ['throwOnImport.js'],
  badcontract: ['badContract.js'],
  toolarge: ['tooLarge.js'],
  throwonmount: ['throwOnMount.js'],
  throwonunmount: ['throwOnUnmount.js'],
  throwonframe: ['throwOnFrame.js'],
};

async function setup(page, { seed } = {}) {
  await page.addInitScript(AUDIO_STUB);
  if (seed) await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, seed);
  await page.route(API, route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes('/stations/search')) return route.fulfill({ json: STATIONS });
    if (path.includes('/countries')) return route.fulfill({ json: [{ iso_3166_1: 'TS', name: 'Testland', stationcount: 42 }] });
    if (path.includes('/tags')) return route.fulfill({ json: [{ name: 'pop', stationcount: 500 }] });
    return route.fulfill({ json: [] });
  });
  await page.route(`${PAGE}/__fixtures/skins/**`, async route => {
    const url = new URL(route.request().url());
    const name = url.pathname.split('/').pop();
    if (name === 'missing.css') return route.fulfill({ status: 404, body: 'not found' });
    if (url.searchParams.get('id') === 'slowimport') await new Promise(r => setTimeout(r, 1500));
    if (url.searchParams.get('id') === 'm') await new Promise(r => setTimeout(r, 400));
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
  await page.goto(PAGE);
  await page.waitForFunction(() => !!window.__rrSkins);
  await page.evaluate(async fx => {
    const reg = await import('/js/skins/registry.js');
    for (const [id, [file, extra]] of Object.entries(fx)) {
      reg.registerSkin({
        id,
        label: id.toUpperCase(),
        load: () => import('/__fixtures/skins/' + file),
        css: '/__fixtures/skins/skin.css',
        ...(extra || {}),
      });
    }
  }, FIXTURES);
}

const req = (page, id) => page.evaluate(id => window.__rrSkins.request(id), id);

/* one read of everything the §6.4 checks look at */
function look(page) {
  return page.evaluate(async () => {
    const snap = await import('/js/engine/snapshot.js');
    const root = document.getElementById('skinRoot');
    const vis = e => !!e && getComputedStyle(e).display !== 'none' && e.getClientRects().length > 0;
    let rrSkin = localStorage.getItem('rr.skin');
    try { rrSkin = JSON.parse(rrSkin); } catch { /* raw */ }
    return {
      active: window.__rrSkins.active(),
      dataSkin: document.body.dataset.skin ?? null,
      rootHidden: root.hidden,
      rootKids: root.children.length,
      skinRoots: document.querySelectorAll('#skinRoot > .skin-root').length,
      skinCss: [...document.querySelectorAll('link[data-skin-css]')].map(l => l.getAttribute('data-skin-css')),
      rrSkin,
      marker: localStorage.getItem('rr.skinBoot'),
      notice: snap.getState().notice ? snap.getState().notice.text : null,
      lcdStatus: document.getElementById('lcdStatus').textContent,
      notices: window.__notices.slice(),
      classicVisible: vis(document.querySelector('.masthead')) && vis(document.getElementById('lcd')),
      audios: document.querySelectorAll('audio').length,
      fx: JSON.parse(JSON.stringify(window.__fx || {}, (k, v) => (k === 'ctx' ? undefined : v))),
    };
  });
}

function expectClassic(s) {
  expect(s.active).toBe('classic');
  expect(s.dataSkin).toBeNull();
  expect(s.rootHidden).toBe(true);
  expect(s.rootKids).toBe(0);
  expect(s.skinCss).toEqual([]);
  expect(s.classicVisible).toBe(true);
}

function expectDevice(s, id) {
  expect(s.active).toBe(id);
  expect(s.dataSkin).toBe(id);
  expect(s.rootHidden).toBe(false);
  expect(s.rootKids).toBe(1);
  expect(s.skinRoots).toBe(1);
  expect(s.skinCss).toEqual([id]);
  expect(s.rrSkin).toBe(id);
  expect(s.classicVisible).toBe(false);
  expect(s.marker).toBeNull();
}

test.describe('skin host', () => {
  // a routed ui.css fetch can still be in flight when a short test ends;
  // drop routes quietly at teardown (Playwright's recommended cleanup)
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

  test('CLASSIC boots with zero difference when rr.skin is absent', async ({ page }) => {
    await setup(page);
    const s = await page.evaluate(() => ({
      dataSkin: document.body.dataset.skin ?? null,
      rootHidden: document.getElementById('skinRoot').hidden,
      skinCss: document.querySelectorAll('link[data-skin-css]').length,
      uiCss: document.querySelectorAll('link[data-ui-css], #ui-css').length,
      still: document.body.classList.contains('rr-still'),
      rrSkin: localStorage.getItem('rr.skin'),
      list: window.__rrSkins.list().map(x => x.id),
    }));
    expect(s).toMatchObject({ dataSkin: null, rootHidden: true, skinCss: 0, uiCss: 0, still: false, rrSkin: null });
    expect(s.list[0]).toBe('classic');
    expect(await page.locator('.masthead').isVisible()).toBe(true);
  });

  test('ok: switch to a device skin and back to CLASSIC', async ({ page }) => {
    await setup(page);
    expect(await req(page, 'ok')).toBe('ok');
    let s = await look(page);
    expectDevice(s, 'ok');
    expect(s.fx.ok.mount).toBe(1);
    expect(s.fx.ok.setFinish).toEqual(['one']);
    expect(s.fx.ok.setMini).toEqual([false]);
    expect(await page.locator('#skinRoot .fx-body').isVisible()).toBe(true);
    expect(await req(page, 'classic')).toBe('classic');
    s = await look(page);
    expectClassic(s);
    expect(s.rrSkin).toBe('classic');
    expect(s.fx.ok.unmount).toBe(1);
  });

  test('switching to a device skin and back keeps the same <audio>, paused unchanged', async ({ page }) => {
    await setup(page);
    await page.evaluate(() => { window.__a = document.querySelector('audio'); window.__p = window.__a.paused; });
    await req(page, 'ok');
    await req(page, 'classic');
    const r = await page.evaluate(() => ({
      same: document.querySelector('audio') === window.__a,
      count: document.querySelectorAll('audio').length,
      paused: window.__a.paused === window.__p,
    }));
    expect(r).toEqual({ same: true, count: 1, paused: true });
  });

  test('throwOnImport: old skin stays, FAILED TO LOAD notice on the LCD + snapshot', async ({ page }) => {
    await setup(page);
    await req(page, 'throwonimport');
    const s = await look(page);
    expectClassic(s);
    expect(s.rrSkin).toBeNull();
    expect(s.notice).toBe('SKIN THROWONIMPORT FAILED TO LOAD');
    expect(s.lcdStatus).toBe('SKIN THROWONIMPORT FAILED TO LOAD');
    expect(s.marker).toBeNull();
  });

  test('slowImport: import beyond the (lowered) timeout fails, old device skin stays', async ({ page }) => {
    await setup(page);
    await req(page, 'ok');
    await page.evaluate(async () => { (await import('/js/skinhost.js')).TIMEOUTS.import = 300; });
    await req(page, 'slowimport');
    const s = await look(page);
    expectDevice(s, 'ok');
    expect(s.notices).toContain('SKIN SLOWIMPORT FAILED TO LOAD');
    expect(s.fx.slowimport).toBeUndefined();   // never evaluated before the timeout
  });

  test('missingCss: stylesheet error fails the switch, no skin stylesheet left', async ({ page }) => {
    await setup(page);
    await req(page, 'missingcss');
    const s = await look(page);
    expectClassic(s);
    expect(s.rrSkin).toBeNull();
    expect(s.notices).toContain('SKIN MISSINGCSS FAILED TO LOAD');
    expect(s.fx.missingcss.mount).toBe(0);
  });

  test('badContract: refused with a console error naming the field', async ({ page }) => {
    await setup(page);
    const errors = [];
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await req(page, 'badcontract');
    const s = await look(page);
    expectClassic(s);
    expect(s.notices).toContain('SKIN BADCONTRACT FAILED TO LOAD');
    expect(errors.some(e => e.includes('contract'))).toBe(true);
    expect(s.fx.badcontract.mount).toBe(0);
  });

  test('tooLarge: does not fit the screen → NEEDS w×h, nothing loaded', async ({ page }) => {
    await setup(page);
    await req(page, 'toolarge');
    const s = await look(page);
    expectClassic(s);
    expect(s.rrSkin).toBeNull();
    expect(s.notices).toContain('TOOLARGE NEEDS 3900×3900');
    expect(s.fx.toolarge.mount).toBe(0);
  });

  test("fit check: resize 'height' needs only minFull and starts at min(full.h, work area); 'none' / 'both' need full", async ({ page }) => {
    // controllable work area (the fit check reads screen.availWidth/availHeight at prepare)
    await page.addInitScript(() => {
      window.__availW = 1093; window.__availH = 574;
      Object.defineProperty(Screen.prototype, 'availWidth', { get: () => window.__availW, configurable: true });
      Object.defineProperty(Screen.prototype, 'availHeight', { get: () => window.__availH, configurable: true });
    });
    await setup(page);
    // fixture skins built from generic.js with RACK-like numbers (full 440×596, minFull 440×420)
    await page.evaluate(async () => {
      const reg = await import('/js/skins/registry.js');
      for (const resize of ['height', 'none', 'both']) {
        const id = 'fit' + resize;
        reg.registerSkin({
          id,
          label: id.toUpperCase(),
          css: '/__fixtures/skins/skin.css',
          load: async () => {
            const m = await import('/__fixtures/skins/generic.js?id=' + id);
            m.default.geometry = { ...m.default.geometry, full: { w: 440, h: 596, resize }, minFull: { w: 440, h: 420 } };
            return m;
          },
        });
      }
      const { TEST } = await import('/js/skinhost.js');
      window.__profiles = [];
      TEST.win.hasProfiles = () => true;
      TEST.win.applyProfile = async p => { window.__profiles.push(p ? JSON.parse(JSON.stringify(p)) : null); return p ? { w: p.full.w, h: p.full.h } : null; };
    });
    const tryAt = async (id, w, h) => {
      await page.evaluate(([w, h]) => { window.__availW = w; window.__availH = h; window.__notices = []; window.__profiles = []; }, [w, h]);
      await req(page, 'classic');
      await page.evaluate(() => { window.__notices = []; window.__profiles = []; });
      await req(page, id);
      return page.evaluate(id => ({
        active: window.__rrSkins.active(),
        notices: window.__notices.slice(),
        prof: window.__profiles.find(p => p && p.id === id) || null,
      }), id);
    };
    // 'height' fits a 1093×574 work area (minFull 440×420 fits) and starts 574 tall
    let r = await tryAt('fitheight', 1093, 574);
    expect(r.active).toBe('fitheight');
    expect(r.notices.some(n => n.includes('NEEDS'))).toBe(false);
    expect(r.prof.full).toMatchObject({ w: 440, h: 574, resize: 'height' });
    // with room it starts at full.h
    r = await tryAt('fitheight', 1536, 824);
    expect(r.active).toBe('fitheight');
    expect(r.prof.full.h).toBe(596);
    // shorter than minFull.h / narrower than minFull.w → refused with the size it needs
    r = await tryAt('fitheight', 1093, 419);
    expect(r.active).toBe('classic');
    expect(r.notices).toContain('FITHEIGHT NEEDS 440×420');
    r = await tryAt('fitheight', 439, 824);
    expect(r.active).toBe('classic');
    expect(r.notices).toContain('FITHEIGHT NEEDS 440×420');
    // 'none' and 'both' still compare the full size
    for (const id of ['fitnone', 'fitboth']) {
      r = await tryAt(id, 1093, 574);
      expect(r.active, `${id} refused at 1093×574`).toBe('classic');
      expect(r.notices).toContain(`${id.toUpperCase()} NEEDS 440×596`);
      r = await tryAt(id, 1093, 596);
      expect(r.active, `${id} fits at 1093×596`).toBe(id);
      expect(r.prof.full.h).toBe(596);
    }
  });

  test('throwOnMount from CLASSIC: detached container discarded, CLASSIC stays', async ({ page }) => {
    await setup(page);
    await req(page, 'throwonmount');
    const s = await look(page);
    expectClassic(s);
    expect(s.rrSkin).toBeNull();
    expect(s.fx.throwonmount.mount).toBe(1);
    expect(s.notices).toContain('SKIN THROWONMOUNT FAILED TO LOAD');
    expect(await page.locator('.fx-half-built').count()).toBe(0);
  });

  test('throwOnMount from a device skin: previous skin re-mounted', async ({ page }) => {
    await setup(page);
    await req(page, 'a');
    await req(page, 'throwonmount');
    const s = await look(page);
    expectDevice(s, 'a');
    expect(s.fx.a.mount).toBe(2);
    expect(s.fx.a.unmount).toBe(1);
  });

  test('throwOnMount and the previous skin fails to re-mount → CLASSIC', async ({ page }) => {
    await setup(page);
    await req(page, 'a');
    await page.evaluate(async () => {
      const m = await import('/__fixtures/skins/generic.js?id=a');
      m.default.mount = () => { throw new Error('fixture: re-mount fails'); };
    });
    await req(page, 'throwonmount');
    const s = await look(page);
    expectClassic(s);
    expect(s.rrSkin).toBe('classic');
  });

  test('throwOnUnmount: logged, root cleared anyway, next skin mounts', async ({ page }) => {
    await setup(page);
    await req(page, 'throwonunmount');
    await req(page, 'ok');
    const s = await look(page);
    expectDevice(s, 'ok');
    expect(s.fx.throwonunmount.unmount).toBe(1);
    expect(await page.locator('#skinRoot [data-fx="throwonunmount"]').count()).toBe(0);
  });

  test('window profile fails → previous profile + previous skin restored', async ({ page }) => {
    await setup(page);
    await req(page, 'a');
    await page.evaluate(async () => {
      const { TEST } = await import('/js/skinhost.js');
      window.__profiles = [];
      TEST.win.hasProfiles = () => true;
      TEST.win.applyProfile = async p => {
        window.__profiles.push(p && p.id);
        if (p && p.id === 'b') return false;
        return p ? { w: p.full.w, h: p.full.h } : null;
      };
    });
    await req(page, 'b');
    const s = await look(page);
    expectDevice(s, 'a');
    expect(s.fx.b.mount).toBe(0);
    expect(s.fx.a.mount).toBe(2);
    expect(await page.evaluate(() => window.__profiles)).toEqual(['b', 'a']);
  });

  test('throwOnFrame: 3 errors within 10 s → CLASSIC with CRASHED notice', async ({ page }) => {
    await setup(page);
    await page.evaluate(st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })), STATIONS[0]);
    await page.waitForFunction(async () => (await import('/js/engine/snapshot.js')).getState().transport === 'onair');
    await req(page, 'throwonframe');
    await page.waitForFunction(() => window.__rrSkins.active() === 'classic');
    // the queued switch to CLASSIC settles
    await page.waitForFunction(() => document.body.dataset.skin === undefined);
    const s = await look(page);
    expectClassic(s);
    expect(s.rrSkin).toBe('classic');
    expect(s.fx.throwonframe.frame).toBeGreaterThanOrEqual(3);
    expect(s.notices).toContain('SKIN THROWONFRAME CRASHED — CLASSIC');
    expect(await page.evaluate(() => document.querySelector('audio').paused)).toBe(false);
  });

  test('rapid switch A→B→A→C ends on C; B is never mounted', async ({ page }) => {
    await setup(page);
    const end = await page.evaluate(() => {
      const s = window.__rrSkins;
      s.request('a'); s.request('b'); s.request('a');
      return s.request('c');
    });
    expect(end).toBe('c');
    const s = await look(page);
    expectDevice(s, 'c');
    expect(s.fx.c.mount).toBe(1);
    expect(s.fx.b?.mount ?? 0).toBe(0);
    expect(s.fx.a?.mount ?? 0).toBe(0);
  });

  test('MINI and drawer toggles during a switch apply to the final skin', async ({ page }) => {
    await setup(page);
    const r = await page.evaluate(async () => {
      const host = await import('/js/skinhost.js');
      const snap = await import('/js/engine/snapshot.js');
      window.__miniCalls = 0;
      let on = false;
      host.TEST.win.toggleMini = async () => { window.__miniCalls++; on = !on; snap.publish({ mini: on }); return on; };
      const p = host.request('m');               // fixture route delays m by 400 ms
      await new Promise(res => setTimeout(res, 50));
      host.toggleMini();
      host.setDrawer(true);
      const during = window.__miniCalls;
      await p;
      await new Promise(res => setTimeout(res, 50));
      return { during, after: window.__miniCalls };
    });
    expect(r).toEqual({ during: 0, after: 1 });
    const s = await look(page);
    expectDevice(s, 'm');
    expect(s.fx.m.setMini).toEqual([false, true]);
    expect(s.fx.m.setDrawer).toEqual([true]);
  });

  test('F2 cycles device finishes (saved in rr.finish); CLASSIC keeps cycling themes', async ({ page }) => {
    await setup(page);
    const theme0 = await page.evaluate(() => document.body.dataset.theme);
    await page.keyboard.press('F2');
    const theme1 = await page.evaluate(() => document.body.dataset.theme);
    expect(theme1).not.toBe(theme0);
    await req(page, 'ok');
    await page.keyboard.press('F2');
    const r = await page.evaluate(() => ({
      theme: document.body.dataset.theme,
      finish: JSON.parse(localStorage.getItem('rr.finish')),
      bg: document.querySelector('#skinRoot > .skin-root').style.getPropertyValue('--fx-bg'),
    }));
    expect(r).toEqual({ theme: theme1, finish: { ok: 'two' }, bg: 'rgb(200, 100, 50)' });
  });

  test('Ctrl+Shift+F2 forces CLASSIC from a device skin', async ({ page }) => {
    await setup(page);
    await req(page, 'ok');
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Control+Shift+F2');
    await page.waitForFunction(() => window.__rrSkins.active() === 'classic');
    const s = await look(page);
    expectClassic(s);
    expect(s.rrSkin).toBe('classic');
  });

  test('boot marker left set → CLASSIC at next load with RESET notice', async ({ page }) => {
    await setup(page, { seed: { 'rr.skin': '"ok"', 'rr.skinBoot': '"ok"' } });
    const s = await look(page);
    expectClassic(s);
    expect(s.marker).toBeNull();
    expect(s.rrSkin).toBe('classic');
    expect(s.notices).toContain('SKIN OK RESET TO CLASSIC');
  });
});
