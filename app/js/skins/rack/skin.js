/* skins/rack/skin.js — RACK, the modular player (skin-evolution T4.1,
   CONCEPTS §2, SKIN-CONTRACT v1). Original art in the genre of late-90s
   skinned players (FEASIBILITY §4): own layout, own CSS art, no third-party
   bitmaps or names.
   Full 440×596, resizable in height (min 420): the MAIN module is fixed, the
   STATIONS module (always visible, so no browse role) takes the rest and its
   list grows with the window. Mini = the 440×28 "shade" strip.
   Honest control map (CONCEPTS §1): the big digits are the time ON AIR this
   session (never a track time; --:--:-- off air); the rail where a position
   bar would sit is the P1–P8 preset selector (click tunes, right-click /
   long-press stores) — it never seeks; |< >| step presets; no EQ, balance,
   kHz or stereo — the chips show bitrate, codec and country.
   Rules: everything inside root; user content only through textContent;
   state from the snapshot; every listener on ctx.signal; motion only in
   frame() (the two spectrum canvases) and CSS animations gated on
   body:not(.rr-still).
   Only ONE layout (full or shade) is attached at a time, so every data-rr
   role exists once in the DOM. */

import { search, isFav, uuidOf } from '../../state.js';
import { copyText } from '../../ui/stationlist.js';

const WORD = { standby: 'STANDBY', tuning: 'TUNING', onair: 'ON AIR', nosignal: 'NO SIGNAL' };
const NO_TITLE = 'No song title received';
const TABS = [['browse', 'BROWSE'], ['faves', 'FAVES'], ['history', 'HISTORY'], ['log', 'LOG']];
const SORTS = [['clickcount', 'POPULAR'], ['votes', 'TOP VOTES'], ['name_asc', 'NAME A-Z'], ['name_desc', 'NAME Z-A']];
const RATES = [['', 'ANY KBPS'], ['64', '64K+'], ['96', '96K+'], ['128', '128K+'], ['192', '192K+']];
const LONG_PRESS = 600;
const SEARCH_DEBOUNCE = 300;
const WHEEL_STEP = 5;
const MARQ_PX_PER_S = 28;

/* the finish = a palette swap: 4 flat tones per material (outline, light,
   base, shadow) + the LED family (lit, text, dim, off, ghost). No gradients
   between them: skin.css lays them down as hard 2 px bands. */
const FINISHES = [
  {
    id: 'gunmetal',
    label: 'GUNMETAL',
    vars: {
      '--rk-out': '#0b0c0f', '--rk-mod': '#3a3f4b', '--rk-mod-hi': '#5c6476', '--rk-mod-lo': '#262a33', '--rk-mod-dk': '#1c1f26',
      '--rk-bar': '#4a5162', '--rk-bar-hi': '#6c7488', '--rk-bar-lo': '#30343f',
      '--rk-key': '#4b5161', '--rk-key-hi': '#737b8f', '--rk-key-lo': '#30343e', '--rk-key-side': '#16181d',
      '--rk-glass': '#05070a', '--rk-glass-hi': '#2a2e37', '--rk-well': '#14161b',
      '--rk-ink': '#e3e7f1', '--rk-ink-soft': '#b3bbcd',
      '--rk-led': '#b6ff3c', '--rk-led-text': '#8fd13a', '--rk-led-dim': '#76a034', '--rk-led-off': '#33461a', '--rk-led-ghost': '#18240c',
      '--rk-cur': '#1c3a8a',
    },
  },
  {
    id: 'amber',
    label: 'AMBER',
    vars: {
      '--rk-out': '#0d0b09', '--rk-mod': '#3f3933', '--rk-mod-hi': '#625a4f', '--rk-mod-lo': '#2a2621', '--rk-mod-dk': '#1f1b17',
      '--rk-bar': '#514940', '--rk-bar-hi': '#74695b', '--rk-bar-lo': '#352f29',
      '--rk-key': '#524a40', '--rk-key-hi': '#7a6f60', '--rk-key-lo': '#342f29', '--rk-key-side': '#191612',
      '--rk-glass': '#0a0705', '--rk-glass-hi': '#2e2822', '--rk-well': '#17130f',
      '--rk-ink': '#f1ebe2', '--rk-ink-soft': '#cbbfae',
      '--rk-led': '#ffb000', '--rk-led-text': '#f0a020', '--rk-led-dim': '#b88a2e', '--rk-led-off': '#4a3510', '--rk-led-ghost': '#241a08',
      '--rk-cur': '#6a3a08',
    },
  },
  {
    id: 'ice',
    label: 'ICE',
    vars: {
      '--rk-out': '#090c10', '--rk-mod': '#36404d', '--rk-mod-hi': '#5a6879', '--rk-mod-lo': '#242b35', '--rk-mod-dk': '#1a2028',
      '--rk-bar': '#465364', '--rk-bar-hi': '#6a7a8e', '--rk-bar-lo': '#2c3440',
      '--rk-key': '#465262', '--rk-key-hi': '#6e7d91', '--rk-key-lo': '#2c3440', '--rk-key-side': '#14181e',
      '--rk-glass': '#04070b', '--rk-glass-hi': '#262e38', '--rk-well': '#11161d',
      '--rk-ink': '#e6eef8', '--rk-ink-soft': '#b2c1d4',
      '--rk-led': '#7fe8ff', '--rk-led-text': '#6cd0ea', '--rk-led-dim': '#5aa0b4', '--rk-led-off': '#1c3a44', '--rk-led-ghost': '#0c1c22',
      '--rk-cur': '#1d4f7a',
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
/* pixel icon: one 2×2 cell + box-shadows in currentColor (skin.css .rk-ic-*) */
const ic = name => h('i', { class: 'rk-ic rk-ic-' + name, 'aria-hidden': 'true' });
/* an icon-only button: the name is its aria-label; data-icon names the glyph */
const ibtn = (cls, icon, attrs) => h('button', { type: 'button', class: cls, 'data-sfx': '', 'data-icon': icon, ...attrs }, [ic(icon)]);
function setIcon(b, name) {
  if (b.dataset.icon === name) return;
  b.dataset.icon = name;
  b.firstElementChild.className = 'rk-ic rk-ic-' + name;
}
/* the CLASSIC LCD treatment over a glass: scanlines + stepped sheen */
const sheen = () => h('span', { class: 'rk-sheen', 'aria-hidden': 'true' });

const pad2 = n => String(n).padStart(2, '0');
function fmtOnAir(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}`;
}

function songText(st) {
  if (st.song) return st.song;
  return st.station && st.transport === 'onair' ? NO_TITLE : '';
}

function stateWord(st) {
  if (st.statusKind === 'pause') return 'PAUSED';
  return WORD[st.transport] || 'STANDBY';
}

/* bitrate / codec / country chips; a missing field leaves no chip */
function chipsOf(s) {
  if (!s) return [];
  return [
    Number(s.bitrate) > 0 ? s.bitrate + 'K' : '',
    s.codec ? String(s.codec).toUpperCase() : '',
    s.countrycode ? String(s.countrycode).toUpperCase() : (s.country === 'CUSTOM' ? 'CUSTOM' : ''),
  ].filter(Boolean);
}

/* per-mount state (the skin object is a singleton; mount resets it) */
let S = null;

function setText(n, t) {
  const v = t == null ? '' : String(t);
  if (n.textContent !== v) n.textContent = v;
}
function setPressed(n, on) { n.setAttribute('aria-pressed', on ? 'true' : 'false'); }

/* ---------------------------------------------------------------- */
/* shared pieces                                                     */
/* ---------------------------------------------------------------- */

function winButtons(ctx, on, withMax) {
  const kids = [];
  const min = ibtn('rk-wb', 'min', { 'aria-label': 'Minimise window', title: 'Minimise' });
  on(min, 'click', () => ctx.engine.window.minimize());
  kids.push(min);
  if (withMax) {
    const max = ibtn('rk-wb', 'max', { 'aria-label': 'Maximise window', title: 'Maximise' });
    on(max, 'click', () => ctx.engine.window.toggleMaximize());
    kids.push(max);
  }
  const close = ibtn('rk-wb', 'x', { 'aria-label': 'Close window', title: 'Close' });
  on(close, 'click', () => ctx.engine.window.close());
  kids.push(close);
  return h('span', { class: 'rk-wins' }, kids);
}

/* a horizontal volume slider: role=slider, wheel ±5, drag/click along the
   track, arrows ±1, PageUp/PageDown ±10, Home/End. Touches nothing outside el. */
function makeSlider(ctx, el, on) {
  const eng = ctx.engine;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', 'Volume');
  el.setAttribute('aria-orientation', 'horizontal');
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', '100');
  el.tabIndex = 0;
  const set = v => eng.setVolume(Math.max(0, Math.min(100, Math.round(v))));
  const at = x => {
    const r = el.getBoundingClientRect();
    return r.width > 0 ? ((x - r.left) / r.width) * 100 : eng.getState().volume;
  };
  let drag = null;
  on(el, 'pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    drag = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic */ }
    el.focus({ preventScroll: true });
    set(at(e.clientX));
  });
  on(el, 'pointermove', e => { if (drag === e.pointerId) set(at(e.clientX)); });
  const end = e => {
    if (drag !== e.pointerId) return;
    drag = null;
    try { el.releasePointerCapture(e.pointerId); } catch { /* released */ }
  };
  on(el, 'pointerup', end);
  on(el, 'pointercancel', end);
  on(el, 'wheel', e => {
    if (!e.deltaY) return;
    e.preventDefault();
    e.stopPropagation();
    set(eng.getState().volume + (e.deltaY < 0 ? WHEEL_STEP : -WHEEL_STEP));
  }, { passive: false });
  on(el, 'keydown', e => {
    const v = eng.getState().volume;
    let n;
    switch (e.key) {
      case 'ArrowUp': case 'ArrowRight': n = v + 1; break;
      case 'ArrowDown': case 'ArrowLeft': n = v - 1; break;
      case 'PageUp': n = v + 10; break;
      case 'PageDown': n = v - 10; break;
      case 'Home': n = 0; break;
      case 'End': n = 100; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();   // the slider owns these keys while focused
    set(n);
  });
}

/* wheel anywhere on `area` = volume (the slider handles its own) */
function wheelVolume(ctx, area, on) {
  on(area, 'wheel', e => {
    if (!e.deltaY) return;
    e.preventDefault();
    ctx.engine.setVolume(ctx.engine.getState().volume + (e.deltaY < 0 ? WHEEL_STEP : -WHEEL_STEP));
  }, { passive: false });
}

/* click tunes; right-click or a 600 ms press stores the current station */
function wirePreset(b, i, eng, on) {
  let timer = 0;
  let fired = false;      // the long press stored: swallow the click that ends it
  let held = false;       // ...and the touch contextmenu of the same press
  const cancel = () => { clearTimeout(timer); timer = 0; };
  const store = () => {
    if (!eng.storePreset(i)) S.ctx.notice('TUNE A STATION FIRST');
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
    // only a pointer click (detail > 0) can be the end of the long press; a
    // keyboard click (detail 0) after a press that ended off the key tunes
    const swallow = fired && e.detail !== 0;
    fired = false;
    if (swallow) return;
    eng.tunePreset(i);
  });
  on(b, 'contextmenu', e => {
    e.preventDefault();
    cancel();
    if (held) { held = false; return; }   // this press already stored once
    store();
  });
  S.ctx.signal.addEventListener('abort', cancel);
}

/* a line that scrolls only while its text is wider than its window */
function tickerLine(cls, role) {
  const text = h('span', { class: 'rk-tx', dir: 'auto' });
  const line = h('div', { class: 'rk-line ' + cls, 'data-rr': role, dir: 'auto' }, [text]);
  return { line, text };
}

/* measured once per {text, width}: an unchanged line is left alone, so the
   running animation is not restarted by every snapshot paint (the sleep
   timer publishes each second). t.fit = null forces a re-measure (layout
   swap, late webfont). */
function fitMarquee(t) {
  const line = t.line;
  const text = t.text;
  const txt = text.textContent;
  const w = line.clientWidth;
  const c = t.fit;
  if (c && c.text === txt && c.w === w) return;
  // measure untransformed: the class is dropped only for a re-measure
  line.classList.remove('rk-marq');
  const over = txt && w ? line.scrollWidth - w : 0;
  t.fit = { text: txt, w, over };
  if (over > 1) {
    // a whole number of art pixels (2 CSS px), moved one art pixel per step
    const d = Math.ceil((over + 6) / 2) * 2;
    line.style.setProperty('--rk-marq-d', `${-d}px`);
    line.style.setProperty('--rk-marq-n', String(d / 2));
    line.style.setProperty('--rk-marq-t', `${Math.max(4, d / MARQ_PX_PER_S + 2).toFixed(1)}s`);
    line.classList.add('rk-marq');
  } else {
    line.style.removeProperty('--rk-marq-d');
    line.style.removeProperty('--rk-marq-n');
    line.style.removeProperty('--rk-marq-t');
  }
}
function refitMarquees() {
  for (const t of [S.F.tStation, S.F.tSong, S.M.tStation, S.M.tSong]) t.fit = null;
}

/* ---------------------------------------------------------------- */
/* MAIN module + STATIONS module                                      */
/* ---------------------------------------------------------------- */

function buildMain(ctx, on, E) {
  const eng = ctx.engine;

  /* title bar = drag region: brand plate, grip, one cluster of icon-only
     utility keys (named by aria-label + tooltip), window buttons */
  E.pin = ibtn('rk-tb-b', 'pin', { 'data-rr': 'pin', 'aria-label': 'Keep on top', 'aria-pressed': 'false', title: 'PIN · always on top' });
  E.mini = ibtn('rk-tb-b', 'shade', { 'data-rr': 'mini', 'aria-label': 'Shade (mini player)', title: 'SHADE · roll up into the mini strip' });
  E.service = ibtn('rk-tb-b', 'svc', { 'data-rr': 'service', 'aria-label': 'Service panel', title: 'SERVICE panel' });
  E.picker = ibtn('rk-tb-b', 'skin', { 'data-rr': 'picker', 'aria-label': 'Choose skin', title: 'SKIN · choose a device' });
  on(E.pin, 'click', () => eng.window.togglePinned());
  on(E.mini, 'click', () => eng.window.toggleMini());
  on(E.service, 'click', () => ctx.ui.openService());
  on(E.picker, 'click', () => ctx.ui.openPicker(E.picker));
  const bar = h('header', { class: 'rk-tb', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [
    h('span', { class: 'rk-grip rk-grip-s', 'aria-hidden': 'true', 'data-tauri-drag-region': '' }),
    h('span', { class: 'rk-brand', 'aria-hidden': 'true', 'data-tauri-drag-region': '' }, [
      h('b', { class: 'rk-brand-a', text: 'RADIO-TRON' }), h('b', { class: 'rk-brand-b', text: 'RACK' }),
    ]),
    h('span', { class: 'rk-grip', 'aria-hidden': 'true', 'data-tauri-drag-region': '' }),
    h('span', { class: 'rk-utils' }, [E.pin, E.mini, E.service, E.picker]),
    winButtons(ctx, on, true),
  ]);

  /* LED readout: state glyph, ON AIR FOR + the session timer as 7-segment
     pixel digits (unlit segments stay faintly visible), and the spectrum on
     its always-visible LED cell grid (canvas = art pixels, shown at 2x) */
  E.onair = h('span', { class: 'rk-time', role: 'timer', title: 'Time on air this session' });
  E.canvas = h('canvas', { class: 'rk-spec', width: '68', height: '14', 'aria-hidden': 'true' });
  const readout = h('div', { class: 'rk-glass rk-readout' }, [
    h('span', { class: 'rk-glyph', 'aria-hidden': 'true' }),
    h('span', { class: 'rk-cap', text: 'ON AIR FOR' }),
    E.onair,
    h('span', { class: 'rk-specwell', 'aria-hidden': 'true' }, [E.canvas]),
    sheen(),
  ]);

  /* ticker: station line, song line */
  E.tStation = tickerLine('rk-l1', 'station');
  E.tSong = tickerLine('rk-l2', 'song');
  E.station = E.tStation.line;
  E.song = E.tSong.line;
  const ticker = h('div', { class: 'rk-glass rk-ticker' }, [E.tStation.line, E.tSong.line, sheen()]);

  /* chips + status */
  E.meta = h('span', { class: 'rk-meta', 'data-rr': 'meta' });
  E.status = h('span', { class: 'rk-status', 'data-rr': 'status' });
  const facts = h('div', { class: 'rk-facts' }, [E.meta, E.status]);

  /* volume */
  E.volFill = h('i', { class: 'rk-vfill' });
  E.volThumb = h('i', { class: 'rk-vthumb' });
  E.vol = h('div', { class: 'rk-vol', 'data-rr': 'volume', title: 'Volume (drag, wheel, arrows)' }, [E.volFill, E.volThumb]);
  E.volVal = h('span', { class: 'rk-volval' });
  const vrow = h('div', { class: 'rk-row2' }, [h('span', { class: 'rk-lbl', text: 'VOL' }), E.vol, E.volVal]);

  /* station time / notice line */
  E.localTime = h('span', { class: 'rk-glass rk-chip rk-lt' });
  E.ltRow = h('span', { class: 'rk-ltrow' }, [h('span', { class: 'rk-lbl', text: 'STATION TIME' }), E.localTime]);
  E.msg = h('span', { class: 'rk-msg', 'aria-live': 'polite' });
  const trow = h('div', { class: 'rk-row2 rk-row3' }, [E.ltRow, E.msg]);

  const info = h('div', { class: 'rk-info' }, [ticker, facts, vrow, trow]);

  /* the preset rail (where a position bar would be: it selects, never seeks) */
  E.presets = [];
  const rail = h('div', { class: 'rk-rail', role: 'group', 'aria-label': 'Presets P1–P8' });
  for (let i = 0; i < 8; i++) {
    const b = h('button', { type: 'button', class: 'rk-pre', 'data-sfx': '', 'data-rr': 'preset', 'data-slot': i, text: 'P' + (i + 1) });
    wirePreset(b, i, eng, on);
    E.presets.push(b);
    rail.appendChild(b);
  }

  /* key row */
  const prev = ibtn('rk-k rk-ik', 'prev', { 'aria-label': 'Previous preset', title: 'Previous preset' });
  E.play = ibtn('rk-k rk-ik rk-play', 'play', { 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false', title: 'Play / pause' });
  E.stop = ibtn('rk-k rk-ik', 'stop', { 'data-rr': 'stop', 'aria-label': 'Stop', title: 'Stop' });
  const next = ibtn('rk-k rk-ik', 'next', { 'aria-label': 'Next preset', title: 'Next preset' });
  E.scan = btn('rk-k rk-gap', 'SCAN', { 'data-rr': 'scan', 'aria-label': 'Scan a random station', title: 'Random station (honours the filters)' });
  E.fav = ibtn('rk-k rk-ik rk-fav', 'heart', { 'data-rr': 'fav', 'aria-label': 'Add current station to favourites', 'aria-pressed': 'false' });
  E.mute = btn('rk-k', 'MUTE', { 'data-rr': 'mute', 'aria-label': 'Mute', 'aria-pressed': 'false' });
  E.sleepMins = h('span', { class: 'rk-zmin' });
  E.sleep = h('button', { type: 'button', class: 'rk-k rk-sleep', 'data-sfx': '', 'data-rr': 'sleep', 'aria-label': 'Sleep timer', 'aria-pressed': 'false', title: 'Sleep: click cycles 15/30/60, right-click sets minutes' },
    [h('span', { text: 'ZZZ' }), E.sleepMins]);
  on(prev, 'click', () => eng.stepPreset(-1));
  on(next, 'click', () => eng.stepPreset(1));
  on(E.play, 'click', () => eng.toggle());
  on(E.stop, 'click', () => eng.stop());
  on(E.scan, 'click', () => eng.scan());
  on(E.fav, 'click', () => {
    const cur = ctx.store.current;
    if (!cur) return;
    eng.toggleFavorite(cur);
    afterFavChange();
  });
  on(E.mute, 'click', () => eng.toggleMute());
  on(E.sleep, 'click', () => eng.sleep.cycle());
  on(E.sleep, 'contextmenu', e => { e.preventDefault(); ctx.ui.openSleep(e); });
  const keys = h('div', { class: 'rk-keys' }, [prev, E.play, E.stop, next, E.scan, E.fav, E.mute, E.sleep]);

  const body = h('div', { class: 'rk-mainbody' }, [h('div', { class: 'rk-grid' }, [readout, info]), rail, keys]);
  wheelVolume(ctx, body, on);
  return h('section', { class: 'rk-mod rk-main', 'aria-label': 'Player' }, [bar, body]);
}

function buildStations(ctx, on, E) {
  const eng = ctx.engine;
  E.tabs = {};
  /* the ARIA tab pattern: one tab selected (roving tabindex), each tab
     controls the one list panel; ←/→ Home/End move between the tabs and
     select (stopped here so the global ←/→ preset step never also fires) */
  const tablist = h('div', { class: 'rk-tabs', role: 'tablist', 'aria-label': 'Collections' });
  for (const [id, label] of TABS) {
    const count = h('span', { class: 'rk-tabn' });
    const sel = id === S.tab;
    const t = h('button', {
      type: 'button', class: 'rk-tab', role: 'tab', 'data-sfx': '', 'data-rr': 'tab', 'data-tab': id,
      id: `rk-tab-${id}`, 'aria-controls': 'rk-panel', 'aria-selected': sel ? 'true' : 'false', tabindex: sel ? '0' : '-1',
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
  const bar = h('header', { class: 'rk-tb rk-tb2', 'data-tauri-drag-region': '' }, [
    h('b', { class: 'rk-title', text: 'STATIONS', 'aria-hidden': 'true', 'data-tauri-drag-region': '' }),
    tablist,
    h('span', { class: 'rk-grip', 'aria-hidden': 'true', 'data-tauri-drag-region': '' }),
  ]);

  E.list = h('div', { class: 'rk-list', 'data-rr': 'list', role: 'list', 'aria-label': 'Stations', tabindex: '0' });
  on(E.list, 'keydown', e => {
    // Enter on the focused list plays the cursor row (the engine skips it on
    // a focused <button>, the hearts); ↑/↓ arrive through keyContext
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      if (S.list) S.list.cursorMove(e.key === 'Home' ? -1e6 : 1e6);
    }
  });

  E.filters = {};
  const mk = (name, label) => {
    const s = h('select', { class: 'rk-sel', 'data-rr': 'filter', 'data-filter': name, 'aria-label': label });
    on(s, 'change', () => {
      if (S.tab !== 'browse') selectTab('browse');
      eng.search.setFilter(name, s.value);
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
  E.filterRow = h('div', { class: 'rk-filters', id: null }, Object.values(E.filters));

  E.search = h('input', { type: 'search', class: 'rk-glass rk-q', 'data-rr': 'search', 'aria-label': 'Search stations', placeholder: 'SEARCH…', autocomplete: 'off', spellcheck: 'false' });
  E.search.value = search.query || '';
  let deb = 0;
  const flush = () => {
    clearTimeout(deb);
    deb = 0;
    if (S.tab !== 'browse') selectTab('browse');
    eng.search.setQuery(E.search.value);
  };
  on(E.search, 'input', () => {
    clearTimeout(deb);
    deb = setTimeout(flush, SEARCH_DEBOUNCE);
  });
  on(E.search, 'keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); flush(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); E.list.focus(); if (S.list) S.list.cursorMove(1); }
  });
  ctx.signal.addEventListener('abort', () => clearTimeout(deb));

  E.filterBtn = btn('rk-k rk-fbtn', 'FILTER', { 'aria-label': 'Show or hide the filters', 'aria-pressed': 'true', 'aria-expanded': 'true', title: 'Country, genre, sort and bitrate filters' });
  on(E.filterBtn, 'click', () => {
    S.filtersOpen = !S.filtersOpen;
    paintFilters();
  });
  E.more = btn('rk-k', 'MORE', { 'data-rr': 'more', 'aria-label': 'Load more stations' });
  on(E.more, 'click', () => eng.search.more());
  E.count = h('span', { class: 'rk-cnt', 'aria-live': 'polite' });
  const foot = h('div', { class: 'rk-foot' }, [E.search, E.filterBtn, E.more, E.count]);

  return h('section', { class: 'rk-mod rk-stations', 'aria-label': 'Stations' }, [
    bar,
    E.panel = h('div', { class: 'rk-listwell', id: 'rk-panel', role: 'tabpanel', 'aria-labelledby': `rk-tab-${S.tab}` }, [E.list]),
    E.filterRow,
    foot,
  ]);
}

function buildFull(ctx, on) {
  const E = {};
  const main = buildMain(ctx, on, E);
  const stations = buildStations(ctx, on, E);
  E.root = h('div', { class: 'rk rk-full' }, [h('div', { class: 'rk-col' }, [main, stations])]);
  return E;
}

/* ---------------------------------------------------------------- */
/* the shade (mini)                                                   */
/* ---------------------------------------------------------------- */

function buildShade(ctx, on) {
  const M = {};
  const eng = ctx.engine;
  M.play = ibtn('rk-k rk-sk rk-play', 'play', { 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false', title: 'Play / pause' });
  M.stop = ibtn('rk-k rk-sk', 'stop', { 'data-rr': 'stop', 'aria-label': 'Stop', title: 'Stop' });
  M.tStation = tickerLine('rk-sl1', 'station');
  M.tSong = tickerLine('rk-sl2', 'song');
  M.station = M.tStation.line;
  M.song = M.tSong.line;
  M.ticker = h('div', { class: 'rk-glass rk-stk', 'data-tauri-drag-region': '' }, [M.tStation.line, M.tSong.line, sheen()]);
  M.canvas = h('canvas', { class: 'rk-sspec', width: '24', height: '8', 'aria-hidden': 'true' });
  const spec = h('span', { class: 'rk-glass rk-sspecwell', 'aria-hidden': 'true', 'data-tauri-drag-region': '' }, [M.canvas, sheen()]);
  const prev = ibtn('rk-k rk-sk', 'prev', { 'aria-label': 'Previous preset', title: 'Previous preset' });
  const next = ibtn('rk-k rk-sk', 'next', { 'aria-label': 'Next preset', title: 'Next preset' });
  M.volFill = h('i', { class: 'rk-vfill' });
  M.volThumb = h('i', { class: 'rk-vthumb' });
  M.vol = h('div', { class: 'rk-vol rk-svol', 'data-rr': 'volume', title: 'Volume (wheel anywhere on the strip)' }, [M.volFill, M.volThumb]);
  M.mini = ibtn('rk-k rk-sk', 'unroll', { 'data-rr': 'mini', 'aria-label': 'Restore full player', title: 'Restore full player' });
  on(M.play, 'click', () => eng.toggle());
  on(M.stop, 'click', () => eng.stop());
  on(prev, 'click', () => eng.stepPreset(-1));
  on(next, 'click', () => eng.stepPreset(1));
  on(M.mini, 'click', () => eng.window.toggleMini());
  M.root = h('div', { class: 'rk rk-shade', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [
    M.play, M.stop, M.ticker, spec, prev, next, M.vol, M.mini, winButtons(ctx, on, false),
  ]);
  wheelVolume(ctx, M.root, on);
  return M;
}

/* ---------------------------------------------------------------- */
/* stations list                                                      */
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
  browse: 'NO STATIONS FOUND — TRY ANOTHER SEARCH',
  faves: 'NO FAVOURITES YET — PRESS THE HEART ON A ROW',
  history: 'NOTHING PLAYED YET',
  log: 'NO SONG TITLES LOGGED YET',
};

function heart(st) {
  const on = isFav(st);
  const b = h('button', {
    type: 'button', class: 'rk-heart' + (on ? ' on' : ''), 'data-sfx': '', tabindex: '-1',
    'aria-label': (on ? 'Remove from favourites: ' : 'Add to favourites: ') + (st.name || 'station'),
    'aria-pressed': on ? 'true' : 'false',
  }, [ic(on ? 'lheart' : 'lhearto')]);
  // the heart never takes focus: the list keeps it, so ↑/↓/Enter stay the list's
  b.addEventListener('mousedown', e => e.preventDefault(), { signal: S.ctx.signal });
  b.addEventListener('click', e => {
    e.stopPropagation();
    S.ctx.engine.toggleFavorite(st);
    afterFavChange();
  }, { signal: S.ctx.signal });
  return b;
}

function rowMeta(st) {
  return [st.codec ? String(st.codec).toUpperCase() : '', Number(st.bitrate) > 0 ? String(st.bitrate) : '',
    st.countrycode ? String(st.countrycode).toUpperCase() : (st.country === 'CUSTOM' ? 'CUSTOM' : '')]
    .filter(Boolean).join(' ');
}

function stationRow(st, i) {
  const name = st.name || '';
  const meta = rowMeta(st);
  return h('div', { class: 'rk-r', role: 'listitem', 'data-sfx': '', title: name }, [
    h('span', { class: 'rk-n' }, [h('span', { class: 'rk-nn', text: (i + 1) + '.' })]),
    h('span', { class: 'rk-nm', dir: 'auto', text: name }),
    h('span', { class: 'rk-mt', text: meta, title: [st.country, meta].filter(Boolean).join(' · ') || null }),
    heart(st),
  ]);
}

function logRow(rec, i) {
  const d = new Date(rec.at);
  const when = Number.isFinite(d.getTime()) ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : '--:--';
  const r = h('div', { class: 'rk-r rk-logr', role: 'listitem', 'data-sfx': '', title: (rec.t || '') + ' — click to copy' }, [
    h('span', { class: 'rk-n rk-when' }, [h('span', { class: 'rk-nn', text: when })]),
    h('span', { class: 'rk-nm', dir: 'auto', text: rec.t || '' }),
    h('span', { class: 'rk-mt rk-mt-s', dir: 'auto', text: rec.s || '' }),
  ]);
  r.dataset.uuid = 'log-' + i;
  return r;
}

function sigOf() {
  const it = items();
  const first = it[0];
  const last = it[it.length - 1];
  const key = x => (x ? (S.tab === 'log' ? `${x.at}` : uuidOf(x)) : '');
  const st = S.ctx.engine.getState().search;
  return [S.tab, it.length, key(first), key(last), S.tab === 'browse' ? st.status : ''].join('|');
}

function renderList(force) {
  if (!S || S.mini) return;
  const sig = sigOf();
  if (!force && sig === S.listSig) return;
  S.listSig = sig;
  const box = S.F.list;
  const keep = force ? 0 : box.scrollTop;
  const n = S.list.render();
  if (!n) {
    const st = S.ctx.engine.getState().search;
    let hint = EMPTY[S.tab];
    if (S.tab === 'browse' && st.status === 'loading') hint = 'SEARCHING…';
    box.appendChild(h('div', { class: 'rk-empty', text: hint }));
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
  S.F.panel.setAttribute('aria-labelledby', `rk-tab-${id}`);
  S.F.list.setAttribute('aria-label', id === 'log' ? 'Song log (click copies)' : 'Stations');
  renderList(true);
  paintStations(S.ctx.engine.getState());
}

function afterFavChange() {
  if (S.F && S.list) {
    for (const r of S.list.rows()) {
      const b = r.querySelector('.rk-heart');
      if (!b) continue;
      const on = S.ctx.store.favorites.some(f => uuidOf(f) === r.dataset.uuid);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.firstElementChild.className = 'rk-ic rk-ic-' + (on ? 'lheart' : 'lhearto');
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

function paintFilters() {
  const F = S.F;
  F.filterRow.hidden = !S.filtersOpen;
  setPressed(F.filterBtn, S.filtersOpen);
  F.filterBtn.setAttribute('aria-expanded', S.filtersOpen ? 'true' : 'false');
}

function paintStations(st) {
  const F = S.F;
  const s = st.search || {};
  F.more.hidden = !(S.tab === 'browse' && s.hasMore);
  let c = '';
  if (S.tab === 'browse') {
    if (s.status === 'loading') c = 'SEARCHING';
    else if (s.status === 'emergency') c = `EMERGENCY ${s.count}`;
    else c = `${s.count}${s.hasMore ? '+' : ''}`;
  } else if (S.tab === 'log') c = String((S.ctx.store.songs || []).length);
  else c = String(items().length);
  setText(F.count, c);
  F.count.title = S.tab === 'log' ? 'Song titles logged' : 'Stations in this list';
  setText(F.tabs.faves._count, String((S.ctx.store.favorites || []).length));
  fillFilters();
  renderList(false);
  if (S.list) S.list.refreshActive(S.ctx.store.current, st.transport === 'onair');
}

/* ---------------------------------------------------------------- */
/* paint                                                             */
/* ---------------------------------------------------------------- */

/* the session timer as 7-segment pixel digits: one cell per character
   (data-d picks the lit segments in skin.css; the character itself is the
   cell's text, so the element still reads 00:12:34 / --:--:--) */
function paintTimer() {
  if (!S) return;
  const since = S.ctx.engine.getState().onAirSince;
  const txt = since ? fmtOnAir(Date.now() - since) : '--:--:--';
  const box = S.F.onair;
  if (box.childElementCount !== txt.length) {
    box.replaceChildren(...[...txt].map(() => h('span', { class: 'rk-d' })));
  }
  [...txt].forEach((ch, i) => {
    const d = box.children[i];
    if (d.dataset.d !== ch) { d.dataset.d = ch; d.textContent = ch; }
  });
  box.classList.toggle('rk-live', !!since);
  const label = since ? 'On air for ' + txt : 'Off air';
  if (box.getAttribute('aria-label') !== label) box.setAttribute('aria-label', label);
}

function clearSpectra() {
  for (const cv of [S.F.canvas, S.M.canvas]) {
    const g = cv.getContext && cv.getContext('2d');
    if (g) g.clearRect(0, 0, cv.width, cv.height);
  }
  S.specLive = false;
}

/* the volume is an LED segment bar: a whole number of segments lit */
function paintVolume(X, st) {
  const v = Math.max(0, Math.min(100, Number(st.volume) || 0));
  X.vol.setAttribute('aria-valuenow', String(v));
  X.vol.setAttribute('aria-valuetext', st.muted ? `${v} (muted)` : String(v));
  X.vol.style.setProperty('--rk-v', String(v / 100));
  X.vol.style.setProperty('--rk-vn', String(Math.round((v / 100) * X.segs)));
  X.vol.classList.toggle('is-muted', !!st.muted);
}

function paint(st) {
  if (!S) return;
  const F = S.F;
  const M = S.M;
  const name = st.station ? st.station.name || '' : '';
  const song = songText(st);
  const word = stateWord(st);
  const latched = st.transport === 'onair' || st.transport === 'tuning';
  const cur = S.ctx.store.current;

  for (const root of [F.root, M.root]) {
    root.dataset.transport = st.transport;
    root.dataset.kind = st.statusKind === 'pause' ? 'pause' : st.transport;
    root.classList.toggle('has-station', !!st.station);
  }
  if (st.transport !== 'onair' && S.specLive) clearSpectra();

  /* readouts (both layouts) */
  const fullText = st.notice && st.notice.text ? `${word} — ${st.notice.text}` : (st.statusText || word);
  for (const X of [F, M]) {
    setText(X.tStation.text, name);
    X.station.title = name;
    setText(X.tSong.text, song);
    X.song.title = song;
    X.tSong.text.classList.toggle('rk-nosong', song === NO_TITLE);
    setPressed(X.play, latched);
    X.play.setAttribute('aria-label', latched ? 'Pause' : 'Play');
    setIcon(X.play, latched ? 'pause' : 'play');
    paintVolume(X, st);
  }
  if (!S.mini) { fitMarquee(F.tStation); fitMarquee(F.tSong); }
  else { fitMarquee(M.tStation); fitMarquee(M.tSong); }
  M.ticker.title = [name, song].filter(Boolean).join(' ♪ ') || word;

  setText(F.status, word);
  F.status.title = fullText;
  F.status.dataset.kind = st.statusKind === 'pause' ? 'pause' : st.transport;

  /* chips */
  const chips = chipsOf(st.station);
  const sig = chips.join('|');
  if (F.meta._sig !== sig) {
    F.meta._sig = sig;
    F.meta.replaceChildren(...chips.map(t => h('span', { class: 'rk-glass rk-chip', text: t })));
  }
  F.meta.title = st.station ? [st.meta, st.station.country].filter(Boolean).join(' · ') : '';
  F.meta.setAttribute('aria-label', chips.length ? 'Stream: ' + chips.join(' ') : 'Stream details');

  /* station time, or the transient notice in its place */
  const notice = st.notice && st.notice.text ? st.notice.text : '';
  setText(F.msg, notice);
  F.msg.title = notice;
  F.msg.hidden = !notice;
  F.ltRow.hidden = !!notice;
  setText(F.localTime, st.station && st.localTime ? st.localTime : '--:--');

  /* chrome */
  setPressed(F.pin, !!st.pinned);
  F.fav.disabled = !cur;
  const fav = !!cur && isFav(cur);
  setPressed(F.fav, fav);
  F.fav.setAttribute('aria-label', fav ? 'Remove current station from favourites' : 'Add current station to favourites');
  F.fav.title = fav ? 'Favourite (click to remove)' : 'Add to favourites';
  setPressed(F.mute, !!st.muted);
  const sl = st.sleep || {};
  setPressed(F.sleep, !!sl.active);
  setText(F.sleepMins, sl.active ? ' ' + String(Math.max(1, Math.ceil(sl.remaining / 60))) + 'm' : '');
  F.sleep.title = sl.active ? 'Sleep in ' + S.ctx.engine.sleep.fmtSleep(sl.remaining) : 'Sleep: click cycles 15/30/60, right-click sets minutes';
  setText(F.volVal, st.muted ? 'MUTED' : String(st.volume));

  /* rail */
  const presets = st.presets || [];
  F.presets.forEach((b, i) => {
    const p = presets[i];
    b.classList.toggle('filled', !!p);
    b.classList.toggle('on', st.activePreset === i);
    setPressed(b, st.activePreset === i);
    setText(b, p ? 'P' + (i + 1) : '--');
    b.setAttribute('aria-label', p ? `Preset ${i + 1}: ${p.name || 'station'}` : `Preset ${i + 1} (empty — right-click or hold to store)`);
    b.title = p ? `P${i + 1} · ${p.name || ''}` : `P${i + 1} empty — right-click or hold to store the current station`;
  });

  paintTimer();
  if (!S.mini) paintStations(st);
}

/* the spectrum colours follow the finish */
function readColours() {
  if (!S) return;
  const cs = getComputedStyle(S.root);
  S.col = {
    led: cs.getPropertyValue('--rk-led').trim() || '#b6ff3c',
    peak: cs.getPropertyValue('--rk-ink').trim() || '#e3e7f1',
  };
}

/* the spectrum on the LED cell grid. The canvas is in ART pixels (shown at
   2x, image-rendering: pixelated): columns of 3 lit + 1 dark, rows of 1 lit
   + 1 dark from the bottom, the same cells skin.css draws unlit behind it.
   Integer rects only and no smoothing, so a cell is either lit or not. */
function drawBars(cv, bins, n) {
  const g = cv.getContext && cv.getContext('2d');
  if (!g) return;
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, cv.width, cv.height);
  const bars = Math.floor(cv.width / 4);
  const segs = Math.floor(cv.height / 2);
  const use = Math.floor(n * 0.6);
  const per = Math.max(1, Math.floor(use / bars));
  for (let b = 0; b < bars; b++) {
    let m = 0;
    for (let k = 0; k < per; k++) m = Math.max(m, bins[b * per + k] || 0);
    const lit = Math.min(segs, Math.round((m / 255) * segs));
    for (let i = 0; i < lit; i++) {
      // the top cell of a tall column is the peak colour
      g.fillStyle = i === lit - 1 && lit > segs / 2 ? S.col.peak : S.col.led;
      g.fillRect(b * 4, cv.height - 1 - 2 * i, 3, 1);
    }
  }
}

/* ---------------------------------------------------------------- */
/* the skin object                                                   */
/* ---------------------------------------------------------------- */

export default {
  id: 'rack',
  label: 'RACK',
  contract: 1,
  finishes: FINISHES,
  geometry: {
    full: { w: 440, h: 596, resize: 'height' },
    mini: { w: 440, h: 28 },
    drawer: { h: 0 },
    minFull: { w: 440, h: 420 },
  },

  mount(root, ctx) {
    const on = (el, type, fn, opts = {}) => el.addEventListener(type, fn, { ...opts, signal: ctx.signal });
    S = { ctx, root, mini: false, tab: 'browse', listSig: '', finish: null, specLive: false, bins: null, filtersOpen: true, col: null, listScroll: 0 };
    root.classList.add('rk-host');
    S.F = buildFull(ctx, on);
    S.M = buildShade(ctx, on);
    S.F.segs = 30;   // volume LED segments: 180 / 6 px
    S.M.segs = 10;   //                       40 / 4 px
    makeSlider(ctx, S.F.vol, on);
    makeSlider(ctx, S.M.vol, on);
    S.list = ctx.ui.stationList(S.F.list, items, {
      layout: 'rows',
      row: (st, i) => (S.tab === 'log' ? logRow(st, i) : stationRow(st, i)),
      onPlay: st => {
        if (S.tab !== 'log') { ctx.engine.play(st); return; }
        copyText(st.t || '').then(() => ctx.notice('SONG TITLE COPIED'), () => ctx.notice('COPY FAILED'));
      },
      onMenu: (e, st) => {
        if (S.tab === 'log') { e.preventDefault(); return; }
        ctx.ui.stationMenu(e, st);
      },
    });
    // a row click focuses the list (it is tabindex=0), so ↑/↓ then move the cursor
    on(S.F.list, 'pointerdown', e => {
      if (e.button === 0 && !e.target.closest('button')) S.F.list.focus({ preventScroll: true });
    });
    root.appendChild(S.F.root);
    paintFilters();
    const lists = ctx.engine.search.getFilterLists();
    if (!lists.countries.length || lists.failed) {
      Promise.resolve(ctx.engine.search.loadFilters()).then(() => { if (S && S.ctx === ctx) fillFilters(); }, () => {});
    }
    ctx.engine.subscribe(paint, ctx.signal);
    const iv = setInterval(paintTimer, 1000);
    ctx.signal.addEventListener('abort', () => clearInterval(iv));
    // a webfont arriving late changes text widths: re-check the marquees
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => { if (S && S.ctx === ctx) { refitMarquees(); paint(ctx.engine.getState()); } }, () => {});
    }
    renderList(true);
    paint(ctx.engine.getState());
  },

  unmount() { S = null; },

  /* the readout's (or the shade's) spectrum: the only per-frame work */
  frame(t, analyser) {
    if (!S) return;
    const cv = S.mini ? S.M.canvas : S.F.canvas;
    let n = 0;
    try { n = analyser.bins() || 0; } catch { n = 0; }
    if (!n) { if (S.specLive) clearSpectra(); return; }
    if (!S.bins || S.bins.length !== n) S.bins = new Uint8Array(n);
    let ok = false;
    try { ok = analyser.read(S.bins); } catch { ok = false; }
    if (!ok) { if (S.specLive) clearSpectra(); return; }
    if (!S.col) readColours();
    S.specLive = true;
    drawBars(cv, S.bins, n);
  },

  setMini(on) {
    if (!S) return;
    const was = S.mini;
    S.mini = !!on;
    // detaching the full layout loses the list's scroll: keep it for restore
    if (S.mini && !was) S.listScroll = S.F.list.scrollTop;
    const want = S.mini ? S.M.root : S.F.root;
    if (want.parentNode !== S.root) S.root.replaceChildren(want);
    S.root.classList.toggle('rk-is-mini', S.mini);
    clearSpectra();
    refitMarquees();
    if (!S.mini && was) {
      renderList(false);   // re-renders only if the list changed while shaded
      S.F.list.scrollTop = S.listScroll || 0;
    }
    paint(S.ctx.engine.getState());
  },

  setDrawer() { /* the station list is always visible: no drawer */ },

  setFinish(id) {
    if (!S) return;
    S.finish = id;
    S.root.dataset.finish = id;
    readColours();
  },

  /* ↑/↓ drive the list cursor while focus is inside the STATIONS list
     (a row click focuses it); otherwise they are volume (CONCEPTS §0.4) */
  keyContext() {
    const listFocused = !!(S && !S.mini && S.F.list.contains(document.activeElement));
    return { listFocused, mini: !!(S && S.mini) };
  },

  keyActions: {
    cursorMove(d) { if (S && S.list && !S.mini) S.list.cursorMove(d); },
    cursorPlay() { if (S && S.list && !S.mini) S.list.cursorPlay(); },
  },
};
