/* skinhost.js — the skin host (skin-evolution T2.2; ARCHITECTURE §4 + §6,
   SKIN-CONTRACT v1). One active presentation at a time: CLASSIC (the static
   markup in index.html, never created or destroyed) or one DEVICE skin from
   skins/registry.js mounted into #skinRoot.

   CLASSIC GUARANTEE: with rr.skin absent / 'classic' / unknown, initSkins()
   changes nothing visible — no body[data-skin], #skinRoot stays hidden, no
   stylesheet is added, no body class is touched. It only captures CLASSIC's
   key context/actions (to restore them later) and installs the
   Ctrl+Shift+F2 escape hatch.

   A switch is a transaction (§6.1):
     prepare  old skin stays mounted: import (TIMEOUTS.import), contract
              validation, fit check against the screen work area, skin CSS
              <link data-skin-css> load/error (TIMEOUTS.css)
     commit   close panels/drawer → old.unmount() (caught) → abort old
              ctx.signal → empty root → apply the window profile (its RETURN
              VALUE decides) → mount into a DETACHED container → attach →
              paint (setFinish, setMini from the snapshot) → key context
     confirm  rr.skin written; rr.skinBoot cleared after the first paint
   Overlapping requests (§6.2): one transaction at a time; requests while
   preparing replace `wanted` (latest wins via switchSeq, intermediate ids
   are never mounted); requests while committing run next. MINI / drawer /
   F2 during a transaction are queued and applied to the skin that ends up
   mounted. Engine commands are never queued.
   Failures (§6.3) keep or restore a working presentation and raise a notice
   through the existing 'rr:status' path (CLASSIC's LCD + snapshot.notice).
   No step touches the <audio> element, the AudioContext, the proxy or any
   engine timer. */

import { LS, load, save, store } from './state.js';
import { getState, subscribe } from './engine/snapshot.js';
import { playStation, togglePlay, stopRadio, setVolume, toggleMute } from './engine/player.js';
import { tunePreset, storePreset, clearPreset, stepPreset, toggleFavorite } from './engine/presets.js';
import * as esearch from './engine/search.js';
import * as esleep from './engine/sleep.js';
import * as ewin from './engine/window.js';
import * as analyser from './engine/analyser.js';
import { getKeyContext, getKeyActions, setKeyContext, setKeyActions, setForceClassic } from './engine/keys.js';
import { scan } from './scan.js';
import { createStationList, showStationMenu, closeStationMenu } from './ui/stationlist.js';
import { cycleTheme } from './themes.js';
import { SKINS } from './skins/registry.js';

/* Tunables. Tests lower them through page.evaluate BEFORE requesting
   (e.g. `(await import('/js/skinhost.js')).TIMEOUTS.import = 300`). */
export const TIMEOUTS = {
  import: 5000,       // skin module import
  css: 5000,          // skin stylesheet load/error
  notice: 4000,       // how long a host notice stays before 'restore'
  crashWindow: 10000, // runtime errors counted within this window …
  crashCount: 3,      // … this many → fall back to CLASSIC
};

const LIMITS = { w: [200, 4000], h: [28, 4000] };
const REQUIRED_FNS = ['mount', 'setMini', 'setDrawer', 'setFinish', 'keyContext'];

/* window profile API from engine/window.js (being added in parallel by
   T2.1: applyProfile / getGeometry / growHeight / CLASSIC_PROFILE). Read
   through the namespace so a missing export is just `undefined`. */
const win = {
  applyProfile: p => (typeof ewin.applyProfile === 'function' ? ewin.applyProfile(p) : Promise.resolve(null)),
  getGeometry: () => (typeof ewin.getGeometry === 'function' ? ewin.getGeometry() : Promise.resolve(null)),
  growHeight: d => (typeof ewin.growHeight === 'function' ? ewin.growHeight(d) : Promise.resolve(null)),
  classicProfile: () => ewin.CLASSIC_PROFILE ?? null,
  hasProfiles: () => typeof ewin.applyProfile === 'function',
  toggleMini: () => ewin.toggleMini(),
  isTauri: () => ewin.isTauri(),
};
/* TEST SUPPORT ONLY: tests replace members of `win` (e.g. toggleMini /
   applyProfile) to observe queueing and rollback without a Rust side. */
export const TEST = { win };

/* ---- host state ---- */

let inited = false;
let active = null;          // null = CLASSIC, else a mount record (see mountRecord)
let wanted = 'classic';
let switchSeq = 0;
let running = null;         // Promise of the running transaction loop
let phase = 'idle';         // idle | prepare | commit
let pending = { mini: 0, drawer: null, finish: 0 };
let classicKeys = { context: null, actions: {} };
let uiMods = null;          // lazily loaded shared widgets (ui/panels.js, ui/knob.js)
let uiCss = null;           // Promise of the shared ui.css link
let bootSwitch = false;     // the pending switch is initSkins' boot restore (N2)

const idle = () => phase === 'idle';
const currentId = () => (active ? active.id : 'classic');
const rootEl = () => document.getElementById('skinRoot');
const entryOf = id => SKINS.find(s => s.id === id) || null;
const labelOf = id => {
  const e = entryOf(id);
  return String((e && e.label) || id || '').toUpperCase();
};

/* rr.skin is written as JSON by save(); a raw string seeded by hand works too */
function readSkin() {
  let raw = null;
  try { raw = localStorage.getItem(LS.skin); } catch { return 'classic'; }
  if (raw == null || raw === '') return 'classic';
  try { const v = JSON.parse(raw); return typeof v === 'string' && v ? v : 'classic'; } catch { return raw; }
}
const writeSkin = id => { try { save(LS.skin, id); } catch { /* storage full/blocked */ } };
const setMarker = id => { try { save(LS.skinBoot, id); } catch { /* ignore */ } };
const clearMarker = () => { try { localStorage.removeItem(LS.skinBoot); } catch { /* ignore */ } };

/* ---- notices via the rr:status path ---- */

export function notice(text, kind = 'err') {
  const t = String(text);
  document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: t, kind } }));
  setTimeout(() => {
    const n = getState().notice;
    if (n && n.text === t) document.dispatchEvent(new CustomEvent('rr:status', { detail: { restore: true } }));
  }, TIMEOUTS.notice);
}

function fail(label, reason, text) {
  console.error(`[skinhost] skin ${label}: ${reason}`);
  notice(text || `SKIN ${label} FAILED TO LOAD`);
}

/* ---- helpers ---- */

function withTimeout(promise, ms, what) {
  let t;
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(t)),
    new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${what} timed out after ${ms} ms`)), ms); }),
  ]);
}

function linkCss(href, attr, value) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.setAttribute(attr, value);
  const done = new Promise((res, rej) => {
    link.addEventListener('load', () => res(link), { once: true });
    link.addEventListener('error', () => rej(new Error(`stylesheet ${href} failed`)), { once: true });
  });
  link.href = href;
  document.head.appendChild(link);
  return { link, done };
}

/* the shared widget sheet (ui.css, T2.3) holds the rule that hides CLASSIC;
   loaded on the first device-skin request only, so CLASSIC never sees it */
function ensureUiCss() {
  if (!uiCss) {
    // id="ui-css" is the id ui/panels.js checks before injecting the same sheet
    const existing = document.getElementById('ui-css');
    if (existing) {
      // ui/panels.js may have injected it a moment ago: wait until the sheet
      // has actually loaded, so the CLASSIC-hide rule never applies a frame late
      if (existing.sheet) return (uiCss = Promise.resolve());
      const done = new Promise((res, rej) => {
        existing.addEventListener('load', res, { once: true });
        existing.addEventListener('error', () => rej(new Error('ui.css failed')), { once: true });
      });
      return (uiCss = withTimeout(done, TIMEOUTS.css, 'ui.css').catch(e => console.warn('[skinhost]', e.message)));
    }
    const { link, done } = linkCss(new URL('../ui.css', import.meta.url).href, 'data-ui-css', '');
    link.id = 'ui-css';
    uiCss = withTimeout(done, TIMEOUTS.css, 'ui.css').catch(e => console.warn('[skinhost]', e.message));
  }
  return uiCss;
}

/* ui/panels.js, ui/knob.js, ui/color.js (T2.3); loaded on the first
   device-skin request only (panels.js pulls in CLASSIC's panel code), and a
   missing one only disables that ctx.ui helper */
function ensureUiMods() {
  if (!uiMods) {
    const get = p => withTimeout(import(p), TIMEOUTS.import, p).catch(e => {
      console.warn('[skinhost] shared widget unavailable:', p, e && e.message);
      return {};
    });
    uiMods = Promise.all([get('./ui/panels.js'), get('./ui/knob.js'), get('./ui/color.js')])
      .then(([panels, knob, color]) => ({ panels, knob, color }));
  }
  return uiMods;
}

function removeSkinCss(keepId) {
  document.querySelectorAll('link[data-skin-css]').forEach(l => {
    if (l.getAttribute('data-skin-css') !== keepId) l.remove();
  });
}

const fin = n => typeof n === 'number' && Number.isFinite(n);
/* a stored map (rr.geom / rr.finish) that is not a plain object — e.g. a
   corrupted JSON primitive — reads as {} (writing a key onto a primitive
   throws in strict mode) */
const loadMap = key => {
  const m = load(key, {});
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
};
const inLim = (n, [lo, hi]) => fin(n) && n >= lo && n <= hi;

/* → null when valid, else the reason naming the field */
function validate(skin, id) {
  if (!skin || typeof skin !== 'object') return 'module has no default export object';
  if (skin.contract !== 1) return `contract must be 1 (got ${String(skin.contract)})`;
  if (skin.id !== id) return `id must be "${id}" (got ${String(skin.id)})`;
  for (const f of REQUIRED_FNS) if (typeof skin[f] !== 'function') return `${f} must be a function`;
  for (const f of ['unmount', 'frame']) {
    if (skin[f] !== undefined && typeof skin[f] !== 'function') return `${f} must be a function when present`;
  }
  if (skin.finishes !== undefined && !Array.isArray(skin.finishes)) return 'finishes must be an array';
  const g = skin.geometry;
  if (!g || typeof g !== 'object') return 'geometry missing';
  for (const k of ['full', 'mini']) {
    if (!g[k] || typeof g[k] !== 'object') return `geometry.${k} missing`;
    if (!inLim(g[k].w, LIMITS.w)) return `geometry.${k}.w out of range ${LIMITS.w.join('..')}`;
    if (!inLim(g[k].h, LIMITS.h)) return `geometry.${k}.h out of range ${LIMITS.h.join('..')}`;
  }
  if (g.full.resize !== undefined && !['none', 'height', 'both'].includes(g.full.resize)) return 'geometry.full.resize invalid';
  if (g.minFull !== undefined) {
    if (!inLim(g.minFull.w, LIMITS.w)) return 'geometry.minFull.w out of range';
    if (!inLim(g.minFull.h, LIMITS.h)) return 'geometry.minFull.h out of range';
  }
  if (g.drawer !== undefined && !(fin(g.drawer.h) && g.drawer.h >= 0 && g.drawer.h <= LIMITS.h[1])) return 'geometry.drawer.h out of range';
  return null;
}

/* ---- prepare (old skin untouched) ---- */

async function prepare(id) {
  const entry = entryOf(id);
  let label = labelOf(id);
  if (!entry) return { ok: false, label, reason: 'not in the registry' };
  ensureUiCss();
  const uiReady = ensureUiMods();
  let mod;
  try {
    mod = await withTimeout(entry.load(), TIMEOUTS.import, 'import');
  } catch (e) {
    return { ok: false, label, reason: `import failed: ${e && e.message}` };
  }
  const skin = mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod;
  if (skin && typeof skin.label === 'string' && skin.label) label = skin.label.toUpperCase();
  const bad = validate(skin, id);
  if (bad) return { ok: false, label, reason: `contract invalid: ${bad}` };
  /* fit check: a height-resizable skin only needs its minimum (minFull) to
     fit; 'none' / 'both' need the full size (SKIN-CONTRACT §3) */
  const g = skin.geometry;
  // a height skin's width is pinned to full.w; only its height may shrink to minFull.h
  const need = (g.full.resize === 'height' && g.minFull) ? { w: g.full.w, h: g.minFull.h } : g.full;
  const { w, h } = need;
  const aw = (typeof screen !== 'undefined' && screen.availWidth) || Infinity;
  const ah = (typeof screen !== 'undefined' && screen.availHeight) || Infinity;
  if (w > aw || h > ah) {
    return { ok: false, label, reason: `needs ${w}×${h}, work area ${aw}×${ah}`, text: `${label} NEEDS ${w}×${h}` };
  }
  const href = entry.css || new URL(`./skins/${id}/skin.css`, import.meta.url).href;
  const { link, done } = linkCss(href, 'data-skin-css', id);
  try {
    await withTimeout(done, TIMEOUTS.css, 'stylesheet');
  } catch (e) {
    link.remove();
    return { ok: false, label, reason: `css failed: ${e && e.message}` };
  }
  const ui = await uiReady;
  return { ok: true, id, label, skin, link, ui, availH: ah };
}

function discard(prep) {
  if (prep && prep.link && prep.id !== currentId()) prep.link.remove();
}

/* ---- runtime error accounting (frame / rr:state handlers / key actions) ---- */

function runtimeError(rec, where, e) {
  console.error(`[skinhost] skin ${rec.label} ${where} threw:`, e);
  if (rec !== active || rec.crashed) return;
  const now = Date.now();
  rec.errors = rec.errors.filter(t => now - t < TIMEOUTS.crashWindow);
  rec.errors.push(now);
  if (rec.errors.length >= TIMEOUTS.crashCount) {
    rec.crashed = true;
    console.error(`[skinhost] skin ${rec.label} crashed — falling back to CLASSIC`);
    notice(`SKIN ${rec.label} CRASHED — CLASSIC`);
    request('classic');
  }
}

const guard = (rec, where, fn) => (...args) => {
  try { return fn(...args); } catch (e) { runtimeError(rec, where, e); return undefined; }
};

/* ---- ctx (SKIN-CONTRACT §4) ---- */

function makeCtx(rec) {
  const signal = rec.ctrl.signal;
  const ui = rec.prep.ui || { panels: {}, knob: {}, color: {} };
  const panelFn = name => (...a) => {
    const f = ui.panels[name];
    if (typeof f === 'function') return f(...a);
    console.warn(`[skinhost] ui.${name} unavailable (ui/panels.js)`);
    return undefined;
  };
  return Object.freeze({
    signal,
    engine: Object.freeze({
      getState,
      subscribe: (fn, sig) => subscribe(guard(rec, 'rr:state handler', fn), sig || signal),
      play: st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st })),
      toggle: togglePlay,
      stop: stopRadio,
      setVolume,
      toggleMute,
      tunePreset, storePreset, clearPreset, stepPreset, toggleFavorite,
      search: Object.freeze({
        setQuery: esearch.setQuery, setFilter: esearch.setFilter, more: esearch.more,
        doSearch: esearch.doSearch, loadFilters: esearch.loadFilters, getFilterLists: esearch.getFilterLists,
      }),
      sleep: Object.freeze({
        cycle: esleep.cycle, set: esleep.set, off: esleep.off, getSleep: esleep.getSleep, fmtSleep: esleep.fmtSleep,
      }),
      scan,
      window: Object.freeze({
        toggleMini, togglePinned: ewin.togglePinned, minimize: ewin.minimize,
        toggleMaximize: ewin.toggleMaximize, close: ewin.close, isTauri: ewin.isTauri,
      }),
      analyser: ANALYSER,
    }),
    ui: Object.freeze({
      stationList: (container, getItems, opts) => createStationList(container, getItems, opts),
      knob: (elm, opts) => {
        const k = ui.knob.knob || ui.knob.createKnob || ui.knob.default;
        if (typeof k === 'function') return k(elm, opts);
        console.warn('[skinhost] ui.knob unavailable (ui/knob.js)');
        return null;
      },
      openService: panelFn('openService'),
      openSleep: panelFn('openSleep'),
      openPicker: panelFn('openPicker'),
      stationMenu: (e, st) => showStationMenu(e, st),
      hashColor: uuid => {
        const f = (ui.color && ui.color.hashColor) || ui.panels.hashColor;
        return typeof f === 'function' ? f(uuid) : '#888888';
      },
    }),
    setDrawer,
    notice: (text, kind) => notice(text, kind || 'pause'),
    store,
  });
}

const ANALYSER = Object.freeze({
  read: analyser.read, level: analyser.level, bins: analyser.bins, isActive: analyser.isActive,
});

/* ---- window profile ---- */

function profileOf(prep) {
  const g = prep.skin.geometry;
  const geoms = loadMap(LS.geom);
  return {
    id: prep.id,
    /* a height-resizable skin starts at min(full.h, work-area height) — the
       fit check only guaranteed minFull.h */
    full: {
      ...g.full,
      resize: g.full.resize || 'none',
      h: g.full.resize === 'height' && fin(prep.availH) ? Math.max((g.minFull && g.minFull.h) || 0, Math.min(g.full.h, prep.availH)) : g.full.h,
    },
    mini: { ...g.mini },
    minFull: g.minFull ? { ...g.minFull } : { w: g.full.w, h: g.full.h },
    drawer: { h: (g.drawer && g.drawer.h) || 0 },
    geom: geoms[prep.id] || null,
  };
}

/* apply and judge by the RETURN VALUE: inside Tauri a null / rejected result
   is a failure; a fixed-size profile that comes back at another size too */
async function applyProfileChecked(profile) {
  if (!win.hasProfiles()) return true;
  let res;
  try { res = await win.applyProfile(profile); } catch (e) {
    console.error('[skinhost] window profile failed:', e);
    return false;
  }
  if (res == null) return !win.isTauri();
  if (res === false) return false;
  const full = profile && profile.full;
  if (full && full.resize === 'none' && fin(res.w) && fin(res.h)
      && !res.mini && !res.maximized && !getState().mini && (Math.abs(res.w - full.w) > 1 || Math.abs(res.h - full.h) > 1)) {
    console.error(`[skinhost] window profile returned ${res.w}×${res.h}, wanted ${full.w}×${full.h}`);
    return false;
  }
  return true;
}

const geomOk = g => !!g && fin(g.x) && fin(g.y) && fin(g.w) && fin(g.h) && g.w > 0 && g.h > 0;

/* remember the window's full-size geometry under rr.geom[key] (G4); skipped
   in mini / minimized (not a size the user chose for full). Maximized is
   remembered as { maximized: true } plus the last normal geometry already
   saved (if any), so the way back re-maximizes (N1). */
async function saveGeom(key) {
  try {
    const g = await win.getGeometry();
    if (!g || g.mini || g.minimized || getState().mini) return;
    const map = loadMap(LS.geom);
    if (g.maximized) {
      const prev = map[key];
      map[key] = geomOk(prev) ? { x: prev.x, y: prev.y, w: prev.w, h: prev.h, maximized: true } : { maximized: true };
    } else if (geomOk(g)) {
      map[key] = { x: g.x, y: g.y, w: g.w, h: g.h };
    } else return;
    save(LS.geom, map);
  } catch { /* geometry is a nicety */ }
}

/* CLASSIC's profile + the geometry CLASSIC had before the first device skin
   (rr.geom.classic, G4). Nothing saved → exactly CLASSIC_PROFILE. */
async function applyClassicProfile() {
  if (!win.hasProfiles()) return;
  const p = win.classicProfile();
  const g = loadMap(LS.geom).classic;
  let geom = geomOk(g) ? { x: g.x, y: g.y, w: g.w, h: g.h } : null;
  // maximized when it left: Rust re-maximizes after applying (430×660
  // centred underneath when no normal geometry is known)
  if (g && g.maximized === true) geom = { ...(geom || {}), maximized: true };
  const prof = p && geom ? { ...p, geom } : p;
  try { await win.applyProfile(prof); } catch (e) { console.error('[skinhost] CLASSIC profile failed:', e); }
}

/* ---- mount / unmount ---- */

function finishOf(prep) {
  const list = Array.isArray(prep.skin.finishes) ? prep.skin.finishes : [];
  const map = loadMap(LS.finish);
  const saved = list.find(f => f && f.id === map[prep.id]);
  return saved ? saved.id : (list[0] && list[0].id) || null;
}

function applyFinish(rec, id) {
  const list = Array.isArray(rec.skin.finishes) ? rec.skin.finishes : [];
  const f = list.find(x => x && x.id === id);
  if (rec.finishVars) for (const k of rec.finishVars) rec.container.style.removeProperty(k);
  rec.finishVars = [];
  if (f && f.vars && typeof f.vars === 'object') {
    for (const [k, v] of Object.entries(f.vars)) {
      if (k.startsWith('--')) { rec.container.style.setProperty(k, String(v)); rec.finishVars.push(k); }
    }
  }
  rec.finish = id;
  rec.skin.setFinish(id);
}

/* build in a DETACHED container, then attach. Throws if mount/paint throws
   (the caller restores); on throw nothing of the new skin is left behind. */
function mountRecord(prep) {
  const rec = {
    id: prep.id, label: prep.label, skin: prep.skin, prep,
    ctrl: new AbortController(), container: document.createElement('div'),
    finish: null, finishVars: [], drawerOpen: false, shrinkOnRestore: 0, errors: [], crashed: false,
  };
  rec.container.className = 'skin-root';
  rec.container.dataset.skinId = prep.id;
  const root = rootEl();
  try {
    rec.skin.mount(rec.container, makeCtx(rec));
    const st = getState();
    applyFinish(rec, finishOf(prep));
    rec.skin.setMini(!!st.mini);
    rec.lastMini = !!st.mini;
  } catch (e) {
    try { rec.ctrl.abort(); } catch { /* ignore */ }
    throw e;
  }
  document.body.dataset.skin = prep.id;
  root.replaceChildren(rec.container);
  root.hidden = false;
  active = rec;
  installKeys(rec);
  syncStill();
  syncLoop();
  return rec;
}

function installKeys(rec) {
  const ka = rec.skin.keyActions && typeof rec.skin.keyActions === 'object' ? rec.skin.keyActions : {};
  const wrapped = {};
  for (const [k, f] of Object.entries(ka)) if (typeof f === 'function') wrapped[k] = guard(rec, `keyActions.${k}`, f.bind(rec.skin));
  setKeyContext(() => rec.skin.keyContext());
  setKeyActions({
    cursorMove() {}, cursorPlay() {},
    konami: classicKeys.actions.konami,
    ...wrapped,
    cycleSkinFinish: cycleFinish,
  });
}

function restoreClassicKeys() {
  setKeyContext(classicKeys.context);
  setKeyActions(classicKeys.actions);
}

/* close drawer / panels, unmount (caught), abort ctx.signal, empty the root */
async function teardown(rec) {
  closePanels(rec);
  if (rec.drawerOpen) {
    const h = drawerH(rec);
    rec.drawerOpen = false;
    try { rec.skin.setDrawer(false); } catch (e) { console.error('[skinhost] setDrawer(false) threw:', e); }
    if (h) await win.growHeight(-h).catch(() => null);
  }
  await saveGeom(rec.id);
  if (typeof rec.skin.unmount === 'function') {
    try { rec.skin.unmount(); } catch (e) { console.error(`[skinhost] skin ${rec.label} unmount threw:`, e); }
  }
  try { rec.ctrl.abort(); } catch { /* ignore */ }
  rec.container.remove();
  const root = rootEl();
  if (root) root.replaceChildren();
  if (active === rec) active = null;
}

function closePanels(rec) {
  try { closeStationMenu(); } catch { /* ignore */ }
  const panels = rec && rec.prep.ui && rec.prep.ui.panels;
  if (panels && typeof panels.closePanels === 'function') {
    try { panels.closePanels(); } catch { /* ignore */ }
    return;
  }
  // fallback only (ui/panels.js unavailable): CLASSIC-built shared panels
  // close on Escape
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
}

/* show CLASSIC: there is nothing left that can fail to load (§4/§6.3) */
async function showClassic() {
  delete document.body.dataset.skin;
  document.body.classList.remove('rr-still');
  const root = rootEl();
  if (root) { root.replaceChildren(); root.hidden = true; }
  removeSkinCss(null);
  active = null;
  restoreClassicKeys();
  syncLoop();
  await applyClassicProfile();
}

/* ---- the transaction loop ---- */

/* request(id) → Promise<active id> once every queued switch has settled */
export function request(id) {
  bootSwitch = false;               // any request after boot is the user's
  const want = id && entryOf(id) ? id : 'classic';
  if (id && id !== 'classic' && !entryOf(id)) {
    fail(labelOf(id), 'not in the registry');
    return running ? running.then(currentId) : Promise.resolve(currentId());
  }
  if (want !== wanted) { wanted = want; switchSeq++; }
  if (!running && wanted === currentId()) return Promise.resolve(currentId());
  return kick();
}

function kick() {
  if (!running) running = loop().finally(() => { running = null; phase = 'idle'; });
  // a request that lands between the loop's last check and its settling
  // starts the next loop instead of being lost
  return running.then(() => (!running && wanted !== currentId() ? kick() : currentId()));
}

async function loop() {
  for (;;) {
    await switchOnce();
    phase = 'idle';
    await flushQueue();
    if (wanted === currentId()) return;
  }
}

async function switchOnce() {
  for (;;) {
    const target = wanted;
    // nothing to load (e.g. the request that was being prepared lost to a
    // request for the presentation already shown): no boot marker may stay
    if (target === currentId()) { clearMarker(); return; }
    const seq = switchSeq;
    if (target === 'classic') {
      phase = 'commit';
      const prev = active;
      if (prev) await teardown(prev);
      await showClassic();
      writeSkin('classic');
      clearMarker();
      continue;
    }
    phase = 'prepare';
    setMarker(target);
    const prep = await prepare(target);
    if (seq !== switchSeq) { discard(prep); clearMarker(); continue; }   // latest wins
    if (!prep.ok) {
      clearMarker();
      fail(prep.label, prep.reason, prep.text);
      if (wanted === target) wanted = currentId();
      continue;
    }
    phase = 'commit';
    await commit(prep);
  }
}

async function commit(prep) {
  const prev = active;
  const prevPrep = prev ? prev.prep : null;
  const fromBoot = bootSwitch;
  bootSwitch = false;
  if (prev) await teardown(prev);
  // leaving CLASSIC: remember its geometry (G4) — not on the boot restore,
  // where the window is only the boot-time default (N2)
  else if (!fromBoot) await saveGeom('classic');
  let ok = await applyProfileChecked(profileOf(prep));
  if (ok) {
    try {
      mountRecord(prep);
    } catch (e) {
      console.error(`[skinhost] skin ${prep.label} mount threw:`, e);
      ok = false;
    }
  }
  if (ok) {
    removeSkinCss(prep.id);
    writeSkin(prep.id);
    await firstPaint();
    if (active && active.prep === prep) clearMarker();
    return;
  }
  // roll back: previous profile + previous skin; if that fails → CLASSIC
  prep.link.remove();
  notice(`SKIN ${prep.label} FAILED TO LOAD`);
  console.error(`[skinhost] skin ${prep.label}: commit failed, restoring ${prevPrep ? prevPrep.label : 'CLASSIC'}`);
  let restored = false;
  if (prevPrep) {
    try {
      if (await applyProfileChecked(profileOf(prevPrep))) { mountRecord(prevPrep); restored = true; }
    } catch (e) {
      console.error(`[skinhost] re-mounting ${prevPrep.label} threw:`, e);
    }
  }
  if (!restored) {
    await showClassic();
    if (prevPrep) writeSkin('classic');   // from CLASSIC: rr.skin unchanged
  }
  clearMarker();
  if (wanted === prep.id) wanted = currentId();
}

/* one frame later (or 1 s if the page is hidden and rAF never fires) */
function firstPaint() {
  return new Promise(res => {
    let done = false;
    const go = () => { if (!done) { done = true; res(); } };
    try { requestAnimationFrame(() => go()); } catch { /* ignore */ }
    setTimeout(go, 1000);
  });
}

/* MINI / drawer / F2 that arrived during the transaction → the final skin */
async function flushQueue() {
  const q = pending;
  pending = { mini: 0, drawer: null, finish: 0 };
  for (let i = 0; i < q.mini; i++) await toggleMini();
  for (let i = 0; i < q.finish; i++) cycleFinish();
  if (q.drawer !== null) await setDrawer(q.drawer);
}

/* ---- queued presentation commands ---- */

export async function toggleMini() {
  if (!idle()) { pending.mini++; return getState().mini; }
  // entering mini with the drawer open: close it first through the normal
  // path (window shrinks back while still full size, the skin's
  // aria-expanded follows) so restore comes back consistent
  const rec = active;
  if (rec && rec.drawerOpen && !getState().mini) await setDrawer(false);
  return win.toggleMini();
}

/* mini entered without the host (tray / Rust) while the drawer was open:
   the window is already small, so close the drawer in the skin now and give
   the drawer height back when the window is restored */
function miniChanged(rec, on) {
  if (on && rec.drawerOpen) {
    rec.drawerOpen = false;
    rec.shrinkOnRestore = drawerH(rec);
    try { rec.skin.setDrawer(false); } catch (e) { runtimeError(rec, 'setDrawer', e); }
  } else if (!on && rec.shrinkOnRestore) {
    const h = rec.shrinkOnRestore;
    rec.shrinkOnRestore = 0;
    win.growHeight(-h).catch(() => null);
  }
}

const drawerH = rec => (rec && rec.skin.geometry.drawer && rec.skin.geometry.drawer.h) || 0;

/* grow/shrink by the drawer height, then tell the skin (plain browser: the
   growHeight call is a no-op, the skin still opens its drawer) */
export async function setDrawer(open) {
  const want = !!open;
  if (!idle()) { pending.drawer = want; return; }
  const rec = active;
  if (!rec || rec.drawerOpen === want) return;
  const h = drawerH(rec);
  rec.drawerOpen = want;
  if (h) await win.growHeight(want ? h : -h).catch(() => null);
  if (rec !== active) return;
  try { rec.skin.setDrawer(want); } catch (e) { runtimeError(rec, 'setDrawer', e); }
}

/* F2: CLASSIC keeps themes.js cycleTheme; device skins cycle their finishes */
export function cycleFinish() {
  if (!idle()) { pending.finish++; return; }
  const rec = active;
  if (!rec) { cycleTheme(); return; }
  const list = (Array.isArray(rec.skin.finishes) ? rec.skin.finishes : []).filter(f => f && f.id);
  if (!list.length) return;
  const i = list.findIndex(f => f.id === rec.finish);
  const next = list[(i + 1) % list.length].id;
  try { applyFinish(rec, next); } catch (e) { runtimeError(rec, 'setFinish', e); return; }
  const map = loadMap(LS.finish);
  map[rec.id] = next;
  save(LS.finish, map);
}

/* Ctrl+Shift+F2 (engine key map): force CLASSIC from anywhere */
function forceClassic() {
  if (!active && idle()) return false;   // already CLASSIC: F2 behaves as before
  console.warn('[skinhost] Ctrl+Shift+F2: forcing CLASSIC');
  request('classic');
  return true;
}

/* ---- the single rAF loop + rr-still ---- */

const reduceMQ = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const still = () => document.hidden || !!(reduceMQ && reduceMQ.matches);
let rafId = 0;

function syncStill() {
  if (active) document.body.classList.toggle('rr-still', still());
  else document.body.classList.remove('rr-still');
}

function wantLoop() {
  return !!(active && typeof active.skin.frame === 'function' && !active.crashed
    && getState().transport === 'onair' && !still());
}

function syncLoop() {
  if (wantLoop()) {
    if (!rafId) rafId = requestAnimationFrame(tick);
  } else if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function tick(t) {
  rafId = 0;
  const rec = active;
  // the reduced-motion 'change' event is not always delivered when the media
  // feature flips mid-session (seen under emulation): re-check here as well
  if (!wantLoop()) { syncStill(); return; }
  try { rec.skin.frame(t, ANALYSER); } catch (e) { runtimeError(rec, 'frame()', e); }
  if (wantLoop()) rafId = requestAnimationFrame(tick);
}

/* ---- public queries ---- */

export function listSkins() {
  return [{ id: 'classic', label: 'CLASSIC' }, ...SKINS.map(s => ({ id: s.id, label: labelOf(s.id) }))];
}

export function activeSkin() { return currentId(); }

/* ---- boot ---- */

export function initSkins() {
  if (inited) return;
  inited = true;
  // CLASSIC's key context/actions, captured from skins/classic/chrome.js;
  // F2 routed through cycleFinish so it can queue during a switch (same
  // behaviour as cycleTheme while CLASSIC is idle)
  classicKeys = { context: getKeyContext(), actions: { ...getKeyActions(), cycleSkinFinish: cycleFinish } };
  setKeyActions(classicKeys.actions);
  setForceClassic(forceClassic);
  window.__rrSkins = { request, active: activeSkin, list: listSkins, registry: SKINS };

  // window mini state → the active device skin (Rust stays authoritative)
  subscribe(st => {
    syncLoop();
    const rec = active;
    if (!rec || !idle() || rec.lastMini === !!st.mini) return;
    rec.lastMini = !!st.mini;
    miniChanged(rec, !!st.mini);
    try { rec.skin.setMini(!!st.mini); } catch (e) { runtimeError(rec, 'setMini', e); }
  });
  document.addEventListener('visibilitychange', () => { syncStill(); syncLoop(); });
  if (reduceMQ && reduceMQ.addEventListener) reduceMQ.addEventListener('change', () => { syncStill(); syncLoop(); });

  const stored = readSkin();
  let marker = null;
  try { marker = localStorage.getItem(LS.skinBoot); } catch { /* ignore */ }
  if (marker != null) {
    let id = marker;
    try { const v = JSON.parse(marker); if (typeof v === 'string') id = v; } catch { /* raw */ }
    clearMarker();
    if (stored !== 'classic') writeSkin('classic');   // don't crash-loop on the next boot
    console.error(`[skinhost] skin ${id} never painted on the previous run — staying CLASSIC`);
    notice(`SKIN ${labelOf(id)} RESET TO CLASSIC`);
    return;
  }
  if (stored === 'classic' || !entryOf(stored)) return;   // CLASSIC: nothing visible
  request(stored);
  bootSwitch = true;                // set after request(): that call clears it
}
