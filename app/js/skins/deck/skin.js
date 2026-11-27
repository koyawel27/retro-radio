/* skins/deck/skin.js — DECK, the cassette boombox redrawn as PIXEL ART
   (skin-evolution T2.5 behaviour and roles, CONCEPTS §5; pixel redraw).
   Art grid: 1 art pixel = 2 CSS px (the 880x420 device is a 440x210 canvas).
   Round parts are sprites from sprites/gen-sprites.mjs shown at 2x with
   image-rendering: pixelated; everything else is flat CSS on the 2 px grid
   (stepped corners via clip-path, bevels as hard 2 px bands, no blur).
   Moving parts are STEPPED: reels are an 8-frame sprite (CSS steps(8)), the
   VU needles pick one of 9 frames and the cones one of 3 sizes from the
   analyser level in frame(), and the volume knob shows one of 16 indicator
   frames chosen from the volume (ui.knob's --knob-angle is ignored).
   Honest control map (CONCEPTS §1): reels turn only while on air and both
   spools never change size; the door counter is the ON AIR session timer,
   never a tape position; TAPE keys step presets (no REW/FF/REC); both VU
   faces show the same mono analyser level.
   Rules: everything inside root; user content only through textContent;
   state from the snapshot; every listener on ctx.signal; motion only in
   frame() (data attributes) and CSS animations gated on body:not(.rr-still).
   Only ONE layout (full or mini) is attached at a time, so every data-rr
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

/* palette swaps: 4 flat tones per material (hi / base / lo / dk) + outline */
const FINISHES = [
  {
    id: 'silver',
    label: 'SILVER',
    vars: {
      '--dk-out': '#16171b',
      '--dk-body-hi': '#eef0f3', '--dk-body': '#c6cad1', '--dk-body-lo': '#a2a7b0', '--dk-body-dk': '#7e838d',
      '--dk-ink': '#17181c', '--dk-ink-soft': '#2c2f36',
      '--dk-key-hi': '#ffffff', '--dk-key': '#dde0e5', '--dk-key-lo': '#aeb2ba', '--dk-key-side': '#5c6069',
      '--dk-key-ink': '#17181b',
      '--dk-play-hi': '#ffe7a6', '--dk-play': '#ffc44a', '--dk-play-lo': '#d0901c', '--dk-play-side': '#7a4e08', '--dk-play-ink': '#17181b',
      '--dk-grille': '#1d1e22', '--dk-mesh': '#383a41', '--dk-mesh-hi': '#4c4f57',
      '--dk-cap': '#dde0e5', '--dk-accent': '#d4301f',
    },
  },
  {
    id: 'black',
    label: 'BLACK',
    vars: {
      '--dk-out': '#030304',
      '--dk-body-hi': '#545964', '--dk-body': '#2e3036', '--dk-body-lo': '#222428', '--dk-body-dk': '#18191c',
      '--dk-ink': '#eef0f3', '--dk-ink-soft': '#c9ccd2',
      '--dk-key-hi': '#6a6f7a', '--dk-key': '#43464e', '--dk-key-lo': '#2c2e34', '--dk-key-side': '#0e0f11',
      '--dk-key-ink': '#f4f5f7',
      '--dk-play-hi': '#ffe7a6', '--dk-play': '#ffc44a', '--dk-play-lo': '#d0901c', '--dk-play-side': '#5a3804', '--dk-play-ink': '#17181b',
      '--dk-grille': '#101114', '--dk-mesh': '#2a2c31', '--dk-mesh-hi': '#3a3d44',
      '--dk-cap': '#dde0e5', '--dk-accent': '#ff5a46',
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
/* pixel icon (box-shadow pixel art in currentColor, skin.css .dk-ic-*) */
const ic = name => h('i', { class: 'dk-ic dk-ic-' + name, 'aria-hidden': 'true' });
/* a button with a pixel icon and an optional caption */
const ibtn = (cls, icon, label, attrs = {}) => h('button', { type: 'button', class: cls, 'data-sfx': '', ...attrs },
  [ic(icon), label ? h('span', { class: 'dk-cap', text: label }) : null]);

const pad2 = n => String(n).padStart(2, '0');
function fmtOnAir(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor(s / 60) % 60)}:${pad2(s % 60)}`;
}

/* codec · bitrate · country for a label/spine; missing parts leave no separator */
function labelMeta(st) {
  if (!st) return '';
  return [
    st.codec ? String(st.codec).toUpperCase() : '',
    Number(st.bitrate) > 0 ? String(st.bitrate) : '',
    st.countrycode ? String(st.countrycode).toUpperCase() : '',
  ].filter(Boolean).join(' · ');
}

function songText(st) {
  if (st.song) return st.song;
  return st.station && st.transport === 'onair' ? NO_TITLE : '';
}

function statusWord(st) {
  if (st.notice && st.notice.text) return st.notice.text;
  if (st.statusKind === 'pause') return 'PAUSED';
  return WORD[st.transport] || 'STANDBY';
}

/* per-mount state (the skin object is a singleton; mount resets it) */
let S = null;

/* stepped motion: 9 VU needle frames, 3 cone sizes, 16 knob positions */
const VU_FRAMES = 9;
const vuFrame = l => Math.max(0, Math.min(VU_FRAMES - 1, Math.round(l * (VU_FRAMES - 1))));
const coneFrame = l => (l < 0.34 ? 0 : l < 0.67 ? 1 : 2);
const knobFrame = v => Math.max(0, Math.min(15, Math.round((Number(v) || 0) * 15 / 100)));

/* the level drives data attributes only when a frame changes (cheap) */
function setLevel(l) {
  S.lvl = l;
  const vu = String(vuFrame(l));
  const cone = String(coneFrame(l));
  const r = S.F.root;
  if (r.dataset.vu !== vu) r.dataset.vu = vu;
  if (r.dataset.cone !== cone) r.dataset.cone = cone;
  /* the quantised level (VU frame / 8) stays readable as --dk-lvl */
  const q = String(Number(vu) / (VU_FRAMES - 1));
  if (r.style.getPropertyValue('--dk-lvl') !== q) r.style.setProperty('--dk-lvl', q);
}

function setText(n, t) {
  const v = t == null ? '' : String(t);
  if (n.textContent !== v) n.textContent = v;
}
function setPressed(n, on) { n.setAttribute('aria-pressed', on ? 'true' : 'false'); }

/* ---------------------------------------------------------------- */
/* build                                                             */
/* ---------------------------------------------------------------- */

function winButtons(ctx, on) {
  const min = ibtn('dk-chip dk-winbtn', 'min', '', { 'aria-label': 'Minimise window', title: 'Minimise' });
  const close = ibtn('dk-chip dk-winbtn', 'x', '', { 'aria-label': 'Close window', title: 'Close' });
  on(min, 'click', () => ctx.engine.window.minimize());
  on(close, 'click', () => ctx.engine.window.close());
  return h('span', { class: 'dk-wins' }, [min, close]);
}

function reels() {
  return h('div', { class: 'dk-win', 'aria-hidden': 'true' }, [
    h('span', { class: 'dk-reel' }), h('span', { class: 'dk-tapebar' }), h('span', { class: 'dk-reel' }),
  ]);
}

function buildFull(ctx, on) {
  const E = {};
  const eng = ctx.engine;

  /* top edge: drag region + chrome */
  E.picker = btn('dk-chip', 'SKIN', { 'data-rr': 'picker', 'aria-label': 'Choose skin', title: 'Skin picker' });
  E.service = btn('dk-chip', 'SERVICE', { 'data-rr': 'service', 'aria-label': 'Service panel', title: 'SERVICE panel' });
  E.pin = btn('dk-chip', 'PIN', { 'data-rr': 'pin', 'aria-label': 'Keep on top', 'aria-pressed': 'false', title: 'Always on top' });
  E.mini = btn('dk-chip', 'MINI', { 'data-rr': 'mini', 'aria-label': 'Mini player', title: 'Pocket player (mini)' });
  on(E.picker, 'click', () => ctx.ui.openPicker(E.picker));
  on(E.service, 'click', () => ctx.ui.openService());
  on(E.pin, 'click', () => eng.window.togglePinned());
  on(E.mini, 'click', () => eng.window.toggleMini());
  const top = h('header', { class: 'dk-top', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [
    h('span', { class: 'dk-brand', 'aria-hidden': 'true' }, [
      h('span', { class: 'dk-brand-a', text: 'RADIO-TRON' }), h('span', { class: 'dk-brand-b', text: 'DECK 3000' }),
    ]),
    h('span', { class: 'dk-topbtns' }, [E.picker, E.service, E.pin, E.mini, winButtons(ctx, on)]),
  ]);

  /* left speaker: cone + FAV / SLEEP plate */
  E.fav = ibtn('dk-chip dk-fav', 'heart', 'FAV', { 'data-rr': 'fav', 'aria-label': 'Favourite current station', 'aria-pressed': 'false' });
  E.sleepMins = h('span', { class: 'dk-sleepmins' });
  E.sleep = h('button', { type: 'button', class: 'dk-chip dk-sleep', 'data-sfx': '', 'data-rr': 'sleep', 'aria-label': 'Sleep timer', 'aria-pressed': 'false', title: 'Sleep: click cycles 15/30/60, right-click sets minutes' },
    [h('span', { text: 'SLEEP' }), E.sleepMins]);
  on(E.fav, 'click', () => {
    const cur = ctx.store.current;
    if (!cur) return;
    eng.toggleFavorite(cur);
    afterFavChange();
  });
  on(E.sleep, 'click', () => eng.sleep.cycle());
  on(E.sleep, 'contextmenu', e => { e.preventDefault(); ctx.ui.openSleep(e); });
  const spkL = h('section', { class: 'dk-spk dk-spk-l' }, [
    h('div', { class: 'dk-cone dk-cone-l', 'aria-hidden': 'true' }),
    h('div', { class: 'dk-plate' }, [E.fav, E.sleep]),
  ]);

  /* tuner strip */
  E.station = h('div', { class: 'dk-station', 'data-rr': 'station', dir: 'auto' });
  E.song = h('div', { class: 'dk-song', 'data-rr': 'song', dir: 'auto' });
  E.status = h('span', { class: 'dk-status', 'data-rr': 'status' });
  E.meta = h('span', { class: 'dk-meta', 'data-rr': 'meta' });
  const vu = h('div', { class: 'dk-vu', 'aria-hidden': 'true' }, [
    h('div', { class: 'dk-vuface' }),
    h('div', { class: 'dk-vuface' }),
  ]);
  const tuner = h('div', { class: 'dk-tuner dk-lcd' }, [
    h('i', { class: 'dk-sheen', 'aria-hidden': 'true' }),
    h('div', { class: 'dk-t' }, [E.station, E.song, h('div', { class: 'dk-line' }, [E.status, E.meta])]),
    vu,
  ]);

  /* cassette door */
  E.onair = h('span', { class: 'dk-time' });
  E.jlName = h('div', { class: 'dk-jl-name', dir: 'auto' });
  E.jlSlot = h('span', { class: 'dk-jl-slot' });
  E.jlMeta = h('span', { class: 'dk-jl-meta' });
  const door = h('div', { class: 'dk-door' }, [
    h('div', { class: 'dk-counter dk-lcd', title: 'Time on air this session' }, [
      h('span', { class: 'dk-counter-cap', text: 'ON AIR' }), E.onair, h('i', { class: 'dk-sheen', 'aria-hidden': 'true' }),
    ]),
    h('div', { class: 'dk-vent', 'aria-hidden': 'true' }),
    h('div', { class: 'dk-tape' }, [
      h('div', { class: 'dk-jl' }, [E.jlName, h('div', { class: 'dk-jl-foot' }, [E.jlSlot, E.jlMeta])]),
      reels(),
      h('div', { class: 'dk-scr', 'aria-hidden': 'true' }),
    ]),
  ]);

  /* preset slots: a row of tape-counter buttons */
  E.presets = [];
  const presetRow = h('div', { class: 'dk-presets', role: 'group', 'aria-label': 'Presets' });
  for (let i = 0; i < 8; i++) {
    const b = h('button', { type: 'button', class: 'dk-preset', 'data-sfx': '', 'data-rr': 'preset', 'data-slot': i },
      [h('i', { class: 'dk-preset-band', 'aria-hidden': 'true' }), h('span', { text: 'P' + (i + 1) })]);
    wirePreset(b, i, eng, on);
    E.presets.push(b);
    presetRow.appendChild(b);
  }

  /* piano keys */
  E.play = ibtn('dk-key dk-play', 'playpause', 'PLAY', { 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false' });
  E.stop = ibtn('dk-key', 'stop', 'STOP', { 'data-rr': 'stop', 'aria-label': 'Stop' });
  E.mute = ibtn('dk-key', 'mute', 'MUTE', { 'data-rr': 'mute', 'aria-label': 'Mute', 'aria-pressed': 'false' });
  const prev = ibtn('dk-key dk-prev', 'prev', 'TAPE', { 'aria-label': 'Previous preset', title: 'Previous preset' });
  const next = ibtn('dk-key dk-next', 'next', 'TAPE', { 'aria-label': 'Next preset', title: 'Next preset' });
  E.scan = ibtn('dk-key', 'scan', 'SCAN', { 'data-rr': 'scan', 'aria-label': 'Scan a random station' });
  E.shelf = ibtn('dk-key', 'eject', 'SHELF', { 'data-rr': 'browse', 'aria-label': 'Tape shelf (browse stations)', 'aria-expanded': 'false' });
  on(E.play, 'click', () => eng.toggle());
  on(E.stop, 'click', () => eng.stop());
  on(E.mute, 'click', () => eng.toggleMute());
  on(prev, 'click', () => eng.stepPreset(-1));
  on(next, 'click', () => eng.stepPreset(1));
  on(E.scan, 'click', () => eng.scan());
  on(E.shelf, 'click', () => ctx.setDrawer(!S.drawer));
  const keys = h('div', { class: 'dk-keys' }, [E.play, E.stop, E.mute, prev, next, E.scan, E.shelf]);

  /* right speaker: cone + VOLUME knob */
  E.knob = h('div', { class: 'dk-knob', 'data-rr': 'volume', title: 'Volume (drag, wheel, arrows)' });
  E.volVal = h('div', { class: 'dk-volval' });
  const spkR = h('section', { class: 'dk-spk dk-spk-r' }, [
    h('div', { class: 'dk-cone dk-cone-r', 'aria-hidden': 'true' }),
    h('div', { class: 'dk-volwrap' }, [E.knob, h('div', { class: 'dk-volcap', text: 'VOLUME' }), E.volVal]),
  ]);

  const main = h('div', { class: 'dk-main' }, [
    spkL,
    h('div', { class: 'dk-mid' }, [tuner, door, presetRow, keys]),
    spkR,
  ]);

  const device = h('div', { class: 'dk-device' }, [top, main]);
  const drawer = buildDrawer(ctx, on, E);
  E.root = h('div', { class: 'dk dk-full' }, [device, drawer]);
  return E;
}

function buildDrawer(ctx, on, E) {
  const eng = ctx.engine;
  E.tabs = {};
  /* the ARIA tab pattern: one tab selected (roving tabindex), each tab
     controls the one list panel; ←/→ Home/End move between the tabs and
     select (stopped here so the global ←/→ preset step never also fires) */
  const tablist = h('div', { class: 'dk-tabs', role: 'tablist', 'aria-label': 'Collections' });
  for (const [id, label] of TABS) {
    const count = h('span', { class: 'dk-tabcount' });
    const sel = id === S.tab;
    const t = h('button', {
      type: 'button', class: 'dk-tab', role: 'tab', 'data-sfx': '', 'data-rr': 'tab', 'data-tab': id,
      id: `dk-tab-${id}`, 'aria-controls': 'dk-panel', 'aria-selected': sel ? 'true' : 'false', tabindex: sel ? '0' : '-1',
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
  E.search = h('input', { type: 'search', class: 'dk-search', 'data-rr': 'search', 'aria-label': 'Search stations', placeholder: 'SEARCH...', autocomplete: 'off', spellcheck: 'false' });
  E.search.value = search.query || '';
  let deb = 0;
  on(E.search, 'input', () => {
    clearTimeout(deb);
    deb = setTimeout(() => {
      if (S.tab !== 'browse') selectTab('browse');
      eng.search.setQuery(E.search.value);
    }, SEARCH_DEBOUNCE);
  });
  ctx.signal.addEventListener('abort', () => clearTimeout(deb));

  E.filters = {};
  const mk = (name, label) => {
    const s = h('select', { class: 'dk-filter', 'data-rr': 'filter', 'data-filter': name, 'aria-label': label });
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

  E.count = h('span', { class: 'dk-count', 'aria-live': 'polite' });
  E.more = btn('dk-chip dk-more', 'MORE', { 'data-rr': 'more', 'aria-label': 'Load more stations' });
  on(E.more, 'click', () => eng.search.more());

  E.list = h('div', { class: 'dk-list', 'data-rr': 'list', role: 'list', 'aria-label': 'Stations' });
  // the tab panel wraps the list without a box of its own (display: contents)
  E.panel = h('div', { class: 'dk-panel', id: 'dk-panel', role: 'tabpanel', 'aria-labelledby': `dk-tab-${S.tab}` }, [E.list]);
  E.drawer = h('section', { class: 'dk-drawer', 'aria-label': 'Tape shelf', hidden: true }, [
    h('div', { class: 'dk-bar' }, [tablist, E.search, E.count, E.more]),
    h('div', { class: 'dk-bar2' }, Object.values(E.filters)),
    E.panel,
  ]);
  return E.drawer;
}

function buildMini(ctx, on) {
  const M = {};
  const eng = ctx.engine;
  M.status = h('span', { class: 'dk-mstatus', 'data-rr': 'status' });
  const door = h('div', { class: 'dk-mdoor', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [reels(), M.status]);
  M.station = h('div', { class: 'dk-station', 'data-rr': 'station', dir: 'auto' });
  M.song = h('div', { class: 'dk-song', 'data-rr': 'song', dir: 'auto' });
  M.play = ibtn('dk-key dk-play', 'playpause', '', { 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false', title: 'Play / pause' });
  M.stop = ibtn('dk-key', 'stop', '', { 'data-rr': 'stop', 'aria-label': 'Stop', title: 'Stop' });
  const prev = ibtn('dk-key', 'prev', '', { 'aria-label': 'Previous preset', title: 'Previous preset' });
  const next = ibtn('dk-key', 'next', '', { 'aria-label': 'Next preset', title: 'Next preset' });
  M.mute = ibtn('dk-key dk-mmute', 'mute', '', { 'data-rr': 'mute', 'aria-label': 'Mute', 'aria-pressed': 'false' });
  M.knob = h('div', { class: 'dk-knob dk-mknob', 'data-rr': 'volume', title: 'Volume (drag, wheel, arrows)' });
  M.mini = btn('dk-key dk-mrestore', 'FULL', { 'data-rr': 'mini', 'aria-label': 'Restore full player', title: 'Restore full player' });
  on(M.play, 'click', () => eng.toggle());
  on(M.stop, 'click', () => eng.stop());
  on(prev, 'click', () => eng.stepPreset(-1));
  on(next, 'click', () => eng.stepPreset(1));
  on(M.mute, 'click', () => eng.toggleMute());
  on(M.mini, 'click', () => eng.window.toggleMini());
  M.root = h('div', { class: 'dk dk-mini' }, [
    door,
    h('div', { class: 'dk-mright' }, [
      h('div', { class: 'dk-mdisp dk-lcd' }, [M.station, M.song, h('i', { class: 'dk-sheen', 'aria-hidden': 'true' })]),
      h('div', { class: 'dk-mkeys' }, [M.play, M.stop, prev, next, M.mute, M.knob, M.mini]),
    ]),
    winButtons(ctx, on),
  ]);
  // wheel anywhere on the pocket player = volume (the knob handles its own)
  on(M.root, 'wheel', e => {
    if (!e.deltaY || M.knob.contains(e.target)) return;
    e.preventDefault();
    eng.setVolume(eng.getState().volume + (e.deltaY < 0 ? 5 : -5));
  }, { passive: false });
  return M;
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
    // only a pointer click (detail >= 1) ends the long press; a keyboard
    // click (detail 0) after a press that left the button still tunes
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

/* the shared rotary knob; the wheel is taken first (±5 like CLASSIC's fader)
   so one notch = one CLASSIC notch, drag/keys stay the knob's own */
function makeKnob(ctx, el, on) {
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

/* ---------------------------------------------------------------- */
/* drawer: tabs, filters, list                                       */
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
  browse: 'NO STATIONS ON THIS SHELF - TRY ANOTHER SEARCH',
  faves: 'NO FAVOURITE TAPES YET - PRESS THE HEART ON A SPINE',
  history: 'NOTHING PLAYED YET',
  log: 'NO SONG TITLES LOGGED YET',
};

function heart(st) {
  const on = isFav(st);
  const b = h('button', {
    type: 'button', class: 'dk-heart' + (on ? ' on' : ''), 'data-sfx': '',
    'aria-label': (on ? 'Remove from favourites: ' : 'Add to favourites: ') + (st.name || 'station'),
    'aria-pressed': on ? 'true' : 'false',
  }, [ic('heart')]);
  b.addEventListener('click', e => {
    e.stopPropagation();
    S.ctx.engine.toggleFavorite(st);
    afterFavChange();
  }, { signal: S.ctx.signal });
  return b;
}

function spine(st) {
  const c = S.ctx.ui.hashColor(uuidOf(st));
  const name = st.name || '';
  const cc = st.countrycode ? String(st.countrycode).toUpperCase() : (st.country === 'CUSTOM' ? 'CU' : '');
  const meta = [st.codec ? String(st.codec).toUpperCase() : '', Number(st.bitrate) > 0 ? st.bitrate + 'K' : '']
    .filter(Boolean).join(' ');
  const where = [st.countrycode ? '' : st.country, meta].filter(Boolean).join(' · ');
  const band = h('span', { class: 'dk-band', text: cc, title: st.country || '' });
  band.style.background = c.bg;
  band.style.color = c.fg;
  return h('div', { class: 'dk-spine', role: 'listitem', 'data-sfx': '', title: name }, [
    band,
    h('span', { class: 'dk-sp-name', dir: 'auto', text: name }),
    h('span', { class: 'dk-sp-meta', dir: 'auto', text: where, title: [st.country, meta].filter(Boolean).join(' · ') }),
    heart(st),
  ]);
}

function logRow(rec) {
  const c = S.ctx.ui.hashColor(rec.s || '');
  const d = new Date(rec.at);
  const when = Number.isFinite(d.getTime()) ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : '--:--';
  const band = h('span', { class: 'dk-band dk-band-time', text: when });
  band.style.background = c.bg;
  band.style.color = c.fg;
  return h('div', { class: 'dk-spine dk-logrow', role: 'listitem', 'data-sfx': '', title: (rec.t || '') + ' — click to copy' }, [
    band,
    h('span', { class: 'dk-sp-name', dir: 'auto', text: rec.t || '' }),
    h('span', { class: 'dk-sp-meta', dir: 'auto', text: rec.s || '' }),
  ]);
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
  if (!S.drawer || S.mini) return;
  const sig = sigOf();
  if (!force && sig === S.listSig) return;
  S.listSig = sig;
  const box = S.F.list;
  const keep = force ? 0 : box.scrollTop;
  const n = S.list.render();
  if (!n) {
    const st = S.ctx.engine.getState().search;
    let hint = EMPTY[S.tab];
    if (S.tab === 'browse' && st.status === 'loading') hint = 'SEARCHING THE SHELVES...';
    box.appendChild(h('div', { class: 'dk-empty', text: hint }));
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
    t.classList.toggle('dk-tab-sel', k === id);
  }
  S.F.panel.setAttribute('aria-labelledby', `dk-tab-${id}`);
  S.F.list.setAttribute('aria-label', id === 'log' ? 'Song log (click copies)' : 'Stations');
  renderList(true);
  paintDrawer(S.ctx.engine.getState());
}

function afterFavChange() {
  // hearts in place; FAVES re-rendered (its contents changed)
  if (S.F && S.list) {
    for (const r of S.list.rows()) {
      const b = r.querySelector('.dk-heart');
      if (!b) continue;
      const on = S.ctx.store.favorites.some(f => uuidOf(f) === r.dataset.uuid);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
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
    if (s.status === 'loading') c = 'SEARCHING...';
    else if (s.status === 'emergency') c = `EMERGENCY LIST · ${s.count}`;
    else c = `${s.count}${s.hasMore ? '+' : ''} TAPES`;
  } else if (S.tab === 'log') c = `${(S.ctx.store.songs || []).length} TITLES`;
  else c = `${items().length} TAPES`;
  setText(F.count, c);
  setText(F.tabs.faves._count, String((S.ctx.store.favorites || []).length));
  fillFilters();
  renderList(false);
  if (S.list) S.list.refreshActive(S.ctx.store.current, st.transport === 'onair');
}

/* ---------------------------------------------------------------- */
/* paint                                                             */
/* ---------------------------------------------------------------- */

function paintTimer() {
  if (!S) return;
  const since = S.ctx.engine.getState().onAirSince;
  setText(S.F.onair, since ? fmtOnAir(Date.now() - since) : '--:--:--');
}

function paint(st) {
  if (!S) return;
  const F = S.F;
  const M = S.M;
  const name = st.station ? st.station.name || '' : '';
  const song = songText(st);
  const word = statusWord(st);
  const latched = st.transport === 'onair' || st.transport === 'tuning';
  const cur = S.ctx.store.current;

  for (const root of [F.root, M.root]) {
    root.dataset.transport = st.transport;
    root.classList.toggle('has-station', !!st.station);
  }
  if (st.transport !== 'onair') setLevel(0);

  /* readouts (both layouts) */
  for (const X of [F, M]) {
    setText(X.station, name);
    X.station.title = name;
    setText(X.song, song);
    X.song.title = song;
    X.song.classList.toggle('dk-nosong', song === NO_TITLE);
    setText(X.status, word);
    X.status.title = st.statusText || word;
    X.status.dataset.kind = st.notice ? 'notice' : st.transport;
    setPressed(X.play, latched);
    X.play.setAttribute('aria-label', latched ? 'Pause' : 'Play');
    setPressed(X.mute, !!st.muted);
  }
  const meta = st.station ? [st.meta, st.localTime].filter(Boolean).join(' · ') : '';
  setText(F.meta, meta);
  F.meta.title = meta;

  /* cassette label */
  setText(F.jlName, name);
  F.jlName.title = name;
  setText(F.jlSlot, st.activePreset >= 0 ? 'P' + (st.activePreset + 1) : '');
  setText(F.jlMeta, labelMeta(st.station));

  /* chrome */
  setPressed(F.pin, !!st.pinned);
  F.fav.disabled = !cur;
  const fav = !!cur && isFav(cur);
  setPressed(F.fav, fav);
  F.fav.setAttribute('aria-label', fav ? 'Remove current station from favourites' : 'Add current station to favourites');
  const sl = st.sleep || {};
  setPressed(F.sleep, !!sl.active);
  setText(F.sleepMins, sl.active ? String(Math.max(1, Math.ceil(sl.remaining / 60))) + 'm' : '');
  F.sleep.title = sl.active ? S.ctx.engine.sleep.fmtSleep(sl.remaining) : 'Sleep: click cycles 15/30/60, right-click sets minutes';
  F.shelf.setAttribute('aria-expanded', S.drawer ? 'true' : 'false');

  /* presets */
  const presets = st.presets || [];
  F.presets.forEach((b, i) => {
    const p = presets[i];
    b.classList.toggle('filled', !!p);
    b.classList.toggle('on', st.activePreset === i);
    setPressed(b, st.activePreset === i);
    const label = p ? `Preset ${i + 1}: ${p.name || 'station'}` : `Preset ${i + 1} (empty — right-click or hold to store)`;
    b.setAttribute('aria-label', label);
    b.title = p ? `P${i + 1} · ${p.name || ''}` : `P${i + 1} empty — right-click or hold to store the current station`;
    b.firstChild.style.background = p ? S.ctx.ui.hashColor(uuidOf(p)).bg : '';
  });

  /* volume */
  if (S.knobF) S.knobF.set(st.volume);
  if (S.knobM) S.knobM.set(st.volume);
  const kf = knobFrame(st.volume);
  F.knob.dataset.kf = kf;
  M.knob.dataset.kf = kf;
  F.knob.style.backgroundPosition = `${-kf * 80}px 0`;
  M.knob.style.backgroundPosition = `${-kf * 30}px 0`;
  setText(F.volVal, st.muted ? 'MUTED' : 'VOL ' + st.volume);
  M.knob.setAttribute('aria-valuetext', st.muted ? `${st.volume} (muted)` : String(st.volume));
  F.knob.setAttribute('aria-valuetext', st.muted ? `${st.volume} (muted)` : String(st.volume));

  paintTimer();
  if (S.drawer && !S.mini) paintDrawer(st);
}

/* ---------------------------------------------------------------- */
/* the skin object                                                   */
/* ---------------------------------------------------------------- */

export default {
  id: 'deck',
  label: 'DECK',
  contract: 1,
  finishes: FINISHES,
  geometry: {
    full: { w: 880, h: 420, resize: 'none' },
    mini: { w: 400, h: 110 },
    drawer: { h: 260 },
    minFull: { w: 880, h: 420 },
  },

  mount(root, ctx) {
    const on = (el, type, fn, opts = {}) => el.addEventListener(type, fn, { ...opts, signal: ctx.signal });
    S = { ctx, root, drawer: false, mini: false, tab: 'browse', lvl: 0, listSig: '', finish: null };
    root.classList.add('dk-host');
    S.F = buildFull(ctx, on);
    S.F.root.dataset.vu = '0';
    S.F.root.dataset.cone = '0';
    S.M = buildMini(ctx, on);
    S.knobF = makeKnob(ctx, S.F.knob, on);
    S.knobM = makeKnob(ctx, S.M.knob, on);
    S.list = ctx.ui.stationList(S.F.list, items, {
      layout: 'rows',
      row: (st, i) => {
        const r = S.tab === 'log' ? logRow(st, i) : spine(st, i);
        if (S.tab === 'log') r.dataset.uuid = 'log-' + i;
        return r;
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
    ctx.engine.subscribe(paint, ctx.signal);
    const iv = setInterval(paintTimer, 1000);
    ctx.signal.addEventListener('abort', () => clearInterval(iv));
    paint(ctx.engine.getState());
  },

  unmount() { S = null; },

  frame(t, analyser) {
    if (!S || S.mini) return;
    let l = 0;
    try { l = Math.min(1, (analyser.level() || 0) * 2.2); } catch { l = 0; }
    setLevel(l > S.lvl ? l : S.lvl * 0.86 + l * 0.14);
  },

  setMini(on) {
    if (!S) return;
    S.mini = !!on;
    const want = S.mini ? S.M.root : S.F.root;
    if (want.parentNode !== S.root) S.root.replaceChildren(want);
    S.root.classList.toggle('dk-is-mini', S.mini);
    if (!S.mini && S.drawer) renderList(true);
    paint(S.ctx.engine.getState());
  },

  setDrawer(open) {
    if (!S) return;
    S.drawer = !!open;
    S.F.drawer.hidden = !S.drawer;
    S.F.root.classList.toggle('dk-open', S.drawer);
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
