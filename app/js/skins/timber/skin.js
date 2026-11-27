/* skins/timber/skin.js — TIMBER, the wooden analog receiver (skin-evolution
   T5.2, CONCEPTS §4, SKIN-CONTRACT v1), drawn as PIXEL ART.
   Full 900×400 fixed, LOG CARD drawer +280, dial-strip mini 400×120.
   Art grid: 1 art pixel = 2 CSS px (the device is a 450×200 canvas). Round
   parts and textures are sprites from sprites/gen-sprites.mjs shown 2x
   with image-rendering: pixelated (cabinet wood + speaker panel per finish,
   magic eye 5 frames, knobs 16 indicator frames chosen here from the
   volume / dial index; ui.knob's --knob-angle is ignored by the CSS).
   Everything is placed in whole art pixels: FAVES / WORLD tick marks and
   the needle are positioned here on the 2 px grid, and the needle glides
   to a new tick 2 px at a time (only under body:not(.rr-still)).

   Honest control map (CONCEPTS §1): the dial scale is a LIST, not a
   frequency band — every tick is one station of the selected band
   (PRESETS = the 8 P-slots, FAVES = favourites, WORLD = the current browse
   results); no frequency numbers are printed anywhere. TUNING is the dial
   control of engine/dial.js: turning it moves the needle one station at a
   time and the radio tunes only after the needle has rested 400 ms (one
   stream, not ten). The magic eye shows the TRANSPORT state (dark standby /
   flickering half tuning / closed ring on air / thin sliver no signal), not
   signal strength.

   Keys: ←/→ step the dial in the full layout (CONCEPTS §0.4 allows it for
   dial skins). engine/keys.js steps presets with ←/→ only in mini, so this
   skin adds one window keydown listener (bubble phase, registered after the
   engine's, on ctx.signal) that steps the dial while the full layout is
   shown and focus is not in a text control. Focused widgets that own the
   arrows (the knobs, the LOG CARD tabs) stop propagation first, so their
   arrows never also move the dial. Mini keeps the engine's preset step.

   Rules: everything inside root; user content only through textContent;
   state from the snapshot (+ engine/dial.js getDial for the needle); every
   listener on ctx.signal; no frame() (nothing needs per-frame work); CSS
   animations/transitions gated on body:not(.rr-still).
   Only ONE layout (full or mini) is attached at a time, so every data-rr
   role exists once in the DOM. */

import { search, isFav, uuidOf } from '../../state.js';
import { copyText } from '../../ui/stationlist.js';
import * as dial from '../../engine/dial.js';

const WORD = { standby: 'STANDBY', tuning: 'TUNING', onair: 'ON AIR', nosignal: 'NO SIGNAL' };
const NO_TITLE = 'No song title received';
const TABS = [['browse', 'WORLD'], ['faves', 'FAVES'], ['history', 'HISTORY'], ['log', 'HEARD']];
const BAND_KEYS = [['presets', 'PRESETS', 'PRE-', 'SETS'], ['faves', 'FAVES', 'FAVES', ''], ['world', 'WORLD', 'WORLD', '']];
const SORTS = [['clickcount', 'POPULAR'], ['votes', 'TOP VOTES'], ['name_asc', 'NAME A-Z'], ['name_desc', 'NAME Z-A']];
const RATES = [['', 'ANY KBPS'], ['64', '64K+'], ['96', '96K+'], ['128', '128K+'], ['192', '192K+']];
const LONG_PRESS = 600;
const SEARCH_DEBOUNCE = 300;
const TUNE_DRAG_PX = 14;       // pointer travel per dial step on the TUNING knob
const STATIC_MS = 170;         // the static flicker on the glass per needle move
const TRACK_FULL = 512;        // scale width in CSS px (8 × 64) — skin.css .tb-track
const TRACK_MINI = 256;        // mini scale (8 × 32)
const KNOB_PX = 72;            // knob sprite frame (36 art px) — skin.css .tb-knob
const MKNOB_PX = 40;           // mini knob frame (20 art px)
const TICK_CHARS = 8;          // PRESETS tick names (CONCEPTS §4 text fit)

/* the cabinet is the finish (palette swap: these tones + the per-finish
   wood tile and speaker sprites skin.css picks from [data-finish]); glass,
   keys, brass and the card stay the same */
const FINISHES = [
  {
    id: 'walnut',
    label: 'WALNUT',
    vars: {
      '--tb-wood-a': '#8c5c32', '--tb-wood-b': '#74461f', '--tb-wood-c': '#5c3518', '--tb-wood-d': '#44260f',
      '--tb-wood-out': '#1c0f06',
    },
  },
  {
    id: 'teak',
    label: 'TEAK',
    vars: {
      '--tb-wood-a': '#bd8450', '--tb-wood-b': '#a56c3a', '--tb-wood-c': '#8a552b', '--tb-wood-d': '#6e411f',
      '--tb-wood-out': '#2a1608',
    },
  },
  {
    id: 'bakelite',
    label: 'BAKELITE',
    vars: {
      '--tb-wood-a': '#4a3224', '--tb-wood-b': '#36241a', '--tb-wood-c': '#2a1b12', '--tb-wood-d': '#1e130c',
      '--tb-wood-out': '#0a0604',
    },
  },
];

/* ---- tiny DOM helper: text only ever through textContent ---- */
function h(tag, attrs = {}, kids = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of [].concat(kids)) if (c) n.appendChild(c);
  return n;
}
const btn = (cls, text, attrs = {}) => h('button', { type: 'button', class: cls, 'data-sfx': '', text, ...attrs });
const pad2 = n => String(n).padStart(2, '0');
const icon = name => h('i', { class: `tb-ic tb-ic-${name}`, 'aria-hidden': 'true' });
const snap2 = v => Math.round(v / 2) * 2;                       // whole art pixels
const frame16 = (v, max) => Math.max(0, Math.min(15, Math.round(max > 0 ? (v * 15) / max : 0)));

function setText(n, t) {
  const v = t == null ? '' : String(t);
  if (n.textContent !== v) n.textContent = v;
}
function setAttr(n, k, v) {
  const s = String(v);
  if (n.getAttribute(k) !== s) n.setAttribute(k, s);
}
function setPressed(n, on) { setAttr(n, 'aria-pressed', on ? 'true' : 'false'); }

function songText(st) {
  if (st.song) return st.song;
  return st.station && st.transport === 'onair' ? NO_TITLE : '';
}

function statusWord(st) {
  if (st.notice && st.notice.text) return st.notice.text;
  if (st.statusKind === 'pause') return 'PAUSED';
  return WORD[st.transport] || 'STANDBY';
}

/* ---- PRESETS tick names: ≤ 8 characters, full name in the title ---- */
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const graphemes = t => (SEG ? [...SEG.segment(t)].map(x => x.segment) : Array.from(t));
const GENERIC = new Set(['RADIO', 'RÁDIO', 'RADIOS', 'FM', 'AM', 'THE', 'LA', 'LE', 'EL', 'DE', 'DI', 'DU', 'ON', 'WEB', 'РАДИО', '&']);
const LETTER = /\p{L}/u;
/* an ALL-CAPS Latin word is shown Title-case on the scale (it fits the cell) */
const tidy = w => (/^[A-ZÀ-Þ]{4,}$/.test(w) ? w[0] + w.slice(1).toLowerCase() : w);
export function tickName(name) {
  const t = String(name || '').trim().replace(/\s+/g, ' ');
  if (!t) return '';
  if (graphemes(t).length <= TICK_CHARS) return t.split(' ').map(tidy).join(' ');
  const words = t.split(' ').filter(w => LETTER.test(w));
  const real = words.filter(w => !GENERIC.has(w.toUpperCase()));
  for (const w of real) if (graphemes(w).length <= TICK_CHARS && graphemes(w).length >= 3) return tidy(w);
  if (real.length > 1) {
    const two = graphemes(real[0])[0] + '. ' + real[1];
    if (graphemes(two).length <= TICK_CHARS) return two;
  }
  const g = graphemes(real[0] || words[0] || t);
  return g.length <= TICK_CHARS ? tidy(g.join('')) : tidy(g.slice(0, TICK_CHARS - 1).join('')) + '…';
}

/* per-mount state (the skin object is a singleton; mount resets it) */
let S = null;

/* ---------------------------------------------------------------- */
/* build                                                             */
/* ---------------------------------------------------------------- */

function winButtons(ctx, on) {
  const min = h('button', { type: 'button', class: 'tb-chip tb-winbtn', 'data-sfx': '', 'aria-label': 'Minimise window', title: 'Minimise' }, [icon('min')]);
  const close = h('button', { type: 'button', class: 'tb-chip tb-winbtn', 'data-sfx': '', 'aria-label': 'Close window', title: 'Close' }, [icon('x')]);
  on(min, 'click', () => ctx.engine.window.minimize());
  on(close, 'click', () => ctx.engine.window.close());
  return h('span', { class: 'tb-wins' }, [min, close]);
}

/* ON/OFF: toggles play/pause; with nothing loaded it plays the station the
   needle points at (the plaque names it), so ON never surprises. A needle
   still resting is dropped first: OFF must not be followed by a tune. */
function powerOn(ctx) {
  dial.cancel();
  if (!ctx.store.current) {
    const d = dial.getDial();
    const st = d.station ? dial.stations()[d.index] : null;
    if (st) { ctx.engine.play(st); return; }
  }
  ctx.engine.toggle();
}

/* click tunes immediately; right-click or a 600 ms press stores (once) */
function wirePreset(b, i, ctx, on) {
  const eng = ctx.engine;
  let timer = 0;
  let fired = false;      // the long press stored: swallow the click that ends it
  let held = false;       // ...and the touch contextmenu of the same press
  const cancel = () => { clearTimeout(timer); timer = 0; };
  const store = () => {
    if (!eng.storePreset(i)) ctx.notice('TUNE A STATION FIRST');
  };
  on(b, 'pointerdown', e => {
    held = false;
    if (e.button !== 0) return;
    fired = false;
    cancel();
    timer = setTimeout(() => { timer = 0; fired = true; held = true; store(); }, LONG_PRESS);
  });
  on(b, 'pointerup', cancel);
  on(b, 'pointerleave', cancel);
  on(b, 'pointercancel', cancel);
  on(b, 'click', e => {
    // only a pointer click (detail ≥ 1) ends the long press; a keyboard
    // click (detail 0) after a press that left the button still tunes
    const swallow = fired && e.detail !== 0;
    fired = false;
    if (swallow) return;
    if (dial.getDial().band !== 'presets') dial.setBand('presets');
    eng.tunePreset(i);       // immediate, like every other skin's presets
  });
  on(b, 'contextmenu', e => {
    e.preventDefault();
    cancel();
    if (held) { held = false; return; }   // this press already stored once
    store();
  });
  ctx.signal.addEventListener('abort', cancel);
}

/* the shared rotary knob for VOLUME; the wheel is taken first (±5 like
   CLASSIC's fader), drag/keys stay the knob's own */
function makeVolume(ctx, el, on) {
  on(el, 'wheel', e => {
    if (!e.deltaY) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    ctx.engine.setVolume(ctx.engine.getState().volume + (e.deltaY < 0 ? 5 : -5));
  }, { passive: false });
  const k = ctx.ui.knob(el, {
    min: 0, max: 100, step: 1, value: ctx.engine.getState().volume, label: 'Volume',
    onChange: v => ctx.engine.setVolume(v),
  });
  ctx.signal.addEventListener('abort', () => { try { k && k.destroy(); } catch { /* gone */ } });
  return k;
}

/* TUNING: the dial control. role=slider over the needle index; drag
   (either axis), wheel and arrow keys all call dial.step(±1) — stepping,
   not setting a value, so the PRESETS band skips empty slots; Home / End
   jump to the first / last filled position */
function makeTuning(el, on) {
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', 'Tuning dial');
  el.setAttribute('aria-valuemin', '0');
  el.tabIndex = 0;
  let drag = null;
  on(el, 'pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, used: 0 };
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    el.focus({ preventScroll: true });
  });
  on(el, 'pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const travel = (e.clientX - drag.x) + (drag.y - e.clientY);   // right / up = forward
    const want = Math.trunc(travel / TUNE_DRAG_PX);
    while (drag.used < want) { drag.used++; dial.step(1); }
    while (drag.used > want) { drag.used--; dial.step(-1); }
  });
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    drag = null;
    try { el.releasePointerCapture(e.pointerId); } catch { /* already released */ }
  };
  on(el, 'pointerup', end);
  on(el, 'pointercancel', end);
  on(el, 'wheel', e => {
    if (!e.deltaY) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dial.step(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  on(el, 'keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      e.stopPropagation();
      const f = dial.stations().map((st, i) => (st ? i : -1)).filter(i => i >= 0);
      if (f.length) dial.setIndex(e.key === 'Home' ? f[0] : f[f.length - 1]);
      return;
    }
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 5, PageDown: -5 }[e.key];
    if (!d) return;
    e.preventDefault();
    e.stopPropagation();   // the knob owns these keys while focused
    dial.step(d);
  });
}

function buildScale(ctx, on, E) {
  E.bands = {};
  E.presets = [];
  const scale = h('div', { class: 'tb-scale' });
  for (const [b, label] of BAND_KEYS) {
    const ticks = h('div', { class: 'tb-ticks', 'data-band': b, role: 'group', 'aria-label': `${label} band` });
    const band = h('div', { class: 'tb-band', 'data-band': b }, [h('span', { class: 'tb-bandlbl', text: label, 'aria-hidden': 'true' }), ticks]);
    E.bands[b] = { band, ticks, sig: '' };
    scale.appendChild(band);
  }
  /* the PRESETS band's 8 ticks ARE the preset slots (always present) */
  for (let i = 0; i < 8; i++) {
    const name = h('span', { class: 'tb-tname', dir: 'auto' });
    const b = h('button', { type: 'button', class: 'tb-tick tb-ptick', 'data-sfx': '', 'data-rr': 'preset', 'data-slot': i }, [name]);
    b._name = name;
    wirePreset(b, i, ctx, on);
    E.presets.push(b);
    E.bands.presets.ticks.appendChild(b);
  }
  /* FAVES / WORLD ticks: one per station, clicked → that band, that index */
  for (const b of ['faves', 'world']) {
    on(E.bands[b].ticks, 'click', e => {
      const t = e.target.closest('.tb-tick');
      if (!t || !E.bands[b].ticks.contains(t)) return;
      if (dial.getDial().band !== b) dial.setBand(b);
      dial.setIndex(Number(t.dataset.i));
    });
  }
  E.needle = h('i', { class: 'tb-needle', 'aria-hidden': 'true' });
  E.track = h('span', { class: 'tb-track', 'aria-hidden': 'true' }, [E.needle]);
  scale.appendChild(E.track);
  return scale;
}

function buildFull(ctx, on) {
  const E = {};
  const eng = ctx.engine;

  /* slim brass top strip: drag region + chrome */
  E.fav = h('button', { type: 'button', class: 'tb-chip tb-fav', 'data-sfx': '', 'data-rr': 'fav', 'aria-label': 'Favourite current station', 'aria-pressed': 'false' },
    [icon('heart'), h('span', { text: 'FAV' })]);
  E.mute = btn('tb-chip', 'MUTE', { 'data-rr': 'mute', 'aria-label': 'Mute', 'aria-pressed': 'false' });
  E.sleepMins = h('span', { class: 'tb-sleepmins' });
  E.sleep = h('button', {
    type: 'button', class: 'tb-chip', 'data-sfx': '', 'data-rr': 'sleep', 'aria-label': 'Sleep timer', 'aria-pressed': 'false',
    title: 'Sleep: click cycles 15/30/60, right-click sets minutes',
  }, [h('span', { text: 'SLEEP' }), E.sleepMins]);
  E.pin = btn('tb-chip', 'PIN', { 'data-rr': 'pin', 'aria-label': 'Keep on top', 'aria-pressed': 'false', title: 'Always on top' });
  E.mini = btn('tb-chip', 'MINI', { 'data-rr': 'mini', 'aria-label': 'Mini player', title: 'Small player (mini)' });
  E.service = btn('tb-chip', 'SERVICE', { 'data-rr': 'service', 'aria-label': 'Service panel', title: 'SERVICE panel' });
  E.picker = btn('tb-chip', 'SKIN', { 'data-rr': 'picker', 'aria-label': 'Choose skin', title: 'Skin picker' });
  on(E.fav, 'click', () => {
    const cur = ctx.store.current;
    if (!cur) return;
    eng.toggleFavorite(cur);
    afterFavChange();
  });
  on(E.mute, 'click', () => eng.toggleMute());
  on(E.sleep, 'click', () => eng.sleep.cycle());
  on(E.sleep, 'contextmenu', e => { e.preventDefault(); ctx.ui.openSleep(e); });
  on(E.pin, 'click', () => eng.window.togglePinned());
  on(E.mini, 'click', () => eng.window.toggleMini());
  on(E.service, 'click', () => ctx.ui.openService());
  on(E.picker, 'click', () => ctx.ui.openPicker(E.picker));
  const top = h('header', { class: 'tb-top', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [
    h('span', { class: 'tb-brand', 'aria-hidden': 'true', text: 'RADIO-TRON · TIMBER' }),
    h('span', { class: 'tb-topbtns' }, [E.fav, E.mute, E.sleep, E.pin, E.mini, E.service, E.picker, winButtons(ctx, on)]),
  ]);

  /* speaker panel sprite (cloth + cone shadow) + brass name badge */
  const speaker = h('div', { class: 'tb-speaker', 'aria-hidden': 'true' }, [
    h('span', { class: 'tb-badge' }, [h('span', { class: 'tb-badge-a', text: 'RADIO-TRON' }), h('span', { class: 'tb-badge-b', text: 'TIMBER' })]),
  ]);

  /* dial glass: plaque (2 lines), three bands, needle, magic eye */
  E.station = h('span', { class: 'tb-station', 'data-rr': 'station', dir: 'auto' });
  E.status = h('span', { class: 'tb-status', 'data-rr': 'status' });
  E.song = h('span', { class: 'tb-song', 'data-rr': 'song', dir: 'auto' });
  E.meta = h('span', { class: 'tb-meta', 'data-rr': 'meta' });
  E.eye = h('span', { class: 'tb-eye', role: 'img', 'aria-label': 'Magic eye: standby' });
  const plaque = h('div', { class: 'tb-plaque' }, [
    h('div', { class: 'tb-pl1' }, [E.station, E.status]),
    h('div', { class: 'tb-pl2' }, [E.song, E.meta]),
  ]);
  E.glass = h('div', { class: 'tb-glass' }, [plaque, buildScale(ctx, on, E), E.eye]);

  /* controls: VOLUME knob · seven ivory keys · TUNING knob */
  E.vol = h('div', { class: 'tb-knob', 'data-rr': 'volume', title: 'Volume (drag, wheel, arrows)' });
  E.tune = h('div', { class: 'tb-knob tb-tune', title: 'Tuning: drag, wheel or ←/→ moves the needle one station; it tunes when the needle rests' });
  makeTuning(E.tune, on);
  E.play = h('button', { type: 'button', class: 'tb-key tb-power', 'data-sfx': '', 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false' },
    [h('span', { text: 'ON' }), h('span', { text: 'OFF' })]);
  E.stop = h('button', { type: 'button', class: 'tb-key', 'data-sfx': '', 'data-rr': 'stop', 'aria-label': 'Stop' }, [h('span', { text: 'STOP' })]);
  E.bandKeys = {};
  const bandKeys = BAND_KEYS.map(([b, label, l1, l2]) => {
    const k = h('button', { type: 'button', class: 'tb-key tb-bandkey', 'data-sfx': '', 'data-band': b, 'aria-label': `${label} band on the dial`, 'aria-pressed': 'false' },
      [h('span', { text: l1 }), l2 ? h('span', { text: l2 }) : null]);
    on(k, 'click', () => dial.setBand(b));
    E.bandKeys[b] = k;
    return k;
  });
  E.browse = h('button', { type: 'button', class: 'tb-key', 'data-sfx': '', 'data-rr': 'browse', 'aria-label': 'Log card (search and browse stations)', 'aria-expanded': 'false' },
    [h('span', { text: 'LOG' }), h('span', { text: 'CARD' })]);
  E.scan = h('button', { type: 'button', class: 'tb-key', 'data-sfx': '', 'data-rr': 'scan', 'aria-label': 'Scan a random station' }, [h('span', { text: 'SCAN' })]);
  on(E.play, 'click', () => powerOn(ctx));
  on(E.stop, 'click', () => eng.stop());
  on(E.browse, 'click', () => ctx.setDrawer(!S.drawer));
  on(E.scan, 'click', () => eng.scan());
  const ctl = h('div', { class: 'tb-ctl' }, [
    h('div', { class: 'tb-knobcol' }, [E.vol, h('span', { class: 'tb-cap', text: 'VOLUME' })]),
    h('div', { class: 'tb-keys' }, [E.play, E.stop, ...bandKeys, E.browse, E.scan]),
    h('div', { class: 'tb-knobcol' }, [E.tune, h('span', { class: 'tb-cap', text: 'TUNING' })]),
  ]);

  const face = h('div', { class: 'tb-face' }, [E.glass, ctl]);
  E.device = h('div', { class: 'tb-device' }, [top, h('div', { class: 'tb-body' }, [speaker, face])]);
  const drawer = buildDrawer(ctx, on, E);
  E.root = h('div', { class: 'tb tb-full' }, [E.device, drawer]);
  return E;
}

function buildDrawer(ctx, on, E) {
  const eng = ctx.engine;
  E.tabs = {};
  /* the ARIA tab pattern: one tab selected (roving tabindex), each tab
     controls the one list panel; ←/→ Home/End move between the tabs and
     select (stopped here so the dial / preset ←/→ never also fires) */
  const tablist = h('div', { class: 'tb-tabs', role: 'tablist', 'aria-label': 'Collections' });
  for (const [id, label] of TABS) {
    const count = h('span', { class: 'tb-tabcount' });
    const sel = id === S.tab;
    const t = h('button', {
      type: 'button', class: 'tb-tab', role: 'tab', 'data-sfx': '', 'data-rr': 'tab', 'data-tab': id,
      id: `tb-tab-${id}`, 'aria-controls': 'tb-panel', 'aria-selected': sel ? 'true' : 'false', tabindex: sel ? '0' : '-1',
    }, [h('span', { text: label }), count]);
    t._count = count;
    on(t, 'click', () => selectTab(id));
    E.tabs[id] = t;
    tablist.appendChild(t);
  }
  on(tablist, 'keydown', e => {
    const ids = TABS.map(x => x[0]);
    const at = ids.indexOf(e.target && e.target.dataset ? e.target.dataset.tab : '');
    if (at < 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: ids.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    const id = ids[(to + ids.length) % ids.length];
    selectTab(id);
    E.tabs[id].focus();
  });

  E.search = h('input', { type: 'search', class: 'tb-search', 'data-rr': 'search', 'aria-label': 'Search stations', placeholder: 'search the world', autocomplete: 'off', spellcheck: 'false' });
  E.search.value = search.query || '';
  let deb = 0;
  const runSearch = () => {
    clearTimeout(deb);
    deb = 0;
    if (S.tab !== 'browse') selectTab('browse');
    eng.search.setQuery(E.search.value);
    dial.setBand('world');        // the results become the WORLD band
  };
  on(E.search, 'input', () => { clearTimeout(deb); deb = setTimeout(runSearch, SEARCH_DEBOUNCE); });
  on(E.search, 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } });
  ctx.signal.addEventListener('abort', () => clearTimeout(deb));

  E.filters = {};
  const mk = (name, label) => {
    const s = h('select', { class: 'tb-filter', 'data-rr': 'filter', 'data-filter': name, 'aria-label': label });
    on(s, 'change', () => {
      if (S.tab !== 'browse') selectTab('browse');
      eng.search.setFilter(name, s.value);
      dial.setBand('world');
    });
    E.filters[name] = s;
    return s;
  };
  mk('country', 'Country');
  mk('tag', 'Genre');
  mk('sort', 'Sort order');
  mk('bitrate', 'Minimum bitrate');
  for (const [v, t] of SORTS) E.filters.sort.appendChild(new Option(t, v));
  for (const [v, t] of RATES) E.filters.bitrate.appendChild(new Option(t, v));
  E.filters.sort.value = search.sort || 'clickcount';
  E.filters.bitrate.value = search.bitrate || '';

  E.count = h('span', { class: 'tb-count', 'aria-live': 'polite' });
  E.more = btn('tb-tab tb-more', 'MORE', { 'data-rr': 'more', 'aria-label': 'Load more stations' });
  on(E.more, 'click', () => eng.search.more());

  E.list = h('div', { class: 'tb-list', 'data-rr': 'list', role: 'list', 'aria-label': 'Stations' });
  E.panel = h('div', { class: 'tb-panel', id: 'tb-panel', role: 'tabpanel', 'aria-labelledby': `tb-tab-${S.tab}` }, [E.list]);
  E.drawer = h('section', { class: 'tb-card', 'aria-label': 'Log card', hidden: true }, [
    h('div', { class: 'tb-cardbar' }, [h('span', { class: 'tb-cardtitle', text: 'STATION LOG' }), tablist, E.search, E.count]),
    h('div', { class: 'tb-cardbar' }, [...Object.values(E.filters), E.more]),
    E.panel,
  ]);
  return E.drawer;
}

function buildMini(ctx, on) {
  const M = {};
  const eng = ctx.engine;
  M.station = h('span', { class: 'tb-station', 'data-rr': 'station', dir: 'auto' });
  M.status = h('span', { class: 'tb-status', 'data-rr': 'status' });
  M.song = h('span', { class: 'tb-song', 'data-rr': 'song', dir: 'auto' });
  M.plaque = h('div', {
    class: 'tb-plaque', title: 'Click the plaque to play or pause',
    role: 'button', tabindex: '0', 'aria-label': 'Play or pause',
  }, [
    h('div', { class: 'tb-pl1' }, [M.station, M.status]),
    h('div', { class: 'tb-pl2' }, [M.song]),
  ]);
  on(M.plaque, 'click', () => powerOn(ctx));
  on(M.plaque, 'keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    powerOn(ctx);
  });
  M.presets = [];
  const ticks = h('div', { class: 'tb-ticks tb-mticks', role: 'group', 'aria-label': 'Presets' });
  for (let i = 0; i < 8; i++) {
    const b = h('button', { type: 'button', class: 'tb-tick tb-ptick', 'data-sfx': '', 'data-rr': 'preset', 'data-slot': i },
      [h('span', { class: 'tb-tname', text: String(i + 1) })]);
    wirePreset(b, i, ctx, on);
    M.presets.push(b);
    ticks.appendChild(b);
  }
  M.needle = h('i', { class: 'tb-needle', 'aria-hidden': 'true' });
  M.track = h('span', { class: 'tb-track', 'aria-hidden': 'true' }, [M.needle]);
  M.glass = h('div', { class: 'tb-glass' }, [M.plaque, h('div', { class: 'tb-mscale' }, [ticks, M.track])]);

  M.vol = h('div', { class: 'tb-knob tb-mknob', 'data-rr': 'volume', title: 'Volume (drag, wheel, arrows)' });
  M.playIc = icon('play');
  M.play = h('button', { type: 'button', class: 'tb-key tb-mkey tb-power', 'data-sfx': '', 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false' }, [M.playIc]);
  M.stop = h('button', { type: 'button', class: 'tb-key tb-mkey', 'data-sfx': '', 'data-rr': 'stop', 'aria-label': 'Stop', title: 'Stop' }, [icon('stop')]);
  M.mini = btn('tb-key tb-mkey', 'FULL', { 'data-rr': 'mini', 'aria-label': 'Restore full player', title: 'Restore full player' });
  on(M.play, 'click', () => powerOn(ctx));
  on(M.stop, 'click', () => eng.stop());
  on(M.mini, 'click', () => eng.window.toggleMini());
  const side = h('div', { class: 'tb-mside' }, [
    winButtons(ctx, on),
    h('div', { class: 'tb-mctl' }, [
      h('div', { class: 'tb-knobcol' }, [M.vol, h('span', { class: 'tb-cap', text: 'VOL' })]),
      h('div', { class: 'tb-mkeys' }, [M.play, M.stop, M.mini]),
    ]),
  ]);
  M.root = h('div', { class: 'tb tb-mini', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [M.glass, side]);
  return M;
}

/* ---------------------------------------------------------------- */
/* log card: tabs, filters, rows                                     */
/* ---------------------------------------------------------------- */

function items() {
  const st = S.ctx.store;
  switch (S.tab) {
    case 'faves': return st.favorites || [];
    case 'history': return st.history || [];
    case 'log': return st.songs || [];
    default: return search.stations || [];
  }
}

const EMPTY = {
  browse: 'Nothing logged here — try another search.',
  faves: 'No favourites yet — press the heart on a row.',
  history: 'Nothing played yet.',
  log: 'No song titles heard yet.',
};

function heart(st) {
  const on = isFav(st);
  const b = h('button', {
    type: 'button', class: 'tb-heart' + (on ? ' on' : ''), 'data-sfx': '',
    'aria-label': (on ? 'Remove from favourites: ' : 'Add to favourites: ') + (st.name || 'station'),
    'aria-pressed': on ? 'true' : 'false',
  }, [icon(on ? 'heart' : 'hollow')]);
  b.addEventListener('click', e => {
    e.stopPropagation();
    S.ctx.engine.toggleFavorite(st);
    afterFavChange();
  }, { signal: S.ctx.signal });
  return b;
}

function ccOf(st) {
  if (st.countrycode) return String(st.countrycode).toUpperCase();
  return st.country === 'CUSTOM' ? 'CUSTOM' : '';
}
function codecOf(st) {
  return [st.codec ? String(st.codec).toUpperCase() : '', Number(st.bitrate) > 0 ? st.bitrate + 'K' : '']
    .filter(Boolean).join(' ');
}

function row(st) {
  const name = st.name || '';
  const meta = [ccOf(st), codecOf(st)].filter(Boolean).join(' · ');
  return h('div', { class: 'tb-row', role: 'listitem', 'data-sfx': '', title: name }, [
    h('span', { class: 'tb-rname', dir: 'auto', text: name }),
    h('span', { class: 'tb-rmeta', dir: 'auto', text: meta, title: [st.country, codecOf(st)].filter(Boolean).join(' · ') }),
    heart(st),
  ]);
}

function logRow(rec) {
  const d = new Date(rec.at);
  const when = Number.isFinite(d.getTime()) ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : '--:--';
  return h('div', { class: 'tb-row tb-logrow', role: 'listitem', 'data-sfx': '', title: (rec.t || '') + ' — click to copy' }, [
    h('span', { class: 'tb-rtime', text: when }),
    h('span', { class: 'tb-rname', dir: 'auto', text: rec.t || '' }),
    h('span', { class: 'tb-rmeta', dir: 'auto', text: rec.s || '' }),
  ]);
}

function sigOf() {
  const it = items();
  const key = x => (x ? (S.tab === 'log' ? `${x.at}` : uuidOf(x)) : '');
  const st = S.ctx.engine.getState().search;
  return [S.tab, it.length, key(it[0]), key(it[it.length - 1]), S.tab === 'browse' ? st.status : ''].join('|');
}

function renderList(force) {
  if (!S.drawer || S.mini) return;
  const sig = sigOf();
  if (!force && sig === S.listSig) return;
  S.listSig = sig;
  const box = S.F.list;
  box.classList.toggle('tb-logmode', S.tab === 'log');
  const keep = force ? 0 : box.scrollTop;
  const n = S.list.render();
  if (!n) {
    const st = S.ctx.engine.getState().search;
    let hint = EMPTY[S.tab];
    if (S.tab === 'browse' && st.status === 'loading') hint = 'Looking up the world…';
    box.appendChild(h('div', { class: 'tb-empty', text: hint }));
  }
  box.scrollTop = keep;
  const g = S.ctx.engine.getState();
  S.list.refreshActive(S.ctx.store.current, g.transport === 'onair');
}

function selectTab(id) {
  S.tab = id;
  for (const [k, t] of Object.entries(S.F.tabs)) {
    t.setAttribute('aria-selected', k === id ? 'true' : 'false');
    t.tabIndex = k === id ? 0 : -1;
  }
  S.F.panel.setAttribute('aria-labelledby', `tb-tab-${id}`);
  S.F.list.setAttribute('aria-label', id === 'log' ? 'Heard song titles (click copies)' : 'Stations');
  renderList(true);
  paintDrawer(S.ctx.engine.getState());
}

function afterFavChange() {
  if (S.F && S.list) {
    for (const r of S.list.rows()) {
      const b = r.querySelector('.tb-heart');
      if (!b) continue;
      const on = S.ctx.store.favorites.some(f => uuidOf(f) === r.dataset.uuid);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      const ic = b.firstElementChild;
      if (ic) ic.className = `tb-ic tb-ic-${on ? 'heart' : 'hollow'}`;
    }
    if (S.tab === 'faves') renderList(false);
  }
  paint(S.ctx.engine.getState());
}

function fillFilters() {
  const lists = S.ctx.engine.search.getFilterLists();
  const fill = (sel, allText, opts, cur) => {
    if (sel._n === opts.length && sel._failed === lists.failed) return;
    sel._n = opts.length;
    sel._failed = lists.failed;
    sel.replaceChildren(new Option(lists.failed ? allText + ' (OFFLINE)' : allText, ''));
    for (const [v, t] of opts) sel.appendChild(new Option(t, v));
    sel.value = cur || '';
    if (sel.value !== (cur || '')) sel.value = '';
  };
  fill(S.F.filters.country, 'ALL COUNTRIES', lists.countries.map(c => [c.code, c.name]), search.country);
  fill(S.F.filters.tag, 'ALL GENRES', lists.tags.map(t => [t.name, t.name]), search.tag);
}

function paintDrawer(st) {
  const F = S.F;
  const s = st.search || {};
  F.more.hidden = !(S.tab === 'browse' && s.hasMore);
  let c = '';
  if (S.tab === 'browse') {
    if (s.status === 'loading') c = 'SEARCHING…';
    else if (s.status === 'emergency') c = `EMERGENCY LIST · ${s.count}`;
    else c = `${s.count}${s.hasMore ? '+' : ''} STATIONS`;
  } else if (S.tab === 'log') c = `${(S.ctx.store.songs || []).length} TITLES`;
  else c = `${items().length} STATIONS`;
  setText(F.count, c);
  setText(F.tabs.faves._count, String((S.ctx.store.favorites || []).length));
  fillFilters();
  renderList(false);
  if (S.list) S.list.refreshActive(S.ctx.store.current, st.transport === 'onair');
}

/* ---------------------------------------------------------------- */
/* paint                                                             */
/* ---------------------------------------------------------------- */

/* FAVES / WORLD ticks: rebuilt only when the band's list changes */
function paintBandTicks(b, list) {
  const B = S.F.bands[b];
  const sig = list.length + '|' + list.map(x => uuidOf(x)).join(',');
  if (sig === B.sig) return;
  B.sig = sig;
  const label = b === 'faves' ? 'Favourite' : 'World';
  const n = Math.max(1, list.length);
  const kids = list.map((st, i) => {
    const name = (st && st.name) || 'station';
    const x0 = snap2((i * TRACK_FULL) / n);
    const x1 = snap2(((i + 1) * TRACK_FULL) / n);
    const b = h('button', {
      type: 'button', class: 'tb-tick', 'data-sfx': '', 'data-i': i, tabindex: '-1',
      'aria-label': `${label} ${i + 1}: ${name}`, title: name,
    });
    b.style.left = `${x0}px`;
    b.style.width = `${Math.max(2, x1 - x0)}px`;
    return b;
  });
  B.ticks.replaceChildren(...kids);
  B.ticks.style.setProperty('--tb-n', String(Math.max(1, list.length)));
}

/* the needle sits on the active band's tick line for the dial index, in
   whole art pixels; a move glides there 2 px at a time (a jump under
   rr-still, on first show, or when the layout is detached) */
function needleAt(track, needle, index, count, width) {
  const on = count > 0 && index >= 0;
  const was = !needle.hidden;
  needle.hidden = !on;
  if (!on) return;
  track.style.setProperty('--tb-pos', String(index / count));
  const x = snap2((index * width) / count);
  glide(needle, x, was && needle.isConnected && !document.body.classList.contains('rr-still'));
}

function glide(needle, x, animate) {
  needle._to = x;
  if (needle._raf) { cancelAnimationFrame(needle._raf); needle._raf = 0; }
  const put = v => { needle._x = v; needle.style.left = `${v}px`; };
  if (!animate || needle._x === undefined || needle._x === x) { put(x); return; }
  const tick = () => {
    needle._raf = 0;
    if (!S || document.body.classList.contains('rr-still')) { put(needle._to); return; }
    const d = needle._to - needle._x;
    if (!d) return;
    const stepPx = Math.max(2, snap2(Math.abs(d) * 0.3));
    put(needle._x + Math.sign(d) * Math.min(Math.abs(d), stepPx));
    if (needle._x !== needle._to) needle._raf = requestAnimationFrame(tick);
  };
  needle._raf = requestAnimationFrame(tick);
}

function paintDial(st) {
  if (!S) return;
  const F = S.F;
  const d = dial.getDial();
  for (const b of ['faves', 'world']) paintBandTicks(b, dial.stations(b));
  for (const [b] of BAND_KEYS) {
    const on = d.band === b;
    F.bands[b].band.classList.toggle('on', on);
    setPressed(F.bandKeys[b], on);
  }
  /* the active band sets the needle's scale; the selected tick is marked */
  F.track.style.setProperty('--tb-band', String(BAND_KEYS.findIndex(x => x[0] === d.band)));
  needleAt(F.track, F.needle, d.index, d.count, TRACK_FULL);
  for (const b of ['presets', 'faves', 'world']) {
    for (const t of F.bands[b].ticks.children) t.classList.toggle('at', b === d.band && Number(t.dataset.i ?? t.dataset.slot) === d.index);
  }
  /* TUNING knob: index into the band, read out as the station name */
  const max = Math.max(0, d.count - 1);
  setAttr(F.tune, 'aria-valuemax', max);
  setAttr(F.tune, 'aria-valuenow', d.count ? d.index : 0);
  setAttr(F.tune, 'aria-valuetext', d.station ? d.station.name || 'station' : (d.count ? 'empty preset' : 'no stations on this band'));
  F.tune.style.setProperty('--knob-angle', (-135 + 270 * (max ? d.index / max : 0)).toFixed(2) + 'deg');
  F.tune.style.backgroundPosition = `${-frame16(d.count ? d.index : 0, max) * KNOB_PX}px 0`;

  /* plaque line 1: the station under the needle while it has not tuned yet */
  const s = st || S.ctx.engine.getState();
  const pendingName = d.pending && d.station ? d.station.name || '' : null;
  const name = pendingName !== null ? pendingName
    : s.station ? s.station.name || '' : (d.station ? d.station.name || '' : '');
  setText(F.station, name);
  F.station.title = name;
  F.station.classList.toggle('tb-idle', !s.station || pendingName !== null);
  F.glass.classList.toggle('tb-pending', !!d.pending);

  /* mini: the numbered preset band */
  const M = S.M;
  const mi = s.activePreset >= 0 ? s.activePreset : (d.band === 'presets' ? d.index : -1);
  needleAt(M.track, M.needle, mi, 8, TRACK_MINI);
  setText(M.station, name);
  M.station.title = name;
}

function paint(st) {
  if (!S) return;
  const F = S.F;
  const M = S.M;
  const song = songText(st);
  const word = statusWord(st);
  const latched = st.transport === 'onair' || st.transport === 'tuning';
  const cur = S.ctx.store.current;

  for (const root of [F.root, M.root]) {
    root.dataset.transport = st.transport;
    root.classList.toggle('has-station', !!st.station);
    root.classList.toggle('is-muted', !!st.muted);
  }
  setAttr(F.eye, 'aria-label', `Magic eye: ${(WORD[st.transport] || 'STANDBY').toLowerCase()}`);

  for (const X of [F, M]) {
    setText(X.song, song);
    X.song.title = song;
    X.song.classList.toggle('tb-nosong', song === NO_TITLE);
    setText(X.status, word);
    X.status.title = st.statusText || word;
    X.status.dataset.kind = st.notice ? 'notice' : st.transport;
    setPressed(X.play, latched);
    setAttr(X.play, 'aria-label', latched ? 'Pause' : 'Play');
  }
  setAttr(M.playIc, 'class', `tb-ic tb-ic-${latched ? 'pause' : 'play'}`);
  const meta = st.station ? [st.meta, st.localTime].filter(Boolean).join(' · ') : '';
  setText(F.meta, meta);
  F.meta.title = meta;

  /* chrome */
  setPressed(F.mute, !!st.muted);
  setPressed(F.pin, !!st.pinned);
  F.fav.disabled = !cur;
  const fav = !!cur && isFav(cur);
  setPressed(F.fav, fav);
  setAttr(F.fav, 'aria-label', fav ? 'Remove current station from favourites' : 'Add current station to favourites');
  const sl = st.sleep || {};
  setPressed(F.sleep, !!sl.active);
  setText(F.sleepMins, sl.active ? ' ' + String(Math.max(1, Math.ceil(sl.remaining / 60))) + 'm' : '');
  F.sleep.title = sl.active ? S.ctx.engine.sleep.fmtSleep(sl.remaining) : 'Sleep: click cycles 15/30/60, right-click sets minutes';
  setAttr(F.browse, 'aria-expanded', S.drawer ? 'true' : 'false');
  setPressed(F.browse, S.drawer);

  /* the PRESETS band (full: named ticks; mini: numbered ticks) */
  const presets = st.presets || [];
  F.presets.forEach((b, i) => {
    const p = presets[i];
    const full = p ? p.name || 'station' : '';
    b.classList.toggle('filled', !!p);
    b.classList.toggle('on', st.activePreset === i);
    setPressed(b, st.activePreset === i);
    setText(b._name, p ? tickName(full) : 'empty');
    setAttr(b, 'aria-label', p ? `Preset ${i + 1}: ${full}` : `Preset ${i + 1} (empty — right-click or hold to store)`);
    b.title = p ? `P${i + 1} ${full}` : `P${i + 1} empty — right-click or hold to store the current station`;
    const m = M.presets[i];
    m.classList.toggle('filled', !!p);
    m.classList.toggle('on', st.activePreset === i);
    setPressed(m, st.activePreset === i);
    setAttr(m, 'aria-label', p ? `Preset ${i + 1}: ${full}` : `Preset ${i + 1} (empty — right-click or hold to store)`);
    m.title = p ? `P${i + 1} ${full}` : `P${i + 1} empty`;
  });

  /* volume */
  if (S.volF) S.volF.set(st.volume);
  if (S.volM) S.volM.set(st.volume);
  const vf = frame16(st.volume, 100);
  F.vol.style.backgroundPosition = `${-vf * KNOB_PX}px 0`;
  M.vol.style.backgroundPosition = `${-vf * MKNOB_PX}px 0`;
  const vt = st.muted ? `${st.volume} (muted)` : String(st.volume);
  setAttr(F.vol, 'aria-valuetext', vt);
  setAttr(M.vol, 'aria-valuetext', vt);

  paintDial(st);
  if (S.drawer && !S.mini) paintDrawer(st);
}

/* a brief static flicker on the glass each time the needle lands */
function staticBurst() {
  if (!S) return;
  const g = S.mini ? S.M.glass : S.F.glass;
  g.classList.remove('tb-static');
  void g.offsetWidth;          // restart the animation
  g.classList.add('tb-static');
  clearTimeout(S.staticT);
  S.staticT = setTimeout(() => { if (S) g.classList.remove('tb-static'); }, STATIC_MS);
}

/* ---------------------------------------------------------------- */
/* the skin object                                                   */
/* ---------------------------------------------------------------- */

export default {
  id: 'timber',
  label: 'TIMBER',
  contract: 1,
  finishes: FINISHES,
  geometry: {
    full: { w: 900, h: 400, resize: 'none' },
    mini: { w: 400, h: 120 },
    drawer: { h: 280 },
    minFull: { w: 900, h: 400 },
  },

  mount(root, ctx) {
    const on = (el, type, fn, opts = {}) => el.addEventListener(type, fn, { ...opts, signal: ctx.signal });
    S = { ctx, root, drawer: false, mini: false, tab: 'browse', listSig: '', finish: null, staticT: 0 };
    root.classList.add('tb-host');
    S.F = buildFull(ctx, on);
    S.M = buildMini(ctx, on);
    S.volF = makeVolume(ctx, S.F.vol, on);
    S.volM = makeVolume(ctx, S.M.vol, on);
    S.list = ctx.ui.stationList(S.F.list, items, {
      layout: 'rows',
      row: (st, i) => {
        if (S.tab === 'log') {
          const r = logRow(st, i);
          r.dataset.uuid = 'log-' + i;
          return r;
        }
        return row(st, i);
      },
      onPlay: st => {
        if (S.tab !== 'log') { ctx.engine.play(st); return; }
        copyText(st.t || '').then(() => ctx.notice('SONG TITLE COPIED'), () => ctx.notice('COPY FAILED'));
      },
      onMenu: (e, st) => {
        if (S.tab === 'log') { e.preventDefault(); return; }
        ctx.ui.stationMenu(e, st);
      },
    });
    root.appendChild(S.F.root);

    /* ←/→ step the dial in the full layout (see the header comment) —
       only from inside the skin or with nothing focused (the page body);
       a SERVICE / picker panel or the station menu keeps its own keys */
    on(window, 'keydown', e => {
      if (!S || S.mini || e.defaultPrevented) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target;
      if (!(t === document.body || t === document.documentElement || !t || (t.nodeType === 1 && root.contains(t)))) return;
      const tag = t && t.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      e.preventDefault();
      dial.step(e.key === 'ArrowLeft' ? -1 : 1);
    });
    on(document, 'rr:dialtick', staticBurst);
    dial.onChange(() => paintDial(null), ctx.signal);
    // the host calls unmount() (S = null) BEFORE it aborts: keep this
    // mount's own state so its static timer is still cleared
    const mine = S;
    ctx.signal.addEventListener('abort', () => {
      clearTimeout(mine.staticT);
      mine.staticT = 0;
      for (const n of [mine.F.needle, mine.M.needle]) if (n._raf) { cancelAnimationFrame(n._raf); n._raf = 0; }
      dial.cancel();
    });
    ctx.engine.subscribe(paint, ctx.signal);
    paint(ctx.engine.getState());
  },

  unmount() { S = null; },

  setMini(on) {
    if (!S) return;
    S.mini = !!on;
    const want = S.mini ? S.M.root : S.F.root;
    if (want.parentNode !== S.root) S.root.replaceChildren(want);
    S.root.classList.toggle('tb-is-mini', S.mini);
    if (!S.mini && S.drawer) renderList(true);
    paint(S.ctx.engine.getState());
  },

  setDrawer(open) {
    if (!S) return;
    S.drawer = !!open;
    S.F.drawer.hidden = !S.drawer;
    S.F.root.classList.toggle('tb-open', S.drawer);
    if (S.drawer) {
      const lists = S.ctx.engine.search.getFilterLists();
      if (!lists.countries.length || lists.failed) {
        Promise.resolve(S.ctx.engine.search.loadFilters()).then(() => { if (S && S.drawer) fillFilters(); }, () => {});
      }
      renderList(true);
    }
    paint(S.ctx.engine.getState());
  },

  setFinish(id) {
    if (!S) return;
    S.finish = id;
    S.root.dataset.finish = id;
  },

  keyContext() {
    return { listFocused: !!(S && S.drawer && !S.mini), mini: !!(S && S.mini) };
  },

  keyActions: {
    cursorMove(d) { if (S && S.list && S.drawer && !S.mini) S.list.cursorMove(d); },
    cursorPlay() { if (S && S.list && S.drawer && !S.mini) S.list.cursorPlay(); },
  },
};
