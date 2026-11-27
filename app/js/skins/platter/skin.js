/* skins/platter/skin.js — PLATTER, the turntable (skin-evolution T3.1,
   CONCEPTS §3, SKIN-CONTRACT v1), drawn as PIXEL ART (the DECK redraw
   recipe: 1 art pixel = 2 CSS px, sprites from sprites/gen-sprites.mjs at
   2x pixelated, flat CSS on the 2 px grid, only the two pixel fonts).
   Full 720×470 fixed, crate drawer +300, "the 45" mini 250×250 (square).
   Motion is stepped: the disc is a 16-frame sprite (CSS steps(16)), the
   tonearm one of three drawn positions, the fader cap and the mini's level
   bar move in 2 px steps and the 45's volume rim lights 0..20 segments.
   Honest control map (CONCEPTS §1): the platter is a status indicator — it
   turns only while on air (slowly while tuning) and can NOT be dragged; a
   plain click on it toggles play/pause, a drag does nothing. The tonearm
   position IS the transport state (rest / cueing / on the disc / back to
   rest with a red lamp). The fader where a speed control would sit is
   VOLUME. No speed switch, no album art: the label is generated from the
   station name + codec/bitrate on a colour hashed from the station id.
   Rules: everything inside root; user content only through textContent;
   state from the snapshot; every listener on ctx.signal; motion only in
   frame() (the spectrum canvas) and CSS animations/transitions gated on
   body:not(.rr-still).
   Only ONE layout (full or mini) is attached at a time, so every data-rr
   role exists once in the DOM. */

import { search, isFav, uuidOf } from '../../state.js';
import { copyText } from '../../ui/stationlist.js';

const WORD = { standby: 'STANDBY', tuning: 'TUNING', onair: 'ON AIR', nosignal: 'NO SIGNAL' };
const ARM = { standby: 'rest', tuning: 'cue', onair: 'play', nosignal: 'rest' };
const NO_TITLE = 'No song title received';
const TABS = [['browse', 'BROWSE'], ['faves', 'FAVES'], ['history', 'HISTORY'], ['log', 'LOG']];
const SORTS = [['clickcount', 'POPULAR'], ['votes', 'TOP VOTES'], ['name_asc', 'NAME A-Z'], ['name_desc', 'NAME Z-A']];
const RATES = [['', 'ANY KBPS'], ['64', '64K+'], ['96', '96K+'], ['128', '128K+'], ['192', '192K+']];
const LONG_PRESS = 600;
const SEARCH_DEBOUNCE = 300;
const DRAG_SLOP = 4;          // px of pointer travel that turns a click on the platter into "nothing"
const SPEC_BARS = 15;         // 4 px bars on a 6 px pitch: 90 px, all on the 2 px grid
const ARC_FRAMES = 20;        // the 45's volume rim: 0..20 lit segments

/* the plinth is the finish (palette swaps: 4 flat wood tones + outline; the
   grain tile per finish is picked in skin.css by data-finish); the deck,
   buttons and display stay the same */
const FINISHES = [
  {
    id: 'walnut',
    label: 'WALNUT',
    vars: {
      '--pl-wood-a': '#8a5a33', '--pl-wood-b': '#6b4426', '--pl-wood-c': '#56351c', '--pl-wood-d': '#3f2613',
      '--pl-wood-hi': '#a8774a', '--pl-wood-out': '#1a0e06',
      '--pl-plate': '#2a180c', '--pl-plate-hi': '#4a2e18', '--pl-plate-ink': '#f0dcb8', '--pl-plate-soft': '#ffb648',
    },
  },
  {
    id: 'maple',
    label: 'MAPLE',
    vars: {
      '--pl-wood-a': '#ecd2a0', '--pl-wood-b': '#d9b47e', '--pl-wood-c': '#c49a62', '--pl-wood-d': '#a97f4b',
      '--pl-wood-hi': '#fbe8c4', '--pl-wood-out': '#3a2612',
      '--pl-plate': '#3a2612', '--pl-plate-hi': '#5a3c1e', '--pl-plate-ink': '#f6e6c8', '--pl-plate-soft': '#ffc44a',
    },
  },
  {
    id: 'smoke',
    label: 'SMOKE',
    vars: {
      '--pl-wood-a': '#3c3c41', '--pl-wood-b': '#303034', '--pl-wood-c': '#27272a', '--pl-wood-d': '#1d1d20',
      '--pl-wood-hi': '#55565c', '--pl-wood-out': '#000000',
      '--pl-plate': '#111113', '--pl-plate-hi': '#2a2a2e', '--pl-plate-ink': '#e6e7ea', '--pl-plate-soft': '#ffb648',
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
/* pixel icon (box-shadow pixel art in currentColor, skin.css .pl-ic-*) */
const ic = name => h('i', { class: 'pl-ic pl-ic-' + name, 'aria-hidden': 'true' });
/* a button with a pixel icon and an optional caption */
const ibtn = (cls, icon, label, attrs = {}) => h('button', { type: 'button', class: cls, 'data-sfx': '', ...attrs },
  [ic(icon), label ? h('span', { text: label }) : null]);

const pad2 = n => String(n).padStart(2, '0');

/* codec · bitrate for the disc label; missing parts leave no separator */
function labelMeta(st) {
  if (!st) return '';
  return [
    st.codec ? String(st.codec).toUpperCase() : '',
    Number(st.bitrate) > 0 ? st.bitrate + 'K' : '',
  ].filter(Boolean).join(' ');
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

function setText(n, t) {
  const v = t == null ? '' : String(t);
  if (n.textContent !== v) n.textContent = v;
}
function setPressed(n, on) { n.setAttribute('aria-pressed', on ? 'true' : 'false'); }

/* a name that may wrap only BETWEEN words: each word is an inline-block
   that ellipsizes itself when it alone is wider than the line, so a word is
   never split. An inline-block is a neutral object to bidi, so consecutive
   words of the same strong direction are grouped into one isolated run
   (words with no strong character join the current run): the words inside
   a run follow the run's direction, the runs follow the paragraph's, and a
   mixed name reads like the browser's own rendering of the plain string.
   The paragraph direction comes from the first strong character. */
const RTL1 = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const STRONG = /[A-Za-z\u00c0-\u02af\u0370-\u058f\u0590-\u08ff\u0900-\u1fff\u3040-\u9fff\uac00-\ud7af\ufb1d-\ufdff\ufe70-\ufeff]/;
function strongDir(t) {
  const m = String(t).match(STRONG);
  return m ? (RTL1.test(m[0]) ? 'rtl' : 'ltr') : '';
}
function dirOf(t) { return strongDir(t) || 'ltr'; }
function setWords(n, t) {
  const v = t == null ? '' : String(t);
  if (n._words === v) return;
  n._words = v;
  const para = v ? dirOf(v) : '';
  n.dir = para || 'auto';
  const runs = [];
  let cur = null;
  for (const word of v.split(/\s+/)) {
    if (!word) continue;
    const d = strongDir(word);
    if (cur && (!d || !cur.dir || d === cur.dir)) {
      if (!cur.dir) cur.dir = d;
      cur.words.push(word);
    } else {
      cur = { dir: d, words: [word] };
      runs.push(cur);
    }
  }
  const kids = [];
  for (const r of runs) {
    if (kids.length) kids.push(document.createTextNode(' '));
    const run = h('span', { class: 'pl-run', dir: r.dir || para || 'ltr' });
    r.words.forEach((w, i) => {
      if (i) run.appendChild(document.createTextNode(' '));
      run.appendChild(h('span', { class: 'pl-w', dir: 'auto', text: w }));
    });
    kids.push(run);
  }
  n.replaceChildren(...kids);
}

/* a spine's vertical name: one text node per grapheme. The nodes sit in one
   element with one style, so the browser still shapes them as one run
   (Arabic stays joined); split, every glyph has its own measurable box in
   vertical text (the kit's missing-glyph check measures box widths) */
const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
function setSpine(n, t) {
  if (n._text === t) return;
  n._text = t;
  const parts = SEG ? [...SEG.segment(t)].map(x => x.segment) : Array.from(t);
  n.replaceChildren(...parts.map(c => document.createTextNode(c)));
}

/* ---------------------------------------------------------------- */
/* build                                                             */
/* ---------------------------------------------------------------- */

function winButtons(ctx, on) {
  const min = ibtn('pl-chip pl-winbtn', 'min', '', { 'aria-label': 'Minimise window', title: 'Minimise' });
  const close = ibtn('pl-chip pl-winbtn', 'x', '', { 'aria-label': 'Close window', title: 'Close' });
  on(min, 'click', () => ctx.engine.window.minimize());
  on(close, 'click', () => ctx.engine.window.close());
  return h('span', { class: 'pl-wins' }, [min, close]);
}

/* the disc: a generated label (the station colour) under a 16-frame disc
   sprite with a round stepped hole, so the label shows as a pixel circle;
   the grooves' sheen and the label's printed mark turn in the sprite. The
   words (name, codec/bitrate) sit on an upright layer above it so they stay
   readable while it turns */
function disc() {
  const D = {};
  D.name = h('span', { class: 'pl-lbl-name', dir: 'auto' });
  D.meta = h('span', { class: 'pl-lbl-meta' });
  D.label = h('span', { class: 'pl-label', 'aria-hidden': 'true' });
  D.spin = h('span', { class: 'pl-spin', 'aria-hidden': 'true' });
  D.text = h('span', { class: 'pl-lbl-text' }, [D.name, D.meta]);
  return D;
}

/* a plain click on the platter toggles play/pause; any pointer travel
   beyond DRAG_SLOP cancels that click, and nothing ever follows the drag.
   A keyboard click (detail 0: Enter/Space) always toggles, and the drag
   flag is cleared after the press ends (after its click, if any, was
   dispatched), so a drag that ends outside the element can't swallow the
   next press */
function wireNoDrag(el, eng, on) {
  let start = null;
  let moved = false;
  let reset = 0;
  const end = () => {
    start = null;
    clearTimeout(reset);
    reset = setTimeout(() => { reset = 0; moved = false; }, 0);
  };
  on(el, 'pointerdown', e => {
    clearTimeout(reset);
    start = { x: e.clientX, y: e.clientY };
    moved = false;
    // the press may end anywhere (a drag off the disc), so listen on the window
    for (const t of ['pointerup', 'pointercancel']) on(window, t, end, { once: true, capture: true });
  });
  on(el, 'pointermove', e => {
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_SLOP) moved = true;
  });
  on(el, 'dragstart', e => e.preventDefault());
  on(el, 'click', e => {
    const drag = moved && e.detail !== 0;
    start = null;
    moved = false;
    if (drag) { e.preventDefault(); return; }
    eng.toggle();
  });
  S.ctx.signal.addEventListener('abort', () => clearTimeout(reset));
}

function buildFull(ctx, on) {
  const E = {};
  const eng = ctx.engine;

  /* top edge of the plinth: drag region + chrome */
  E.picker = btn('pl-chip', 'SKIN', { 'data-rr': 'picker', 'aria-label': 'Choose skin', title: 'Skin picker' });
  E.service = btn('pl-chip', 'SERVICE', { 'data-rr': 'service', 'aria-label': 'Service panel', title: 'SERVICE panel' });
  E.pin = btn('pl-chip', 'PIN', { 'data-rr': 'pin', 'aria-label': 'Keep on top', 'aria-pressed': 'false', title: 'Always on top' });
  E.mini = btn('pl-chip', 'MINI', { 'data-rr': 'mini', 'aria-label': 'Mini player', title: 'Small player (mini)' });
  on(E.picker, 'click', () => ctx.ui.openPicker(E.picker));
  on(E.service, 'click', () => ctx.ui.openService());
  on(E.pin, 'click', () => eng.window.togglePinned());
  on(E.mini, 'click', () => eng.window.toggleMini());
  const top = h('header', { class: 'pl-top', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [
    h('span', { class: 'pl-brand', 'aria-hidden': 'true' }, [
      h('span', { class: 'pl-brand-a', text: 'RADIO-TRON' }), h('span', { class: 'pl-brand-b', text: 'PLATTER' }),
    ]),
    h('span', { class: 'pl-topbtns' }, [E.pin, E.mini, E.service, E.picker, winButtons(ctx, on)]),
  ]);

  /* platter (a click target, never a drag target) */
  E.disc = disc();
  E.platter = h('button', {
    type: 'button', class: 'pl-platter', 'data-sfx': '', tabindex: '-1',
    'aria-label': 'Play', title: 'Click the turntable to play or pause',
  }, [E.disc.label, E.disc.spin, E.disc.text]);
  wireNoDrag(E.platter, eng, on);

  /* tonearm: transport state, purely visual (three drawn frames; .pl-head
     marks where the current frame draws the headshell) */
  E.arm = h('span', { class: 'pl-arm', 'data-arm': 'rest', 'aria-hidden': 'true' }, [h('i', { class: 'pl-head' })]);
  const pivot = h('span', { class: 'pl-pivot', 'aria-hidden': 'true' });
  const rest = h('span', { class: 'pl-rest', 'aria-hidden': 'true' });

  /* eight preset spines */
  E.presets = [];
  E.spineText = [];
  const spines = h('div', { class: 'pl-spines', role: 'group', 'aria-label': 'Presets' });
  for (let i = 0; i < 8; i++) {
    const t = h('span', { class: 'pl-spine-t', dir: 'auto' });
    const b = h('button', { type: 'button', class: 'pl-spine', 'data-sfx': '', 'data-rr': 'preset', 'data-slot': i }, [t]);
    wirePreset(b, i, eng, on);
    E.presets.push(b);
    E.spineText.push(t);
    spines.appendChild(b);
  }

  /* fader column: state lamp, VOLUME fader, MUTE */
  E.lamp = h('span', { class: 'pl-lamp', 'aria-hidden': 'true' });
  E.thumb = h('i', { class: 'pl-thumb' });
  E.fader = h('div', { class: 'pl-fader', 'data-rr': 'volume', 'aria-orientation': 'vertical', title: 'Volume (drag, wheel, arrows)' },
    [h('i', { class: 'pl-slot' }), E.thumb]);
  E.mute = btn('pl-btn pl-mute', 'MUTE', { 'data-rr': 'mute', 'aria-label': 'Mute', 'aria-pressed': 'false' });
  E.volVal = h('span', { class: 'pl-volval' });
  const col = h('div', { class: 'pl-col' }, [
    E.lamp, h('span', { class: 'pl-cap', text: 'VOLUME' }), E.fader, E.volVal, E.mute,
  ]);

  /* keys */
  E.play = h('button', { type: 'button', class: 'pl-btn pl-go', 'data-sfx': '', 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false' },
    [h('span', { text: 'START' }), h('span', { text: 'STOP' })]);
  E.stop = ibtn('pl-btn', 'stop', 'STOP', { 'data-rr': 'stop', 'aria-label': 'Stop' });
  E.crate = btn('pl-btn', 'CRATE', { 'data-rr': 'browse', 'aria-label': 'Crate (browse stations)', 'aria-expanded': 'false' });
  E.fav = ibtn('pl-btn pl-fav', 'heart', 'FAV', { 'data-rr': 'fav', 'aria-label': 'Favourite current station', 'aria-pressed': 'false' });
  E.scan = btn('pl-btn', 'SCAN', { 'data-rr': 'scan', 'aria-label': 'Scan a random station' });
  E.sleepMins = h('span', { class: 'pl-sleepmins' });
  E.sleep = h('button', { type: 'button', class: 'pl-btn pl-sleep', 'data-sfx': '', 'data-rr': 'sleep', 'aria-label': 'Sleep timer', 'aria-pressed': 'false', title: 'Sleep: click cycles 15/30/60, right-click sets minutes' },
    [h('span', { text: 'SLEEP' }), E.sleepMins]);
  on(E.play, 'click', () => eng.toggle());
  on(E.stop, 'click', () => eng.stop());
  on(E.mute, 'click', () => eng.toggleMute());
  on(E.crate, 'click', () => ctx.setDrawer(!S.drawer));
  on(E.scan, 'click', () => eng.scan());
  on(E.fav, 'click', () => {
    const cur = ctx.store.current;
    if (!cur) return;
    eng.toggleFavorite(cur);
    afterFavChange();
  });
  on(E.sleep, 'click', () => eng.sleep.cycle());
  on(E.sleep, 'contextmenu', e => { e.preventDefault(); ctx.ui.openSleep(e); });
  const keys = h('div', { class: 'pl-keys' }, [E.play, E.stop, E.crate, E.fav, E.scan, E.sleep]);

  E.deck = h('div', { class: 'pl-deck' }, [
    E.platter, rest, pivot, E.arm,
    h('span', { class: 'pl-spcap', text: 'PRESETS P1-P8' }), spines,
    col, keys,
  ]);
  // wheel over the deck = volume (CONCEPTS §3); the fader handles its own
  on(E.deck, 'wheel', e => {
    if (!e.deltaY) return;
    e.preventDefault();
    eng.setVolume(eng.getState().volume + (e.deltaY < 0 ? 5 : -5));
  }, { passive: false });

  /* front display strip */
  E.status = h('span', { class: 'pl-status', 'data-rr': 'status' });
  E.station = h('div', { class: 'pl-station', 'data-rr': 'station', dir: 'auto' });
  E.song = h('div', { class: 'pl-song', 'data-rr': 'song', dir: 'auto' });
  E.meta = h('span', { class: 'pl-meta', 'data-rr': 'meta' });
  E.canvas = h('canvas', { class: 'pl-canvas', width: String(SPEC_BARS * 6), height: '22', 'aria-hidden': 'true' });
  const strip = h('div', { class: 'pl-strip' }, [
    h('i', { class: 'pl-sheen', 'aria-hidden': 'true' }),
    E.status,
    h('div', { class: 'pl-mid' }, [E.station, E.song]),
    E.meta,
    h('span', { class: 'pl-spec', 'aria-hidden': 'true' }, [E.canvas]),
  ]);

  const device = h('div', { class: 'pl-device' }, [top, E.deck, strip]);
  const drawer = buildDrawer(ctx, on, E);
  E.root = h('div', { class: 'pl pl-full' }, [device, drawer]);
  return E;
}

function buildDrawer(ctx, on, E) {
  const eng = ctx.engine;
  E.tabs = {};
  /* the ARIA tab pattern: one tab selected (roving tabindex), each tab
     controls the one list panel; ←/→ Home/End move between the tabs and
     select (stopped here so the global ←/→ preset step never also fires) */
  const tablist = h('div', { class: 'pl-tabs', role: 'tablist', 'aria-label': 'Collections' });
  for (const [id, label] of TABS) {
    const count = h('span', { class: 'pl-tabcount' });
    const sel = id === S.tab;
    const t = h('button', {
      type: 'button', class: 'pl-tab', role: 'tab', 'data-sfx': '', 'data-rr': 'tab', 'data-tab': id,
      id: `pl-tab-${id}`, 'aria-controls': 'pl-panel', 'aria-selected': sel ? 'true' : 'false', tabindex: sel ? '0' : '-1',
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
  E.search = h('input', { type: 'search', class: 'pl-search', 'data-rr': 'search', 'aria-label': 'Search stations', placeholder: 'search stations...', autocomplete: 'off', spellcheck: 'false' });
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

  E.view = btn('pl-tab pl-view', 'LIST', { 'aria-label': 'Show as a dense list', 'aria-pressed': 'false', title: 'Switch between sleeves and a dense list' });
  on(E.view, 'click', () => {
    S.view = S.view === 'grid' ? 'rows' : 'grid';
    renderList(true);
    paintDrawer(S.ctx.engine.getState());
  });

  E.filters = {};
  const mk = (name, label) => {
    const s = h('select', { class: 'pl-filter', 'data-rr': 'filter', 'data-filter': name, 'aria-label': label });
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

  E.count = h('span', { class: 'pl-count', 'aria-live': 'polite' });
  E.more = btn('pl-tab pl-more', 'MORE', { 'data-rr': 'more', 'aria-label': 'Load more stations' });
  on(E.more, 'click', () => eng.search.more());

  E.list = h('div', { class: 'pl-list', 'data-rr': 'list', role: 'list', 'aria-label': 'Stations' });
  // the tab panel wraps the list without a box of its own (display: contents)
  E.panel = h('div', { class: 'pl-panel', id: 'pl-panel', role: 'tabpanel', 'aria-labelledby': `pl-tab-${S.tab}` }, [E.list]);
  E.drawer = h('section', { class: 'pl-crate', 'aria-label': 'Crate', hidden: true }, [
    h('div', { class: 'pl-bar' }, [tablist, E.search, E.view]),
    h('div', { class: 'pl-bar' }, [...Object.values(E.filters), E.count, E.more]),
    E.panel,
  ]);
  return E.drawer;
}

function buildMini(ctx, on) {
  const M = {};
  const eng = ctx.engine;
  M.disc = disc();
  M.station = h('span', { class: 'pl-lbl-name pl-45-name', 'data-rr': 'station', dir: 'auto', id: 'pl45-station' });
  M.disc.name.replaceWith(M.station);
  M.disc.name = M.station;
  M.status = h('span', { class: 'pl-hub', 'data-rr': 'status', id: 'pl45-status' });
  M.arc = h('i', { class: 'pl-arc', 'aria-hidden': 'true' });
  M.play = h('button', {
    type: 'button', class: 'pl-45', 'data-sfx': '', 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false',
    // the label replaces the button's content for screen readers, so the
    // station and status inside it are announced as its description
    'aria-describedby': 'pl45-station pl45-status',
    title: 'Click to play or pause',
  }, [M.disc.label, M.disc.spin, M.disc.text, M.arc, M.status]);
  wireNoDrag(M.play, eng, on);
  M.stop = ibtn('pl-chip pl-mbtn', 'stop', '', { 'data-rr': 'stop', 'aria-label': 'Stop', title: 'Stop' });
  M.mini = btn('pl-chip pl-mbtn', 'FULL', { 'data-rr': 'mini', 'aria-label': 'Restore full player', title: 'Restore full player' });
  M.song = h('div', { class: 'pl-msong', 'data-rr': 'song', dir: 'auto' });
  M.bar = h('i', { class: 'pl-mvol-bar' });
  M.vol = h('div', { class: 'pl-mvol', 'data-rr': 'volume', title: 'Volume (wheel anywhere, drag, arrows)' }, [M.bar, h('span', { class: 'pl-mvol-n' })]);
  on(M.stop, 'click', () => eng.stop());
  on(M.mini, 'click', () => eng.window.toggleMini());
  M.root = h('div', { class: 'pl pl-mini', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [
    M.play,
    h('span', { class: 'pl-mtl' }, [M.mini, M.stop]),
    winButtons(ctx, on),
    M.song,
    M.vol,
  ]);
  // wheel anywhere on the 45 = volume (the gauge handles its own)
  on(M.root, 'wheel', e => {
    if (!e.deltaY || M.vol.contains(e.target)) return;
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

/* the shared slider semantics (ui.knob: vertical drag, keys, role=slider);
   the wheel is taken first (±5 like CLASSIC's fader) */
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

/* ---------------------------------------------------------------- */
/* crate: tabs, filters, sleeves / list                              */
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
  browse: 'NOTHING IN THE CRATE - TRY ANOTHER SEARCH',
  faves: 'NO FAVOURITES YET - PRESS THE HEART ON A SLEEVE',
  history: 'NOTHING PLAYED YET',
  log: 'NO SONG TITLES LOGGED YET',
};

function heart(st) {
  const on = isFav(st);
  const b = h('button', {
    type: 'button', class: 'pl-heart' + (on ? ' on' : ''), 'data-sfx': '',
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

function ccOf(st, long) {
  if (st.countrycode) return String(st.countrycode).toUpperCase();
  return st.country === 'CUSTOM' ? (long ? 'CUSTOM' : 'CU') : '';
}
function codecOf(st) {
  return [st.codec ? String(st.codec).toUpperCase() : '', Number(st.bitrate) > 0 ? st.bitrate + 'K' : '']
    .filter(Boolean).join(' ');
}

/* a generated sleeve: hashColor(uuid) background, name, country · codec */
function sleeve(st) {
  const c = S.ctx.ui.hashColor(uuidOf(st));
  const name = st.name || '';
  const meta = [ccOf(st, true), codecOf(st)].filter(Boolean).join(' · ');
  const where = st.country && st.country !== 'CUSTOM' && st.country.toUpperCase() !== ccOf(st, true) ? st.country : '';
  const full = [meta, where].filter(Boolean).join(' — ');
  const nameEl = h('span', { class: 'pl-sl-name' });
  setWords(nameEl, name);
  const tile = h('div', { class: 'pl-sleeve', role: 'listitem', 'data-sfx': '', title: name }, [
    nameEl,
    h('i', { class: 'pl-sl-disc', 'aria-hidden': 'true' }),
    heart(st),
    h('span', { class: 'pl-sl-meta', dir: 'auto', text: meta, title: full }),
  ]);
  tile.style.backgroundColor = c.bg;
  tile.style.color = c.fg;
  return tile;
}

/* the dense list row (LIST view) */
function row(st) {
  const c = S.ctx.ui.hashColor(uuidOf(st));
  const name = st.name || '';
  const band = h('span', { class: 'pl-band', text: ccOf(st), title: st.country || '' });
  band.style.background = c.bg;
  band.style.color = c.fg;
  const meta = codecOf(st);
  return h('div', { class: 'pl-row', role: 'listitem', 'data-sfx': '', title: name }, [
    band,
    h('span', { class: 'pl-row-name', dir: 'auto', text: name }),
    h('span', { class: 'pl-row-meta', dir: 'auto', text: meta, title: [st.country, meta].filter(Boolean).join(' · ') }),
    heart(st),
  ]);
}

function logRow(rec) {
  const c = S.ctx.ui.hashColor(rec.s || '');
  const d = new Date(rec.at);
  const when = Number.isFinite(d.getTime()) ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : '--:--';
  const band = h('span', { class: 'pl-band pl-band-time', text: when });
  band.style.background = c.bg;
  band.style.color = c.fg;
  return h('div', { class: 'pl-row pl-logrow', role: 'listitem', 'data-sfx': '', title: (rec.t || '') + ' — click to copy' }, [
    band,
    h('span', { class: 'pl-row-name', dir: 'auto', text: rec.t || '' }),
    h('span', { class: 'pl-row-meta', dir: 'auto', text: rec.s || '' }),
  ]);
}

const gridMode = () => S.view === 'grid' && S.tab !== 'log';

function sigOf() {
  const it = items();
  const first = it[0];
  const last = it[it.length - 1];
  const key = x => (x ? (S.tab === 'log' ? `${x.at}` : uuidOf(x)) : '');
  const st = S.ctx.engine.getState().search;
  return [S.tab, gridMode() ? 'g' : 'r', it.length, key(first), key(last), S.tab === 'browse' ? st.status : ''].join('|');
}

function renderList(force) {
  if (!S.drawer || S.mini) return;
  const sig = sigOf();
  if (!force && sig === S.listSig) return;
  S.listSig = sig;
  const box = S.F.list;
  const grid = gridMode();
  box.classList.toggle('sl-grid', grid);
  box.classList.toggle('pl-rows', !grid);
  const keep = force ? 0 : box.scrollTop;
  const n = S.list.render();
  if (!n) {
    const st = S.ctx.engine.getState().search;
    let hint = EMPTY[S.tab];
    if (S.tab === 'browse' && st.status === 'loading') hint = 'LOOKING THROUGH THE CRATE...';
    box.appendChild(h('div', { class: 'pl-empty', text: hint }));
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
    t.classList.toggle('pl-tab-sel', k === id);
  }
  S.F.panel.setAttribute('aria-labelledby', `pl-tab-${id}`);
  S.F.list.setAttribute('aria-label', id === 'log' ? 'Song log (click copies)' : 'Stations');
  renderList(true);
  paintDrawer(S.ctx.engine.getState());
}

function afterFavChange() {
  if (S.F && S.list) {
    for (const r of S.list.rows()) {
      const b = r.querySelector('.pl-heart');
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
    else c = `${s.count}${s.hasMore ? '+' : ''} STATIONS`;
  } else if (S.tab === 'log') c = `${(S.ctx.store.songs || []).length} TITLES`;
  else c = `${items().length} STATIONS`;
  setText(F.count, c);
  setText(F.tabs.faves._count, String((S.ctx.store.favorites || []).length));
  const grid = S.view === 'grid';
  setText(F.view, grid ? 'LIST' : 'GRID');
  setPressed(F.view, !grid);
  F.view.setAttribute('aria-label', grid ? 'Show as a dense list' : 'Show as sleeves');
  F.view.disabled = S.tab === 'log';
  fillFilters();
  renderList(false);
  if (S.list) S.list.refreshActive(S.ctx.store.current, st.transport === 'onair');
}

/* ---------------------------------------------------------------- */
/* paint                                                             */
/* ---------------------------------------------------------------- */

function paintLabel(D, st) {
  const s = st.station;
  const name = s ? s.name || '' : '';
  setWords(D.name, name);
  D.name.title = name;
  setText(D.meta, labelMeta(s));
  if (s) {
    const c = S.ctx.ui.hashColor(uuidOf(s));
    D.label.style.backgroundColor = c.bg;
    D.label.style.color = c.fg;
    D.text.style.color = c.fg;
  } else {
    D.label.style.backgroundColor = '';
    D.label.style.color = '';
    D.text.style.color = '';
  }
}

function flatSpectrum() {
  const cv = S && S.F && S.F.canvas;
  const g = S && S.g2d;
  if (cv && g) g.clearRect(0, 0, cv.width, cv.height);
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
    root.style.setProperty('--pl-vol', String(st.volume));
    root.classList.toggle('is-muted', !!st.muted);
  }
  if (st.transport !== 'onair' && S.specLive) { S.specLive = false; flatSpectrum(); }
  F.arm.dataset.arm = ARM[st.transport] || 'rest';

  /* readouts (both layouts) */
  for (const X of [F, M]) {
    if (X === F) setText(X.station, name);
    else setWords(X.station, name);
    X.station.title = name;
    setText(X.song, song);
    X.song.title = song;
    X.song.classList.toggle('pl-nosong', song === NO_TITLE);
    setText(X.status, word);
    X.status.title = st.statusText || word;
    X.status.dataset.kind = st.notice ? 'notice' : st.transport;
    setPressed(X.play, latched);
    X.play.setAttribute('aria-label', latched ? 'Pause' : 'Play');
  }
  setPressed(F.mute, !!st.muted);
  F.platter.setAttribute('aria-label', latched ? 'Pause' : 'Play');
  const meta = st.station ? [st.meta, st.localTime].filter(Boolean).join(' · ') : '';
  setText(F.meta, meta);
  F.meta.title = meta;

  paintLabel(F.disc, st);
  paintLabel(M.disc, st);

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
  F.crate.setAttribute('aria-expanded', S.drawer ? 'true' : 'false');

  /* preset spines */
  const presets = st.presets || [];
  F.presets.forEach((b, i) => {
    const p = presets[i];
    b.classList.toggle('filled', !!p);
    b.classList.toggle('on', st.activePreset === i);
    setPressed(b, st.activePreset === i);
    const text = p ? `P${i + 1} ${p.name || ''}` : `P${i + 1} - empty`;
    setSpine(F.spineText[i], text);
    b.setAttribute('aria-label', p ? `Preset ${i + 1}: ${p.name || 'station'}` : `Preset ${i + 1} (empty — right-click or hold to store)`);
    b.title = p ? text : `${text} — right-click or hold to store the current station`;
    const c = p ? S.ctx.ui.hashColor(uuidOf(p)) : null;
    b.style.backgroundColor = c ? c.bg : '';
    b.style.color = c ? c.fg : '';
  });

  /* volume */
  if (S.volF) S.volF.set(st.volume);
  if (S.volM) S.volM.set(st.volume);
  const vt = st.muted ? `${st.volume} (muted)` : String(st.volume);
  F.fader.setAttribute('aria-valuetext', vt);
  M.vol.setAttribute('aria-valuetext', vt);
  setText(F.volVal, st.muted ? 'MUTED' : String(st.volume));
  setText(M.vol.lastChild, st.muted ? 'MUTED' : 'VOL ' + st.volume);
  /* stepped: the fader cap and the level bar move in 2 px steps, the rim
     lights whole segments (row 2 of the sprite = muted grey) */
  const vol = Math.max(0, Math.min(100, Number(st.volume) || 0));
  F.thumb.style.top = `${2 * Math.round((100 - vol) * 0.8)}px`;
  M.bar.style.width = `${2 * Math.round(vol * 0.3)}px`;
  const seg = Math.min(ARC_FRAMES, Math.floor(vol / 5));
  M.arc.style.backgroundPosition = `${-seg * 200}px ${st.muted ? -200 : 0}px`;

  if (S.drawer && !S.mini) paintDrawer(st);
}

/* ---------------------------------------------------------------- */
/* the skin object                                                   */
/* ---------------------------------------------------------------- */

export default {
  id: 'platter',
  label: 'PLATTER',
  contract: 1,
  finishes: FINISHES,
  geometry: {
    full: { w: 720, h: 470, resize: 'none' },
    mini: { w: 250, h: 250 },
    drawer: { h: 300 },
    minFull: { w: 720, h: 470 },
  },

  mount(root, ctx) {
    const on = (el, type, fn, opts = {}) => el.addEventListener(type, fn, { ...opts, signal: ctx.signal });
    S = { ctx, root, drawer: false, mini: false, tab: 'browse', view: 'grid', listSig: '', finish: null, specLive: false, bins: null };
    root.classList.add('pl-host');
    S.F = buildFull(ctx, on);
    S.g2d = (S.F.canvas.getContext && S.F.canvas.getContext('2d')) || null;
    S.M = buildMini(ctx, on);
    S.volF = makeVolume(ctx, S.F.fader, on);
    S.volM = makeVolume(ctx, S.M.vol, on);
    S.list = ctx.ui.stationList(S.F.list, items, {
      layout: 'grid',
      row: (st, i) => {
        if (S.tab === 'log') {
          const r = logRow(st, i);
          r.dataset.uuid = 'log-' + i;
          return r;
        }
        return gridMode() ? sleeve(st, i) : row(st, i);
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
    paint(ctx.engine.getState());
  },

  unmount() { S = null; },

  /* the strip's small spectrum (the only per-frame work) */
  frame(t, analyser) {
    if (!S || S.mini) return;
    const cv = S.F.canvas;
    const g = S.g2d;              // cached at mount, never looked up per frame
    if (!g) return;
    let n = 0;
    try { n = analyser.bins() || 0; } catch { n = 0; }
    if (!n) { if (S.specLive) { S.specLive = false; flatSpectrum(); } return; }
    if (!S.bins || S.bins.length !== n) S.bins = new Uint8Array(n);
    let ok = false;
    try { ok = analyser.read(S.bins); } catch { ok = false; }
    g.clearRect(0, 0, cv.width, cv.height);
    if (!ok) return;
    S.specLive = true;
    const use = Math.floor(n * 0.6);
    const per = Math.max(1, Math.floor(use / SPEC_BARS));
    g.fillStyle = '#ffb648';
    /* LCD segments: 4 px bars on a 6 px pitch, 2 px cells every 4 px, so
       every lit pixel sits on the 2 px grid */
    const rows = Math.floor(cv.height / 4);
    for (let b = 0; b < SPEC_BARS; b++) {
      let m = 0;
      for (let k = 0; k < per; k++) m = Math.max(m, S.bins[b * per + k] || 0);
      const lit = Math.round((m / 255) * rows);
      for (let r = 0; r < lit; r++) g.fillRect(b * 6, cv.height - 4 - r * 4, 4, 2);
    }
  },

  setMini(on) {
    if (!S) return;
    S.mini = !!on;
    const want = S.mini ? S.M.root : S.F.root;
    if (want.parentNode !== S.root) S.root.replaceChildren(want);
    S.root.classList.toggle('pl-is-mini', S.mini);
    if (!S.mini && S.drawer) renderList(true);
    paint(S.ctx.engine.getState());
  },

  setDrawer(open) {
    if (!S) return;
    S.drawer = !!open;
    S.F.drawer.hidden = !S.drawer;
    S.F.root.classList.toggle('pl-open', S.drawer);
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
