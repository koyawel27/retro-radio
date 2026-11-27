/* skins/flip/skin.js — FLIP, the 1970s desk flip-clock radio (skin-evolution
   T4.2, CONCEPTS §6, SKIN-CONTRACT v1).
   One size, 560×210 fixed: the device IS its own mini (geometry.mini equals
   full). LIST opens the standard dense list in a +320 px drawer.
   Honest control map (CONCEPTS §1): the four flip cards are the real local
   wall clock (HH:MM, 24 h, from Date) captioned LOCAL TIME — never a track
   time. There is NO alarm: no alarm hand, no AL lamp, no alarm wording. The
   eight-detent drum is presets P1–P8; the ridged thumbwheel is VOLUME.
   SLEEP is the ordinary 15/30/60 sleep timer; its remaining minutes show
   under the clock.
   Rules: everything inside root; user content only through textContent;
   state from the snapshot; every listener / timer on ctx.signal. The clock
   ticks on a 1 s timer (not in frame(); FLIP has no frame()). A card flips
   with a short CSS animation only when its digit changes, only while body
   is not .rr-still (the class is never added then, and the CSS is gated).
   PIXEL ART (the DECK-PX technique): 1 art pixel = 2 CSS px; stepped
   corners, hard 2 px bevel bands, no blur, only 'Press Start 2P' / VT323.
   The flip digits are Press Start 2P at 32 px stretched 2x vertically
   (every font pixel = 2x4 art px, so they stay on the grid); the flip is 4
   stepped frames (skin.css). Icons are box-shadow pixel art (.fl-ic-*). */

import { search, isFav, uuidOf } from '../../state.js';
import { copyText } from '../../ui/stationlist.js';

const WORD = { standby: 'STANDBY', tuning: 'TUNING', onair: 'ON AIR', nosignal: 'NO SIGNAL' };
const NO_TITLE = 'No song title received';
const TABS = [['browse', 'BROWSE'], ['faves', 'FAVES'], ['history', 'HISTORY'], ['log', 'LOG']];
const SORTS = [['clickcount', 'POPULAR'], ['votes', 'TOP VOTES'], ['name_asc', 'NAME A-Z'], ['name_desc', 'NAME Z-A']];
const RATES = [['', 'ANY KBPS'], ['64', '64K+'], ['96', '96K+'], ['128', '128K+'], ['192', '192K+']];
const LONG_PRESS = 600;
const SEARCH_DEBOUNCE = 300;
const DRUM_WHEEL_GAP = 160;    // ms between two preset steps from the wheel (trackpads fire bursts)
const FLIP_MS = 320;           // must match the CSS animation length
const SLEEP_HINT = 'Sleep: click cycles 15/30/60, right-click sets minutes';

/* the case, keys and drum are the finish (palette swaps: 4 flat tones per
   material — hi / base / lo / dk or side — plus the outline); the clock,
   amber window and the drawer rows stay the same. Every text colour pair is
   >= 4.5:1 MEASURED (tests/flip.spec.mjs "measured contrast"). */
const FINISHES = [
  {
    id: 'cream',
    label: 'CREAM',
    vars: {
      '--fl-out': '#1e1a10',
      '--fl-case-hi': '#f6f1e2', '--fl-case': '#e6dec8', '--fl-case-lo': '#c8bea2', '--fl-case-dk': '#a39a7e', '--fl-case-ink': '#2a2618',
      '--fl-key-hi': '#ffffff', '--fl-key': '#ece6d6', '--fl-key-lo': '#c8c0aa', '--fl-key-edge': '#7d755f', '--fl-key-ink': '#22231f',
      '--fl-acc-hi': '#ffb27a', '--fl-acc': '#f0782a', '--fl-acc-lo': '#c25a16', '--fl-acc-edge': '#7a3608', '--fl-acc-ink': '#17181b',
      '--fl-drum-hi': '#f6f1e2', '--fl-drum-mid': '#d6ccb2', '--fl-drum-lo': '#9c9278', '--fl-drum-ink': '#3d382b', '--fl-drum-dim': '#5f5844',
    },
  },
  {
    id: 'tangerine',
    label: 'TANGERINE',
    vars: {
      '--fl-out': '#2a1406',
      '--fl-case-hi': '#ffb072', '--fl-case': '#f08a3c', '--fl-case-lo': '#c86a24', '--fl-case-dk': '#9a4c12', '--fl-case-ink': '#2a1406',
      '--fl-key-hi': '#fffaf0', '--fl-key': '#f6e8cc', '--fl-key-lo': '#dcc69c', '--fl-key-edge': '#8a5a2a', '--fl-key-ink': '#2a1a0c',
      '--fl-acc-hi': '#ffe8a0', '--fl-acc': '#f2b632', '--fl-acc-lo': '#c88a14', '--fl-acc-edge': '#6a4606', '--fl-acc-ink': '#1e1404',
      '--fl-drum-hi': '#fff6e4', '--fl-drum-mid': '#ecd8b4', '--fl-drum-lo': '#b8885a', '--fl-drum-ink': '#3a2410', '--fl-drum-dim': '#5e4226',
    },
  },
  {
    id: 'olive',
    label: 'OLIVE',
    vars: {
      '--fl-out': '#16170a',
      '--fl-case-hi': '#b8b76e', '--fl-case': '#9a984c', '--fl-case-lo': '#7c7a38', '--fl-case-dk': '#5e5c26', '--fl-case-ink': '#16170a',
      '--fl-key-hi': '#fffcec', '--fl-key': '#f0ead0', '--fl-key-lo': '#d0c8a4', '--fl-key-edge': '#55552a', '--fl-key-ink': '#1e1f12',
      '--fl-acc-hi': '#ffb27a', '--fl-acc': '#f0782a', '--fl-acc-lo': '#c25a16', '--fl-acc-edge': '#6a2e06', '--fl-acc-ink': '#17181b',
      '--fl-drum-hi': '#f4efd8', '--fl-drum-mid': '#d8d2b0', '--fl-drum-lo': '#8e8c56', '--fl-drum-ink': '#2e2d18', '--fl-drum-dim': '#4f4e2c',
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
/* pixel icon (box-shadow pixel art in currentColor, skin.css .fl-ic-*) */
const ic = name => h('i', { class: 'fl-ic fl-ic-' + name, 'aria-hidden': 'true' });
/* a button with a pixel icon and an optional caption (textContent = caption) */
const ibtn = (cls, icon, label, attrs = {}) => h('button', { type: 'button', class: cls, 'data-sfx': '', ...attrs },
  [ic(icon), label ? h('span', { class: 'fl-lbl', text: label }) : null]);
const pad2 = n => String(n).padStart(2, '0');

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

/* ---------------------------------------------------------------- */
/* build                                                             */
/* ---------------------------------------------------------------- */

function build(ctx, on) {
  const E = {};
  const eng = ctx.engine;

  /* top edge: drag region + the small utility chips */
  E.fav = ibtn('fl-chip fl-fav', 'heart', 'FAV', { 'data-rr': 'fav', 'aria-label': 'Favourite current station', 'aria-pressed': 'false' });
  E.scan = btn('fl-chip', 'SCAN', { 'data-rr': 'scan', 'aria-label': 'Scan a random station', title: 'Tune a random station' });
  E.pin = btn('fl-chip', 'PIN', { 'data-rr': 'pin', 'aria-label': 'Keep on top', 'aria-pressed': 'false', title: 'Always on top' });
  E.mini = btn('fl-chip', 'MINI', { 'data-rr': 'mini', 'aria-label': 'Mini mode', title: 'Mini mode (same size)' });
  E.service = btn('fl-chip', 'SERVICE', { 'data-rr': 'service', 'aria-label': 'Service panel', title: 'SERVICE panel' });
  E.picker = btn('fl-chip', 'SKIN', { 'data-rr': 'picker', 'aria-label': 'Choose skin', title: 'Skin picker' });
  const wmin = ibtn('fl-chip fl-winbtn', 'min', null, { 'aria-label': 'Minimise window', title: 'Minimise' });
  const wclose = ibtn('fl-chip fl-winbtn', 'x', null, { 'aria-label': 'Close window', title: 'Close' });
  on(E.fav, 'click', () => {
    const cur = ctx.store.current;
    if (!cur) return;
    eng.toggleFavorite(cur);
    afterFavChange();
  });
  on(E.scan, 'click', () => eng.scan());
  on(E.pin, 'click', () => eng.window.togglePinned());
  on(E.mini, 'click', () => eng.window.toggleMini());
  on(E.service, 'click', () => ctx.ui.openService());
  on(E.picker, 'click', () => ctx.ui.openPicker(E.picker));
  on(wmin, 'click', () => eng.window.minimize());
  on(wclose, 'click', () => eng.window.close());
  const top = h('header', { class: 'fl-top', 'data-rr': 'drag', 'data-tauri-drag-region': '' }, [
    h('span', { class: 'fl-brand', 'aria-hidden': 'true' }, [
      h('span', { class: 'fl-brand-a', text: 'RADIO-TRON' }), h('span', { class: 'fl-brand-b', text: 'FLIP' }),
    ]),
    h('span', { class: 'fl-chips' }, [E.fav, E.scan, E.pin, E.mini, E.service, E.picker,
      h('span', { class: 'fl-wins' }, [wmin, wclose])]),
  ]);

  /* the clock: four flip cards (HH:MM) */
  E.cards = [];
  const card = () => {
    const d = h('span', { class: 'fl-digit', text: '0' });
    const c = h('span', { class: 'fl-card', 'aria-hidden': 'true' }, [d, h('i', { class: 'fl-hinge' })]);
    c._d = d;
    on(d, 'animationend', () => unflip(c));
    E.cards.push(c);
    return c;
  };
  E.sleepCap = h('span', { class: 'fl-cap fl-cap-sleep', 'aria-live': 'polite' });
  E.clock = h('div', { class: 'fl-clock', role: 'img', 'aria-label': 'Local time' }, [
    h('div', { class: 'fl-cards' }, [card(), card(), h('i', { class: 'fl-colon', 'aria-hidden': 'true' }), card(), card()]),
    h('span', { class: 'fl-cap', text: 'LOCAL TIME' }),
  ]);
  // the live sleep caption sits over the clock's corner but outside role=img
  // (an image's children are presentational, so it would never be announced)
  const clockBox = h('div', { class: 'fl-clockbox' }, [E.clock, E.sleepCap]);

  /* amber window: station + status / song / meta */
  E.station = h('div', { class: 'fl-station', 'data-rr': 'station', dir: 'auto' });
  E.status = h('span', { class: 'fl-status', 'data-rr': 'status' });
  E.song = h('div', { class: 'fl-song', 'data-rr': 'song', dir: 'auto' });
  E.meta = h('div', { class: 'fl-meta', 'data-rr': 'meta' });
  const win = h('div', { class: 'fl-win' }, [
    h('div', { class: 'fl-l1' }, [E.station, E.status]),
    E.song,
    E.meta,
    h('i', { class: 'fl-sheen', 'aria-hidden': 'true' }),
  ]);

  /* preset drum: eight detents */
  E.presets = [];
  E.drum = h('div', { class: 'fl-drum', role: 'group', 'aria-label': 'Presets (wheel steps)' });
  for (let i = 0; i < 8; i++) {
    const b = h('button', { type: 'button', class: 'fl-det', 'data-sfx': '', 'data-rr': 'preset', 'data-slot': i },
      [h('span', { class: 'fl-det-n', text: String(i + 1) }), h('i', { class: 'fl-det-band', 'aria-hidden': 'true' })]);
    wirePreset(b, i, eng, on);
    E.presets.push(b);
    E.drum.appendChild(b);
  }
  let lastStep = 0;
  on(E.drum, 'wheel', e => {
    if (!e.deltaY) return;
    e.preventDefault();
    const now = performance.now();
    if (now - lastStep < DRUM_WHEEL_GAP) return;
    lastStep = now;
    eng.stepPreset(e.deltaY > 0 ? 1 : -1);
  }, { passive: false });

  /* keys */
  E.play = ibtn('fl-key fl-go', 'playpause', 'RADIO', { 'data-rr': 'play', 'aria-label': 'Play', 'aria-pressed': 'false', title: 'Radio on / pause' });
  E.stop = ibtn('fl-key', 'stop', 'STOP', { 'data-rr': 'stop', 'aria-label': 'Stop', title: 'Stop' });
  E.mute = ibtn('fl-key', 'mute', 'MUTE', { 'data-rr': 'mute', 'aria-label': 'Mute', 'aria-pressed': 'false' });
  E.sleep = ibtn('fl-key', 'moon', 'SLEEP', { 'data-rr': 'sleep', 'aria-label': 'Sleep timer', 'aria-pressed': 'false', title: SLEEP_HINT });
  E.list = ibtn('fl-key', 'list', 'LIST', { 'data-rr': 'browse', 'aria-label': 'Station list', 'aria-expanded': 'false', title: 'Open the station list' });
  on(E.play, 'click', () => eng.toggle());
  on(E.stop, 'click', () => eng.stop());
  on(E.mute, 'click', () => eng.toggleMute());
  on(E.sleep, 'click', () => eng.sleep.cycle());
  on(E.sleep, 'contextmenu', e => { e.preventDefault(); ctx.ui.openSleep(e); });
  on(E.list, 'click', () => { if (!S.mini) ctx.setDrawer(!S.drawer); });
  const keys = h('div', { class: 'fl-keys' }, [E.play, E.stop, E.mute, E.sleep, E.list]);

  /* ridged volume thumbwheel (ctx.ui.knob semantics: role=slider, vertical drag, keys) */
  E.wheel = h('div', { class: 'fl-wheel', 'data-rr': 'volume', title: 'Volume (wheel, drag up/down, arrow keys)' },
    [h('i', { class: 'fl-ridges', 'aria-hidden': 'true' }), h('i', { class: 'fl-vbar', 'aria-hidden': 'true' })]);

  const right = h('div', { class: 'fl-right' }, [
    win,
    h('div', { class: 'fl-lower' }, [h('div', { class: 'fl-ctl' }, [E.drum, keys]), E.wheel]),
  ]);

  const device = h('div', { class: 'fl-device' }, [top, h('div', { class: 'fl-body' }, [clockBox, right])]);
  const drawer = buildDrawer(ctx, on, E);
  E.root = h('div', { class: 'fl' }, [device, drawer]);
  return E;
}

function buildDrawer(ctx, on, E) {
  const eng = ctx.engine;
  E.tabs = {};
  /* the ARIA tab pattern: one tab selected (roving tabindex), each tab
     controls the one list panel; ←/→ Home/End move between the tabs and
     select (stopped here so the global ←/→ preset step never also fires) */
  const tablist = h('div', { class: 'fl-tabs', role: 'tablist', 'aria-label': 'Collections' });
  for (const [id, label] of TABS) {
    const count = h('span', { class: 'fl-tabcount' });
    const sel = id === S.tab;
    const t = h('button', {
      type: 'button', class: 'fl-tab', role: 'tab', 'data-sfx': '', 'data-rr': 'tab', 'data-tab': id,
      id: `fl-tab-${id}`, 'aria-controls': 'fl-panel', 'aria-selected': sel ? 'true' : 'false', tabindex: sel ? '0' : '-1',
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
  E.search = h('input', { type: 'search', class: 'fl-search', 'data-rr': 'search', 'aria-label': 'Search stations', placeholder: 'search…', autocomplete: 'off', spellcheck: 'false' });
  E.search.value = search.query || '';
  let deb = 0;
  const runSearch = () => {
    clearTimeout(deb);
    if (S.tab !== 'browse') selectTab('browse');
    eng.search.setQuery(E.search.value);
  };
  on(E.search, 'input', () => { clearTimeout(deb); deb = setTimeout(runSearch, SEARCH_DEBOUNCE); });
  on(E.search, 'keydown', e => { if (e.key === 'Enter') { e.preventDefault(); runSearch(); } });
  ctx.signal.addEventListener('abort', () => clearTimeout(deb));

  E.filters = {};
  const mk = (name, label) => {
    const s = h('select', { class: 'fl-filter', 'data-rr': 'filter', 'data-filter': name, 'aria-label': label });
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

  E.count = h('span', { class: 'fl-count', 'aria-live': 'polite' });
  E.more = btn('fl-chip fl-more', 'MORE', { 'data-rr': 'more', 'aria-label': 'Load more stations' });
  on(E.more, 'click', () => eng.search.more());

  E.listBox = h('div', { class: 'fl-list', 'data-rr': 'list', role: 'list', 'aria-label': 'Stations' });
  E.panel = h('div', { class: 'fl-panel', id: 'fl-panel', role: 'tabpanel', 'aria-labelledby': `fl-tab-${S.tab}` }, [E.listBox]);
  E.drawer = h('section', { class: 'fl-drawer', 'aria-label': 'Station list', hidden: true }, [
    h('div', { class: 'fl-bar' }, [tablist, E.search, E.count, E.more]),
    h('div', { class: 'fl-bar2' }, Object.values(E.filters)),
    E.panel,
  ]);
  return E.drawer;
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

/* the shared knob on a vertical thumbwheel; the wheel is taken first (±5
   like CLASSIC's fader), drag and keys stay the knob's own */
function makeWheel(ctx, el, on) {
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
/* clock                                                             */
/* ---------------------------------------------------------------- */

const unflip = c => { if (c.classList.contains('fl-flip')) c.classList.remove('fl-flip'); };

function tickClock() {
  if (!S) return;
  const d = new Date();
  const hhmm = pad2(d.getHours()) + pad2(d.getMinutes());
  if (hhmm === S.hhmm) return;
  const first = S.hhmm === '';
  const still = document.body.classList.contains('rr-still');
  S.cards.forEach((c, i) => {
    const v = hhmm[i];
    if (c._d.textContent === v) return;
    c._d.textContent = v;
    if (first || still) { unflip(c); return; }
    if (c.classList.contains('fl-flip')) {
      c.classList.remove('fl-flip');
      void c.offsetWidth;              // restart the animation on a re-flip
    }
    c.classList.add('fl-flip');
    // fallback if animationend never fires (hidden mid-flip, CSS not applied);
    // tracked so an unmount clears it
    const timers = S.flipTimers;
    const id = setTimeout(() => { timers.delete(id); unflip(c); }, FLIP_MS + 200);
    timers.add(id);
  });
  if (still) for (const c of S.cards) unflip(c);
  S.hhmm = hhmm;
  S.F.clock.setAttribute('aria-label', `Local time ${hhmm.slice(0, 2)}:${hhmm.slice(2)}`);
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
  browse: 'NO STATIONS FOUND - TRY ANOTHER SEARCH',
  faves: 'NO FAVOURITES YET - PRESS THE HEART ON A ROW',
  history: 'NOTHING PLAYED YET',
  log: 'NO SONG TITLES LOGGED YET',
};

function heart(st) {
  const fav = isFav(st);
  const b = h('button', {
    type: 'button', class: 'fl-heart' + (fav ? ' on' : ''), 'data-sfx': '',
    'aria-label': (fav ? 'Remove from favourites: ' : 'Add to favourites: ') + (st.name || 'station'),
    'aria-pressed': fav ? 'true' : 'false',
  }, [ic('heart')]);
  b.addEventListener('click', e => {
    e.stopPropagation();
    S.ctx.engine.toggleFavorite(st);
    afterFavChange();
  }, { signal: S.ctx.signal });
  return b;
}

function stationRow(st) {
  const c = S.ctx.ui.hashColor(uuidOf(st));
  const name = st.name || '';
  const cc = st.countrycode ? String(st.countrycode).toUpperCase() : (st.country === 'CUSTOM' ? 'CU' : '');
  const meta = [st.codec ? String(st.codec).toUpperCase() : '', Number(st.bitrate) > 0 ? st.bitrate + 'K' : '']
    .filter(Boolean).join(' ');
  const where = [st.countrycode ? '' : st.country, meta].filter(Boolean).join(' · ');
  const band = h('span', { class: 'fl-band', text: cc, title: st.country || '' });
  band.style.background = c.bg;
  band.style.color = c.fg;
  return h('div', { class: 'fl-row', role: 'listitem', 'data-sfx': '', title: name }, [
    band,
    h('span', { class: 'fl-r-name', dir: 'auto', text: name }),
    h('span', { class: 'fl-r-meta', dir: 'auto', text: where, title: [st.country, meta].filter(Boolean).join(' · ') }),
    heart(st),
  ]);
}

function logRow(rec) {
  const c = S.ctx.ui.hashColor(rec.s || '');
  const d = new Date(rec.at);
  const when = Number.isFinite(d.getTime()) ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : '--:--';
  const band = h('span', { class: 'fl-band fl-band-time', text: when });
  band.style.background = c.bg;
  band.style.color = c.fg;
  return h('div', { class: 'fl-row fl-logrow', role: 'listitem', 'data-sfx': '', title: (rec.t || '') + ' — click to copy' }, [
    band,
    h('span', { class: 'fl-r-name', dir: 'auto', text: rec.t || '' }),
    h('span', { class: 'fl-r-meta', dir: 'auto', text: rec.s || '' }),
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
  if (!S.drawer) return;
  const sig = sigOf();
  if (!force && sig === S.listSig) return;
  S.listSig = sig;
  const box = S.F.listBox;
  const keep = force ? 0 : box.scrollTop;
  const n = S.list.render();
  if (!n) {
    const st = S.ctx.engine.getState().search;
    let hint = EMPTY[S.tab];
    if (S.tab === 'browse' && st.status === 'loading') hint = 'SEARCHING…';
    box.appendChild(h('div', { class: 'fl-empty', text: hint }));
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
  S.F.panel.setAttribute('aria-labelledby', `fl-tab-${id}`);
  S.F.listBox.setAttribute('aria-label', id === 'log' ? 'Song log (click copies)' : 'Stations');
  renderList(true);
  paintDrawer(S.ctx.engine.getState());
}

function afterFavChange() {
  if (S.list) {
    for (const r of S.list.rows()) {
      const b = r.querySelector('.fl-heart');
      if (!b) continue;
      const fav = S.ctx.store.favorites.some(f => uuidOf(f) === r.dataset.uuid);
      b.classList.toggle('on', fav);
      b.setAttribute('aria-pressed', fav ? 'true' : 'false');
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
    else if (s.status === 'emergency') c = `EMERGENCY · ${s.count}`;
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

function paint(st) {
  if (!S) return;
  const F = S.F;
  const name = st.station ? st.station.name || '' : '';
  const song = songText(st);
  const word = statusWord(st);
  const latched = st.transport === 'onair' || st.transport === 'tuning';
  const cur = S.ctx.store.current;

  F.root.dataset.transport = st.transport;
  F.root.classList.toggle('has-station', !!st.station);

  /* amber window */
  setText(F.station, name);
  F.station.title = name;
  setText(F.song, song);
  F.song.title = song;
  F.song.classList.toggle('fl-nosong', song === NO_TITLE);
  setText(F.status, word);
  F.status.title = st.statusText || word;
  F.status.dataset.kind = st.notice ? 'notice' : st.transport;
  const meta = st.station ? [st.meta, st.localTime].filter(Boolean).join(' · ') : '';
  setText(F.meta, meta);
  F.meta.title = st.station && st.localTime ? `${st.meta || ''} · station local time ${st.localTime}` : meta;

  /* keys */
  setPressed(F.play, latched);
  F.play.setAttribute('aria-label', latched ? 'Pause' : 'Play');
  setPressed(F.mute, !!st.muted);
  const sl = st.sleep || {};
  setPressed(F.sleep, !!sl.active);
  F.sleep.title = sl.active ? `Sleep in ${S.ctx.engine.sleep.fmtSleep(sl.remaining)} — ${SLEEP_HINT}` : SLEEP_HINT;
  setText(F.sleepCap, sl.active ? `SLEEP ${pad2(Math.max(1, Math.ceil(sl.remaining / 60)))}` : '');
  F.list.setAttribute('aria-expanded', S.drawer ? 'true' : 'false');
  F.list.disabled = S.mini;
  F.list.title = S.mini ? 'Leave mini mode to open the station list' : (S.drawer ? 'Close the station list' : 'Open the station list');

  /* chrome */
  setPressed(F.pin, !!st.pinned);
  F.fav.disabled = !cur;
  const fav = !!cur && isFav(cur);
  setPressed(F.fav, fav);
  F.fav.setAttribute('aria-label', fav ? 'Remove current station from favourites' : 'Add current station to favourites');
  setText(F.mini, S.mini ? 'FULL' : 'MINI');
  F.mini.setAttribute('aria-label', S.mini ? 'Leave mini mode' : 'Mini mode');
  F.mini.title = S.mini ? 'Leave mini mode (same size)' : 'Mini mode (same size)';

  /* drum */
  const presets = st.presets || [];
  F.presets.forEach((b, i) => {
    const p = presets[i];
    b.classList.toggle('filled', !!p);
    b.classList.toggle('on', st.activePreset === i);
    setPressed(b, st.activePreset === i);
    b.setAttribute('aria-label', p ? `Preset ${i + 1}: ${p.name || 'station'}` : `Preset ${i + 1} (empty — right-click or hold to store)`);
    b.title = p ? `P${i + 1} · ${p.name || ''}` : `P${i + 1} empty — right-click or hold to store the current station`;
    b.lastChild.style.background = p ? S.ctx.ui.hashColor(uuidOf(p)).bg : '';
  });

  /* volume */
  if (S.knob) S.knob.set(st.volume);
  F.wheel.style.setProperty('--fl-vol', String(st.volume));
  // the wheel is pixel art: the ridges and the level ladder move in whole
  // 2 px / 4 px steps (23 positions), never by a fraction of a pixel
  F.wheel.style.setProperty('--fl-vstep', String(Math.round(st.volume * 22 / 100)));
  F.wheel.setAttribute('aria-valuetext', st.muted ? `${st.volume} (muted)` : String(st.volume));
  F.wheel.classList.toggle('muted', !!st.muted);

  if (S.drawer) paintDrawer(st);
}

/* ---------------------------------------------------------------- */
/* the skin object                                                   */
/* ---------------------------------------------------------------- */

export default {
  id: 'flip',
  label: 'FLIP',
  contract: 1,
  finishes: FINISHES,
  geometry: {
    full: { w: 560, h: 210, resize: 'none' },
    mini: { w: 560, h: 210 },          // FLIP is its own mini: same size
    drawer: { h: 320 },
    minFull: { w: 560, h: 210 },
  },

  mount(root, ctx) {
    const on = (el, type, fn, opts = {}) => el.addEventListener(type, fn, { ...opts, signal: ctx.signal });
    S = { ctx, root, drawer: false, mini: false, tab: 'browse', listSig: '', finish: null, hhmm: '', flipTimers: new Set() };
    const flipTimers = S.flipTimers;
    ctx.signal.addEventListener('abort', () => { for (const id of flipTimers) clearTimeout(id); flipTimers.clear(); });
    root.classList.add('fl-host');
    S.F = build(ctx, on);
    S.cards = S.F.cards;
    S.knob = makeWheel(ctx, S.F.wheel, on);
    S.list = ctx.ui.stationList(S.F.listBox, items, {
      layout: 'rows',
      row: (st, i) => {
        const r = S.tab === 'log' ? logRow(st, i) : stationRow(st, i);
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
    tickClock();
    const iv = setInterval(tickClock, 1000);
    ctx.signal.addEventListener('abort', () => clearInterval(iv));
    paint(ctx.engine.getState());
  },

  unmount() { S = null; },

  /* same device in both modes: only the MINI/FULL label and the LIST key
     change (the host already closed the drawer before entering mini) */
  setMini(on) {
    if (!S) return;
    S.mini = !!on;
    S.root.classList.toggle('fl-is-mini', S.mini);
    paint(S.ctx.engine.getState());
  },

  setDrawer(open) {
    if (!S) return;
    S.drawer = !!open;
    S.F.drawer.hidden = !S.drawer;
    S.F.root.classList.toggle('fl-open', S.drawer);
    if (S.drawer) {
      const lists = S.ctx.engine.search.getFilterLists();
      if (!lists.countries.length || lists.failed) {
        const ctx = S.ctx;
        Promise.resolve(ctx.engine.search.loadFilters()).then(() => { if (S && S.ctx === ctx) fillFilters(); }, () => {});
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

  /* the drum is FLIP's main control, so ←/→ step presets whenever the list
     is closed (CONCEPTS §0.4: "in skins whose main control is a dial/drum") */
  keyContext() {
    const open = !!(S && S.drawer && !S.mini);
    return { listFocused: open, mini: !!S && !open };
  },

  keyActions: {
    cursorMove(d) { if (S && S.list && S.drawer && !S.mini) S.list.cursorMove(d); },
    cursorPlay() { if (S && S.list && S.drawer && !S.mini) S.list.cursorPlay(); },
  },
};
