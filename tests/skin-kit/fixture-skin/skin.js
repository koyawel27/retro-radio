/* Skin-kit FIXTURE SKIN (T2.4) — never part of the app. Served by the kit
   through page.route at /__skinkit/fixture-skin/* and registered with the
   test-only registerSkin(). It implements every SKIN-CONTRACT §7 role
   HONESTLY through ctx, so the shared skin kit can run green before any real
   device skin exists and proves each kit check can pass.

   The id comes from the URL so one module serves several registry entries:
     skin.js?id=kitfix                 the skin under test
     skin.js?id=kitalt                 a second device skin (continuity hops)
     skin.js?id=kitthrow&fault=mount   throws inside mount() after building half
     skin.js?id=kitbad&fault=contract  contract 2 → refused by validation
     skin.js?id=kitbig&fault=large     3900×3900 → refused by the fit check
   Browse results are read from state.js `search` (ctx has no accessor for
   them — see README "contract gaps"). Everything else goes through ctx. */

import { search } from '/js/state.js';

const params = new URL(import.meta.url).searchParams;
const ID = params.get('id') || 'kitfix';
const FAULT = params.get('fault') || '';

const WORD = { onair: 'ON AIR', tuning: 'TUNING', standby: 'STANDBY', nosignal: 'NO SIGNAL' };
const NO_TITLE = 'No song title received';
const TABS = [['browse', 'BROWSE'], ['faves', 'FAVES'], ['history', 'HISTORY'], ['log', 'LOG']];
const SORTS = [['clickcount', 'POPULAR'], ['votes', 'VOTES'], ['name_asc', 'NAME A-Z'], ['name_desc', 'NAME Z-A']];
const RATES = [['', 'ANY KBPS'], ['64', '64+'], ['128', '128+'], ['192', '192+'], ['320', '320+']];

let ctx = null;
let ui = null;            // element refs of the mounted instance
let mini = false;
let drawer = false;
let tab = 'browse';
let list = null;
let lastSearch = '';
let angle = 0;
let lastT = 0;

function mk(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function btn(cls, text, rr, label, onClick) {
  const b = mk('button', 'kf-btn ' + cls, text);
  b.type = 'button';
  if (rr) b.dataset.rr = rr;
  if (label) b.setAttribute('aria-label', label);
  b.dataset.sfx = 'key';
  if (onClick) b.addEventListener('click', onClick, { signal: ctx.signal });
  return b;
}

const uuid = st => (st && (st.uuid || st.stationuuid)) || '';
const isFav = st => !!st && (ctx.store.favorites || []).some(f => uuid(f) === uuid(st));

/* user content only through textContent; the full text also goes into title */
function setText(el, text) {
  const t = text || '';
  if (el.textContent !== t) el.textContent = t;
  if (t) el.title = t; else el.removeAttribute('title');
}

function items() {
  if (tab === 'browse') return search.stations || [];
  if (tab === 'faves') return ctx.store.favorites || [];
  if (tab === 'history') return ctx.store.history || [];
  return ctx.store.songs || [];
}

function row(st) {
  const r = mk('div', 'kf-row');
  if (tab === 'log') {
    const name = mk('span', 'kf-row-name');
    setText(name, st.t);
    const sub = mk('span', 'kf-row-sub');
    setText(sub, st.s || '');
    r.dataset.uuid = 'log-' + String(st.at || '');
    r.append(name, sub);
    return r;
  }
  const name = mk('span', 'kf-row-name');
  setText(name, st.name);
  const sub = mk('span', 'kf-row-sub');
  setText(sub, st.countrycode || st.country || '');
  const heart = btn('kf-heart' + (isFav(st) ? ' on' : ''), '♥', null, 'FAVOURITE', e => {
    e.stopPropagation();
    ctx.engine.toggleFavorite(st);
    paintList();
    paint(ctx.engine.getState());
  });
  r.append(name, sub, heart);
  return r;
}

function paintList() {
  if (!list || !drawer) return;
  list.render();
}

function fillSelect(sel, opts, value) {
  sel.replaceChildren(...opts.map(([v, l]) => {
    const o = mk('option', null, l);
    o.value = v;
    return o;
  }));
  sel.value = value || '';
}

function fillFilters() {
  const lists = ctx.engine.search.getFilterLists();
  fillSelect(ui.filters.country, [['', 'ALL COUNTRIES'], ...lists.countries.map(c => [c.code, c.name])], search.country);
  fillSelect(ui.filters.tag, [['', 'ALL GENRES'], ...lists.tags.map(t => [t.name, t.name])], search.tag);
  fillSelect(ui.filters.sort, SORTS, search.sort);
  fillSelect(ui.filters.bitrate, RATES, search.bitrate);
}

function paint(s) {
  if (!ui) return;
  ui.dev.dataset.transport = s.transport;
  setText(ui.station, s.station ? s.station.name : '');
  setText(ui.song, s.song ? s.song : (s.transport === 'onair' ? NO_TITLE : ''));
  ui.status.textContent = WORD[s.transport] || 'STANDBY';
  setText(ui.meta, [s.meta, s.localTime].filter(Boolean).join(' · '));
  ui.play.textContent = s.playing ? 'PAUSE' : 'PLAY';
  ui.play.setAttribute('aria-pressed', s.playing ? 'true' : 'false');
  ui.mute.setAttribute('aria-pressed', s.muted ? 'true' : 'false');
  ui.mute.classList.toggle('on', !!s.muted);
  ui.pin.setAttribute('aria-pressed', s.pinned ? 'true' : 'false');
  ui.pin.classList.toggle('on', !!s.pinned);
  const fav = isFav(ctx.store.current);
  ui.fav.setAttribute('aria-pressed', fav ? 'true' : 'false');
  ui.fav.classList.toggle('on', fav);
  ui.sleepTime.textContent = s.sleep.active ? ctx.engine.sleep.fmtSleep(s.sleep.remaining).replace('SLEEP ', '') : 'OFF';
  ui.knob.set(s.volume);
  s.presets.forEach((p, i) => {
    const b = ui.presets[i];
    b.classList.toggle('on', i === s.activePreset);
    setText(b.querySelector('.kf-preset-name'), p ? p.name : '—');
    b.setAttribute('aria-label', `P${i + 1}` + (p ? ' ' + p.name : ' EMPTY'));
  });
  ui.more.hidden = !s.search.hasMore;
  const key = `${s.search.status}:${s.search.count}`;
  if (key !== lastSearch) { lastSearch = key; if (tab === 'browse') paintList(); }
}

function build(root) {
  const dev = mk('div', 'kf');
  dev.dataset.transport = 'standby';

  /* title bar = drag region + window buttons (min/close only under Tauri) */
  const top = mk('div', 'kf-top');
  const drag = mk('div', 'kf-drag', 'KIT FIXTURE');
  drag.dataset.rr = 'drag';
  drag.setAttribute('data-tauri-drag-region', '');
  const picker = btn('kf-full', 'DEVICE', 'picker', 'DEVICE PICKER', e => ctx.ui.openPicker(e.currentTarget));
  const service = btn('kf-full', 'SVC', 'service', 'SERVICE', () => ctx.ui.openService());
  const pin = btn('kf-full', 'PIN', 'pin', 'PIN ON TOP', () => ctx.engine.window.togglePinned());
  const miniB = btn('', 'MINI', 'mini', 'MINI MODE', () => ctx.engine.window.toggleMini());
  const wmin = btn('kf-win', '_', null, 'MINIMISE', () => ctx.engine.window.minimize());
  const wclose = btn('kf-win', 'X', null, 'CLOSE', () => ctx.engine.window.close());
  top.append(drag, picker, service, pin, miniB, wmin, wclose);

  /* display */
  const station = mk('div', 'kf-station'); station.dataset.rr = 'station';
  const song = mk('div', 'kf-song'); song.dataset.rr = 'song';
  const status = mk('div', 'kf-status', 'STANDBY'); status.dataset.rr = 'status';
  const meta = mk('div', 'kf-meta'); meta.dataset.rr = 'meta';
  const lamp = mk('div', 'kf-lamp');
  const reel = mk('div', 'kf-reel');

  /* presets */
  const presetRow = mk('div', 'kf-presets');
  const presets = [];
  for (let i = 0; i < 8; i++) {
    const b = btn('kf-preset', null, 'preset', `P${i + 1}`, () => ctx.engine.tunePreset(i));
    b.dataset.slot = String(i);
    b.append(mk('span', 'kf-preset-num', `P${i + 1}`), mk('span', 'kf-preset-name', '—'));
    b.addEventListener('contextmenu', e => { e.preventDefault(); ctx.engine.storePreset(i); }, { signal: ctx.signal });
    let hold = 0;
    b.addEventListener('pointerdown', () => { hold = setTimeout(() => { hold = 0; ctx.engine.storePreset(i); }, 650); }, { signal: ctx.signal });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) {
      b.addEventListener(ev, () => { clearTimeout(hold); hold = 0; }, { signal: ctx.signal });
    }
    presets.push(b);
    presetRow.append(b);
  }

  /* keys */
  const keys = mk('div', 'kf-keys');
  const play = btn('', 'PLAY', 'play', 'PLAY / PAUSE', () => ctx.engine.toggle());
  const stop = btn('', 'STOP', 'stop', 'STOP', () => ctx.engine.stop());
  const mute = btn('kf-full', 'MUTE', 'mute', 'MUTE', () => ctx.engine.toggleMute());
  const fav = btn('kf-full kf-fav', '♥', 'fav', 'FAVOURITE', () => {
    if (ctx.store.current) ctx.engine.toggleFavorite(ctx.store.current);
    paint(ctx.engine.getState());
  });
  const scan = btn('kf-full', 'SCAN', 'scan', 'SCAN', () => ctx.engine.scan());
  const sleep = btn('kf-full kf-sleep', null, 'sleep', 'SLEEP', () => ctx.engine.sleep.cycle());
  const sleepTime = mk('span', 'kf-sleep-time', 'OFF');
  sleep.append(mk('span', 'kf-sleep-label', 'SLEEP'), sleepTime);
  sleep.addEventListener('contextmenu', e => { e.preventDefault(); ctx.ui.openSleep(e); }, { signal: ctx.signal });
  const browse = btn('kf-full', 'BROWSE', 'browse', 'BROWSE', () => ctx.setDrawer(!drawer));
  keys.append(play, stop, mute, fav, scan, sleep, browse);

  const knobEl = mk('div', 'kf-knob');
  knobEl.dataset.rr = 'volume';
  knobEl.append(mk('div', 'kf-knob-dot'));
  const knob = ctx.ui.knob(knobEl, {
    min: 0, max: 100, step: 1, value: ctx.engine.getState().volume, label: 'VOLUME',
    onChange: v => ctx.engine.setVolume(v),
  });

  /* drawer */
  const dr = mk('div', 'kf-drawer');
  const tabs = mk('div', 'kf-tabs');
  const tabBtns = TABS.map(([id, label]) => {
    const b = btn('kf-tab', label, 'tab', label, () => { tab = id; tabBtns.forEach(x => x.classList.toggle('on', x === b)); paintList(); });
    b.dataset.tab = id;
    b.setAttribute('role', 'tab');
    b.classList.toggle('on', id === tab);
    return b;
  });
  const q = mk('input', 'kf-search');
  q.type = 'search';
  q.dataset.rr = 'search';
  q.placeholder = 'SEARCH';
  q.setAttribute('aria-label', 'SEARCH STATIONS');
  q.value = search.query || '';
  q.addEventListener('keydown', e => { if (e.key === 'Enter') ctx.engine.search.setQuery(q.value); }, { signal: ctx.signal });
  q.addEventListener('change', () => ctx.engine.search.setQuery(q.value), { signal: ctx.signal });
  tabs.append(...tabBtns, q);
  const fl = mk('div', 'kf-filters');
  const filters = {};
  for (const [name, label] of [['country', 'COUNTRY'], ['tag', 'GENRE'], ['sort', 'SORT'], ['bitrate', 'BITRATE']]) {
    const s = mk('select', 'kf-filter');
    s.dataset.rr = 'filter';
    s.dataset.filter = name;
    s.setAttribute('aria-label', label);
    s.addEventListener('change', () => ctx.engine.search.setFilter(name, s.value), { signal: ctx.signal });
    filters[name] = s;
    fl.append(s);
  }
  const more = btn('kf-more', 'MORE', 'more', 'MORE STATIONS', () => ctx.engine.search.more());
  fl.append(more);
  const listEl = mk('div', 'kf-list');
  listEl.dataset.rr = 'list';
  dr.append(tabs, fl, listEl);

  dev.append(top, station, song, status, meta, lamp, reel, presetRow, keys, knobEl, dr);
  root.append(dev);

  ui = { dev, station, song, status, meta, reel, play, mute, pin, fav, sleepTime, presets, knob, more, filters, miniB };
  list = ctx.ui.stationList(listEl, items, {
    row,
    onPlay: st => { if (tab !== 'log') ctx.engine.play(st); },
    empty: '<div class="kf-empty">NOTHING HERE</div>',
  });
}

/* fault=dirty: one deliberate defect per kit check, so selftest.spec.mjs can
   prove every check is able to fail (each line names the check it trips) */
function dirty(root) {
  const dev = root.querySelector('.kf');
  const add = (html, css) => { const e = mk('div', 'kf-dirty'); e.style.cssText = 'position:absolute;' + css; e.textContent = html; dev.append(e); return e; };
  const rec = btn('', 'REC', null, null, () => {});                                  // honest: REC key
  rec.style.cssText = 'position:absolute;left:300px;top:300px;width:60px';
  const range = mk('input'); range.type = 'range'; range.setAttribute('aria-label', 'PITCH');  // honest: second slider
  range.style.cssText = 'position:absolute;left:380px;top:300px;width:100px';
  const unnamed = btn('', '', null, null, () => {});                                  // honest: no accessible name
  unnamed.style.cssText = 'position:absolute;left:500px;top:300px;width:30px';
  dev.append(rec, range, unnamed);
  add('TINY', 'left:20px;top:300px;font:6px "Press Start 2P",monospace');            // font floor
  add('A LONG STATIC CAPTION THAT DOES NOT FIT ITS BOX', 'left:20px;top:320px;width:90px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font:15px VT323');  // truncation outside a dynamic field
  add('undefined · · 0K', 'left:20px;top:345px;font:16px VT323');                     // stray values
  add('漢字漢字漢字', 'left:150px;top:345px;font:16px VT323;letter-spacing:-0.95em'); // missing-glyph heuristic
  add('', 'left:0;top:200px;width:200px;height:70px;background:transparent');         // covers PLAY/STOP/MUTE: hit test
  add('LOW INK', 'left:300px;top:345px;padding:2px 6px;font:16px VT323;color:#777;background:#666');  // measured contrast (~1.3:1)
  const scan = dev.querySelector('[data-rr="scan"]');                                  // overlap: SCAN over SLEEP
  scan.style.cssText = 'position:relative;left:40px';
  dev.querySelector('.kf-reel').style.animation = 'kf-blink 1s infinite';             // ungated CSS animation
  const song = dev.querySelector('[data-rr="song"]');
  const stationEl = dev.querySelector('[data-rr="station"]');
  const spoil = s => {
    song.textContent = s.song || NO_TITLE;                                             // "No song title received" in standby
    stationEl.removeAttribute('title');                                                // truncated without full text
  };
  ctx.engine.subscribe(spoil);
  spoil(ctx.engine.getState());
}

const skin = {
  id: ID,
  label: ID.toUpperCase(),
  contract: FAULT === 'contract' ? 2 : 1,
  finishes: [
    { id: 'graphite', label: 'GRAPHITE', vars: { '--kf-bg': '#23262b', '--kf-panel': '#14161a', '--kf-fg': '#e8e2c8', '--kf-accent': '#f0a020' } },
    { id: 'cream', label: 'CREAM', vars: { '--kf-bg': '#d9cfb4', '--kf-panel': '#2a2620', '--kf-fg': '#fff4d6', '--kf-accent': '#c0392b' } },
  ],
  geometry: FAULT === 'large'
    ? { full: { w: 3900, h: 3900, resize: 'none' }, mini: { w: 400, h: 110 }, drawer: { h: 240 }, minFull: { w: 3900, h: 3900 } }
    : { full: { w: 640, h: 380, resize: 'none' }, mini: { w: 400, h: 110 }, drawer: { h: 240 }, minFull: { w: 640, h: 380 } },

  mount(root, c) {
    ctx = c;
    mini = false; drawer = false; tab = 'browse'; lastSearch = ''; angle = 0; lastT = 0;
    build(root);
    if (FAULT === 'mount') throw new Error('kit fixture: throw in mount()');
    ctx.engine.subscribe(paint);
    paint(ctx.engine.getState());
    if (FAULT === 'dirty') dirty(root);
  },
  unmount() { ui = null; list = null; ctx = null; },
  frame(t) {
    if (!ui) return;
    const dt = lastT ? Math.min(100, t - lastT) : 16;
    lastT = t;
    angle = (angle + dt * 0.2) % 360;
    ui.reel.style.transform = `rotate(${angle.toFixed(1)}deg)`;
  },
  setMini(on) {
    mini = !!on;
    if (!ui) return;
    ui.dev.classList.toggle('mini', mini);
    ui.miniB.textContent = mini ? 'RESTORE' : 'MINI';
  },
  setDrawer(open) {
    drawer = !!open;
    if (!ui) return;
    ui.dev.classList.toggle('drawer', drawer);
    if (drawer) { fillFilters(); paintList(); }
  },
  setFinish() { /* the host sets the finish vars on the root; nothing else changes */ },
  keyContext() {
    const a = document.activeElement;
    return { listFocused: !!(ui && a && ui.dev.querySelector('.kf-list') && ui.dev.querySelector('.kf-list').contains(a)), mini };
  },
  keyActions: {
    cursorMove(d) { if (list) list.cursorMove(d); },
    cursorPlay() { if (list) list.cursorPlay(); },
  },
};

export default skin;
