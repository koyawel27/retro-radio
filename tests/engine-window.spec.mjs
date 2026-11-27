/* Window + keys engine (skin-evolution T1.8): app/js/engine/window.js owns
   the Tauri IPC (500 ms poll of play/pause + mini, toggle_mini_mode return
   value, window commands, PIN) and publishes `mini` / `pinned`;
   app/js/engine/keys.js is the one keyboard map, asking a registered
   context provider for {listFocused, mini}. CLASSIC paints both
   (skins/classic/chrome.js). Boot/mocking copied from engine-sleep.spec.mjs
   (spec files have no exports); the IPC stub follows tauri-sim.spec.mjs. */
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

/* Rust side simulated: __MINI is the authoritative flag (get_mini_mode),
   toggle_mini_mode flips it and RETURNS it, __PP is the tray play/pause
   counter. The mini-mode event is captured but never emitted (lossy). */
const TAURI_STUB = `
  window.__invokes = [];
  window.__MINI = false;
  window.__PP = 0;
  window.__TAURI__ = {
    core: {
      invoke: (cmd, args) => {
        window.__invokes.push({ cmd, args });
        if (cmd === 'get_proxy_port') return Promise.resolve(1);
        if (cmd === 'get_last_title') return Promise.resolve(null);
        if (cmd === 'get_mini_mode') return Promise.resolve(window.__MINI);
        if (cmd === 'get_playpause_count') return Promise.resolve(window.__PP);
        if (cmd === 'toggle_mini_mode') { window.__MINI = !window.__MINI; return Promise.resolve(window.__MINI); }
        if (cmd === 'set_tray_tooltip') return Promise.resolve(null);
        if (cmd === 'set_tray_eq') return Promise.resolve(null);
        if (cmd.startsWith('win_')) return Promise.resolve(null);
        return Promise.reject(new Error('unknown cmd ' + cmd));
      },
    },
    event: {
      listen: (name, fn) => {
        (window.__listeners = window.__listeners || {})[name] = fn;
        return Promise.resolve(() => {});
      },
    },
  };
`;

async function boot(page, { tauri = false } = {}) {
  await mockAPI(page);
  await page.addInitScript(AUDIO_STUB);
  if (tauri) await page.addInitScript(TAURI_STUB);
  await page.goto(PAGE);
  await expect(page.locator('#list .row').first()).toContainText('TEST STATION 00');
}

const snap = page => page.evaluate(async () => (await import('/js/engine/snapshot.js')).getState());
const invoked = (page, cmd) => page.evaluate(c => window.__invokes.filter(i => i.cmd === c), cmd);

test('plain browser: window engine is a safe no-op, PIN still toggles and publishes', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    const w = await import('/js/engine/window.js');
    return {
      tauri: w.isTauri(),
      mini: await w.toggleMini(),
      min: w.minimize(), max: w.toggleMaximize(), close: w.close(),
    };
  });
  expect(r).toEqual({ tauri: false, mini: false, min: null, max: null, close: null });
  await expect(page.locator('body')).not.toHaveClass(/\bmini\b/);
  await expect(page.locator('body')).not.toHaveClass(/\btauri\b/);
  await expect(page.locator('#btnMini')).toHaveText('MINI');

  // MINI does nothing without Tauri (as before the split)
  await page.locator('#btnMini').click();
  await expect(page.locator('body')).not.toHaveClass(/\bmini\b/);

  // PIN button: lamp + annunciator + snapshot
  await page.locator('#btnPin').click();
  await expect(page.locator('#btnPin')).toHaveClass(/pressed/);
  await expect(page.locator('body')).toHaveClass(/pin-on/);
  expect((await snap(page)).pinned).toBe(true);

  // engine command: same paint + publish
  await page.evaluate(async () => (await import('/js/engine/window.js')).setPinned(false));
  await expect(page.locator('#btnPin')).not.toHaveClass(/pressed/);
  await expect(page.locator('body')).not.toHaveClass(/pin-on/);
  expect((await snap(page)).pinned).toBe(false);
  await page.evaluate(async () => (await import('/js/engine/window.js')).togglePinned());
  expect((await snap(page)).pinned).toBe(true);
  expect(await page.evaluate(async () => (await import('/js/engine/window.js')).isPinned())).toBe(true);
});

test('tauri: toggleMini applies the RETURN value (no event needed), poll reconciles mini', async ({ page }) => {
  await boot(page, { tauri: true });
  await expect(page.locator('body')).toHaveClass(/\btauri\b/);
  expect(await page.evaluate(() => typeof window.__listeners['mini-mode'])).toBe('function');

  // MINI click → toggle_mini_mode → true; no mini-mode event is ever emitted
  await page.locator('#btnMini').click();
  await expect(page.locator('body')).toHaveClass(/\bmini\b/);
  await expect(page.locator('#btnMini')).toHaveText('RESTORE');
  await expect(page.locator('#btnMini')).toHaveAttribute('title', 'restore window size');
  await expect(page.locator('#btnWinMax')).toBeDisabled();
  expect((await snap(page)).mini).toBe(true);

  // engine command resolves to the applied state
  const back = await page.evaluate(async () => (await import('/js/engine/window.js')).toggleMini());
  expect(back).toBe(false);
  await expect(page.locator('body')).not.toHaveClass(/\bmini\b/);
  await expect(page.locator('#btnMini')).toHaveText('MINI');
  await expect(page.locator('#btnWinMax')).toBeEnabled();

  // Rust flips mini on its own (tray RESTORE etc.): the 500 ms poll catches it
  await page.evaluate(() => { window.__MINI = true; });
  await expect(page.locator('body')).toHaveClass(/\bmini\b/, { timeout: 3000 });
  expect((await snap(page)).mini).toBe(true);
  await page.evaluate(() => { window.__MINI = false; });
  await expect(page.locator('body')).not.toHaveClass(/\bmini\b/, { timeout: 3000 });

  // best-effort event path still applies
  await page.evaluate(() => window.__listeners['mini-mode']({ payload: true }));
  await expect(page.locator('body')).toHaveClass(/\bmini\b/);
  expect(await page.evaluate(async () => (await import('/js/engine/window.js')).isMini())).toBe(true);
});

test('tauri: polled play/pause counter toggles playback; window commands invoke Rust', async ({ page }) => {
  await boot(page, { tauri: true });
  // a tray click bumps the counter: nothing loaded → first station on the dial
  await page.evaluate(() => { window.__PP = 1; });
  await expect(page.locator('#lcdStatus')).toHaveText('ON AIR', { timeout: 3000 });
  expect((await snap(page)).playing).toBe(true);
  await page.evaluate(() => { window.__PP = 2; });
  await expect.poll(async () => (await snap(page)).playing, { timeout: 3000 }).toBe(false);

  await page.locator('#btnWinMin').click();
  await page.locator('#btnWinMax').click();
  await page.locator('#masthead').dblclick({ position: { x: 5, y: 5 } });
  await page.locator('#btnPin').click();
  expect((await invoked(page, 'win_minimize')).length).toBe(1);
  expect((await invoked(page, 'win_toggle_maximize')).length).toBeGreaterThanOrEqual(2);
  expect((await invoked(page, 'win_set_always_on_top')).pop().args).toEqual({ on: true });

  // masthead dblclick does not maximize in mini
  const before = (await invoked(page, 'win_toggle_maximize')).length;
  await page.locator('#btnMini').click();
  await expect(page.locator('body')).toHaveClass(/\bmini\b/);
  await page.evaluate(() => document.getElementById('masthead').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  expect((await invoked(page, 'win_toggle_maximize')).length).toBe(before);
});

test('keys: one map — 1–8 tune, Shift+n store, arrows follow the context provider', async ({ page }) => {
  await boot(page);
  const r = await page.evaluate(async () => {
    const keys = await import('/js/engine/keys.js');
    const state = await import('/js/state.js');
    const presets = await import('/js/engine/presets.js');
    (await import('/js/engine/player.js')).setVolume(50);
    const calls = [];
    const played = [];
    document.addEventListener('rr:play', e => played.push(e.detail.name));
    let ctx = { listFocused: false, mini: false };
    keys.setKeyContext(() => ctx);
    keys.setKeyActions({
      cursorMove: d => calls.push('move' + d),
      cursorPlay: () => calls.push('play'),
      cycleSkinFinish: () => calls.push('f2'),
      konami: () => calls.push('konami'),
    });
    const ev = (code, key, extra = {}) => {
      let prevented = false;
      keys.handleKey({ code, key, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false,
        target: { tagName: 'BODY' }, preventDefault() { prevented = true; }, ...extra });
      return prevented;
    };
    const out = {};

    // Shift+1 with nothing playing: refused; then with a current station
    ev('Digit1', '1', { shiftKey: true });
    out.emptyStore = state.store.presets[0];
    state.store.current = { stationuuid: 'k1', name: 'KEY ONE', url_resolved: 'https://s.example/k1' };
    ev('Digit1', '1', { shiftKey: true });
    state.store.current = { stationuuid: 'k2', name: 'KEY TWO', url_resolved: 'https://s.example/k2' };
    ev('Digit3', '3', { shiftKey: true });
    out.stored = [state.store.presets[0]?.name, state.store.presets[2]?.name];

    // 1–8 tune (empty slot 2: nothing); with Ctrl held: ignored
    ev('Digit2', '2');
    ev('Digit3', '3');
    ev('Digit1', '1');
    ev('Digit1', '1', { ctrlKey: true });
    out.played = played.slice();

    // arrows: volume when the list is not focused, cursor when it is
    const v0 = state.store.volume;
    out.upPrevented = ev('ArrowUp', 'ArrowUp');
    out.volUp = state.store.volume - v0;
    ev('ArrowDown', 'ArrowDown');
    out.volBack = state.store.volume === v0;
    ctx = { listFocused: true, mini: false };
    ev('ArrowUp', 'ArrowUp'); ev('ArrowDown', 'ArrowDown'); ev('Enter', 'Enter');
    out.volSame = state.store.volume === v0;

    // ←/→ step presets in mini only
    played.length = 0;
    out.leftNoMini = ev('ArrowLeft', 'ArrowLeft');
    ctx = { listFocused: false, mini: true };
    state.store.current = state.store.presets[0];
    ev('ArrowRight', 'ArrowRight');
    out.stepped = played.slice();

    // F2, focused text control skipped, focused BUTTON keeps Space/Enter
    ev('F2', 'F2');
    const n = calls.length;
    ev('F2', 'F2', { target: { tagName: 'INPUT' } });
    ev('Enter', 'Enter', { target: { tagName: 'BUTTON' } });
    out.skipped = calls.length === n;

    // Konami → the skin's action
    for (const c of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA']) ev(c, c);
    out.calls = calls;

    presets.clearPreset(0); presets.clearPreset(2);
    return out;
  });
  expect(r.emptyStore).toBeNull();
  expect(r.stored).toEqual(['KEY ONE', 'KEY TWO']);
  expect(r.played).toEqual(['KEY TWO', 'KEY ONE']);
  expect(r.upPrevented).toBe(true);
  expect(r.volUp).toBe(5);
  expect(r.volBack).toBe(true);
  expect(r.volSame).toBe(true);
  expect(r.leftNoMini).toBe(false);
  expect(r.stepped).toEqual(['KEY TWO']);
  expect(r.skipped).toBe(true);
  expect(r.calls).toEqual(['move-1', 'move1', 'play', 'f2', 'konami']);
});

test('keys: CLASSIC context — real ArrowDown moves the Browse cursor, volume elsewhere', async ({ page }) => {
  await boot(page);
  await page.evaluate(async () => (await import('/js/engine/player.js')).setVolume(50));
  const v0 = 50;
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('ArrowDown');
  await expect(page.locator('#list .row.selected')).toHaveCount(1);
  expect(await page.evaluate(async () => (await import('/js/state.js')).store.volume)).toBe(v0);

  await page.locator('.tab[data-tab="faves"]').click();
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('ArrowDown');
  expect(await page.evaluate(async () => (await import('/js/state.js')).store.volume)).toBe(v0 - 5);
});
