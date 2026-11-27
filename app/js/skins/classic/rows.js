/* skins/classic/rows.js — CLASSIC's lists and preset strip (skin-evolution
   T1.6; DOM code moved here unchanged from render.js): the browse / FAVES /
   history row template, LOG + TAPE rows, the P1–P8 strip (hold-to-store,
   right-click slot menu, 'Pn SET' flash), the mini seek label, tabs,
   CLEAR history and the STATIONS counter.
   CONTRACT: lists are ui/stationlist.js instances; user content only via
   textContent (innerHTML = static hint strings only). Slot / favourite
   commands are engine/presets.js; it repaints through the painter registered
   here at import time. Invariant 9: updateHits() is the ONLY writer of
   el.hits; the '+' comes from the snapshot's search.hasMore. */

import { el, $ } from '../../dom.js';
import { store, search, uuidOf, save, LS, presetOf } from '../../state.js';
import { getState } from '../../engine/snapshot.js';
import {
  setPainter, storePreset, clearPreset, toggleFavorite,
} from '../../engine/presets.js';
import {
  createStationList, heartButton, syncHearts, markActive,
  showMenuAt, menuItem, copyText, openHomepage, play,
} from '../../ui/stationlist.js';

/* ---- the row template (browse, FAVES, history) ---- */

function stationRow(st, i) {
  const row = document.createElement('div');
  row.className = 'row';
  row.dataset.uuid = uuidOf(st);

  const num = document.createElement('div');
  num.className = 'row-num';
  num.textContent = String(i + 1).padStart(2, '0');

  // animated EQ glyph swaps in for the rank number while this row plays
  const eq = document.createElement('div');
  eq.className = 'row-eq';
  for (let b = 0; b < 3; b++) eq.appendChild(document.createElement('i'));

  // station logo (radio-browser `favicon`); the 20px slot is ALWAYS present so
  // rows with no favicon keep the same layout (B11) — broken images just
  // leave the slot empty
  const slot = document.createElement('div');
  slot.className = 'row-logo';
  if (st.favicon) {
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = '';
    img.src = st.favicon;
    img.addEventListener('error', () => img.remove());
    slot.appendChild(img);
  }
  row.appendChild(slot);

  const main = document.createElement('div');
  main.className = 'row-main';
  const name = document.createElement('div');
  name.className = 'row-name';
  name.textContent = st.name || 'UNKNOWN STATION';
  const sub = document.createElement('div');
  sub.className = 'row-sub';
  const tagList = (st.tags || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 3).join(' / ');
  sub.textContent = ((st.country || '').toUpperCase()) + (tagList ? ' · ' + tagList : '');
  main.append(name, sub);

  // wide table columns (CSS hides them in compact, hides the sub line wide)
  const colCountry = document.createElement('span');
  colCountry.className = 'col col-country';
  colCountry.textContent = (st.country || '').toUpperCase();
  const colGenre = document.createElement('span');
  colGenre.className = 'col col-genre';
  colGenre.textContent = (st.tags || '').split(',').map(s => s.trim()).filter(Boolean)[0] || '';

  const meta = document.createElement('div');
  meta.className = 'row-meta';
  const heart = heartButton(st, toggleFavorite);
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = st.bitrate ? st.bitrate + 'K' : (st.codec || 'RADIO');
  meta.append(badge, heart);

  row.append(num, eq, main, colCountry, colGenre, meta);
  return row;
}

const browse = createStationList(el.list, () => search.stations, {
  layout: 'rows', row: stationRow,
  empty: '<div class="hint">NO SIGNAL — TRY ANOTHER FREQUENCY</div>',
});
const faves = createStationList(el.faveList, () => store.favorites, {
  layout: 'rows', row: stationRow,
  empty: '<div class="hint">NO FAVORITES YET — TAP ♥ IN BROWSE</div>',
});
const history = createStationList(el.historyList, () => store.history, {
  layout: 'rows', row: stationRow,
  empty: '<div class="hint">NOTHING ON THE TAPE YET</div>',
});

/* ---- browse list ---- */

export function renderList() {
  browse.render();
  updateHits();
  refreshActiveRows();
  watchFit();
  fitList();
}

/* ---- whole rows only (T8.1 bug 4) ----
   The list keeps its full box (the layout budget is unchanged), but the
   strip below the last whole row is clipped away (clip-path), so the list
   footer never cuts a row in half; the same strip is added as bottom
   padding (scrolling to the end still shows the last row whole) and as the
   scrollbar track's bottom margin (--row-rem, style.css). Row height is
   untouched. Re-fit whenever the Browse view resizes (window, theme,
   drawer, tab switch back) and once the fonts have settled. */
let fitObs = null;

function fitList() {
  const list = el.list;
  const view = list.parentElement;
  list.style.clipPath = '';
  list.style.paddingBottom = '';
  list.style.removeProperty('--row-rem');
  if (document.body.classList.contains('mini') || view.classList.contains('hidden')) return;
  const rows = list.querySelectorAll('.row');
  if (rows.length < 2) return;
  const pitch = rows[1].getBoundingClientRect().top - rows[0].getBoundingClientRect().top;
  const avail = list.clientHeight;
  if (!(pitch > 0) || avail <= 0 || list.scrollHeight <= avail + 0.5) return;   // nothing cut
  const rem = avail - Math.max(1, Math.floor((avail + 0.5) / pitch)) * pitch;
  if (rem < 0.5) return;
  list.style.clipPath = 'inset(0 0 ' + rem + 'px 0)';
  list.style.paddingBottom = rem + 'px';
  list.style.setProperty('--row-rem', rem + 'px');
}

function watchFit() {
  if (fitObs || typeof ResizeObserver === 'undefined') return;
  fitObs = new ResizeObserver(() => fitList());
  fitObs.observe(el.list.parentElement);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitList);
}

/* single source of truth for the STATIONS counter; '+' means MORE is available */
export function updateHits() {
  const more = !!getState().search.hasMore;
  el.hits.textContent = search.stations.length + (more ? '+' : '');
}

export function refreshActiveRows() {
  const cu = uuidOf(store.current);
  const playing = !!cu && store.playing;
  markActive(document.querySelectorAll('.row'), store.current, playing);
  // preset strip: lamp + pressed-in key for the loaded station
  document.querySelectorAll('.pkey').forEach(k => {
    const p = store.presets[Number(k.dataset.idx)];
    const active = !!cu && !!p && p.uuid === cu;
    k.classList.toggle('active', active);
    k.classList.toggle('latched', active && playing);
  });
  updateSeek();
  // tuning from FAVES/History brings the station into view in Browse
  if (cu) el.list.querySelector('.row.active')?.scrollIntoView({ block: 'nearest' });
}

/* ---- keyboard cursor (ArrowUp/ArrowDown on the Browse tab) ---- */

export function cursorMove(delta) { browse.cursorMove(delta); }

export function cursorPlay() { browse.cursorPlay(); }

/* ---- preset slots (D3/D4): 8 fixed keys, stored stations ---- */

/* flash "Pn SET" on the LCD status line, then restore (the engine owns it) */
function flashStored(idx) {
  document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'P' + (idx + 1) + ' SET', kind: 'pause' } }));
  setTimeout(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { restore: true } })), 1200);
}

function slotMenu(e, idx) {
  const p = store.presets[idx];
  showMenuAt(e, menu => {
    menu.appendChild(menuItem('STORE CURRENT STATION', () => storePreset(idx), !store.current));
    menu.appendChild(menuItem('CLEAR SLOT', () => clearPreset(idx), !p));
    if (p) {
      const url = p.url_resolved || '';
      const home = (p.homepage || '').trim();
      menu.appendChild(menuItem('COPY STREAM URL', () => copyText(url), !url));
      menu.appendChild(menuItem('OPEN HOMEPAGE', () => openHomepage(home), !home));
    }
  });
}

export function renderStrip() {
  el.presetStrip.innerHTML = '';
  el.presetCount.textContent = String(store.favorites.length);
  store.presets.forEach((p, i) => {
    const b = document.createElement('button');
    b.className = 'pkey' + (p ? '' : ' empty');
    b.dataset.idx = String(i);
    b.title = p ? (p.name + ' — right-click / hold to replace') : 'empty — right-click / hold to store here';
    const lamp = document.createElement('span');
    lamp.className = 'p-lamp';
    const tag = document.createElement('span');
    tag.className = 'p-tag';
    tag.textContent = 'P' + (i + 1);
    b.append(lamp, tag);
    if (p) {
      const nm = document.createElement('span');
      nm.className = 'p-name';
      nm.textContent = p.name || 'UNKNOWN';
      b.appendChild(nm);
    } else {
      const dash = document.createElement('span');
      dash.className = 'p-empty';
      dash.textContent = '--';   // T8.2: one recessed empty-slot style
      const hint = document.createElement('span');
      hint.className = 'p-hint';
      hint.textContent = 'HOLD TO STORE';
      b.append(dash, hint);
    }
    // click tunes; right-click opens the slot menu; a 550 ms hold stores
    let holdTimer = null;
    let held = false;
    b.addEventListener('pointerdown', () => {
      held = false;
      holdTimer = setTimeout(() => { held = true; storePreset(i); }, 550);
    });
    const cancelHold = () => { clearTimeout(holdTimer); };
    b.addEventListener('pointerup', cancelHold);
    b.addEventListener('pointerleave', cancelHold);
    b.addEventListener('pointercancel', cancelHold);
    b.addEventListener('click', () => {
      if (held) { held = false; return; }
      if (p) play(p);
    });
    b.addEventListener('contextmenu', e => slotMenu(e, i));
    el.presetStrip.appendChild(b);
  });
  refreshActiveRows();
}

/* ---- mini seek label: `P3 · STATION NAME` ---- */

export function updateSeek() {
  if (!store.presets.some(Boolean)) {
    el.seekLabel.textContent = 'NO PRESETS — HOLD A SLOT KEY TO STORE';
    return;
  }
  if (!store.current) {
    el.seekLabel.textContent = 'PICK A PRESET';
    return;
  }
  const i = presetOf(store.current);
  el.seekLabel.textContent = (i >= 0 ? 'P' + (i + 1) + ' · ' : '') + store.current.name.toUpperCase();
}

/* ---- favorites (FAVES tab: all of them, append-ordered) ---- */

export function renderFaves() {
  if (faves.render()) refreshActiveRows();
}

/* ---- history ---- */

export function renderHistory() {
  history.render();
}

/* ---- LOG: tape of heard song titles (Phase 3; click a row to copy) ---- */

const two = n => String(n).padStart(2, '0');

export function renderLog() {
  el.logList.innerHTML = '';
  if (!store.songs.length) {
    el.logList.innerHTML = '<div class="hint">NO SONGS ON THE TAPE YET</div>';
  } else {
    store.songs.forEach((song, i) => {
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'row-main';
      const title = document.createElement('div');
      title.className = 'row-name';
      title.textContent = '♪ ' + song.t;
      const sub = document.createElement('div');
      sub.className = 'row-sub';
      const d = new Date(song.at || 0);
      sub.textContent = [song.s, two(d.getHours()) + ':' + two(d.getMinutes())].filter(Boolean).join(' · ');
      main.append(title, sub);
      row.appendChild(main);
      row.title = 'click to copy the title';
      row.addEventListener('click', () => copySong(song.t));
      el.logList.appendChild(row);
    });
  }
  renderTape();
}

/* click → clipboard + COPIED flash (shared by the LOG tab and the B2 tape) */
function copySong(title) {
  copyText(title);
  document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'COPIED ✓', kind: 'pause' } }));
  setTimeout(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { restore: true } })), 1000);
}

/* B2 TAPE LOG aside: the newest six entries, always current */
function renderTape() {
  el.tapeList.innerHTML = '';
  if (!store.songs.length) {
    el.tapeList.innerHTML = '<div class="tape-empty">TAPE IS BLANK</div>';
    return;
  }
  store.songs.slice(0, 6).forEach(song => {
    const row = document.createElement('div');
    row.className = 'tape-row';
    const t = document.createElement('span');
    t.className = 'tape-song';
    t.textContent = '♪ ' + song.t;
    const when = document.createElement('span');
    when.className = 'tape-when';
    const d = new Date(song.at || 0);
    when.textContent = two(d.getHours()) + ':' + two(d.getMinutes());
    row.append(t, when);
    row.title = 'click to copy the title';
    row.addEventListener('click', () => copySong(song.t));
    el.tapeList.appendChild(row);
  });
}

/* ---- tabs ---- */

export function initTabs() {
  el.tabs.addEventListener('click', e => {
    const btn = e.target.closest('.tab');
    if (!btn) return;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === btn));
    ['browse', 'faves', 'history', 'log'].forEach(v => {
      $('view-' + v).classList.toggle('hidden', v !== btn.dataset.tab);
    });
    // the search bar only affects the Browse list
    $('searchGrp').classList.toggle('hidden', btn.dataset.tab !== 'browse');
    if (btn.dataset.tab === 'faves') renderFaves();
    if (btn.dataset.tab === 'history') renderHistory();
    if (btn.dataset.tab === 'log') renderLog();
  });

  el.btnClearHist.addEventListener('click', () => {
    store.history = [];
    save(LS.hist, store.history);
    renderHistory();
  });
}

/* ---- engine/presets.js painter ---- */

setPainter({
  presetsChanged() { renderStrip(); },
  stored(idx) { flashStored(idx); },
  favoritesChanged(st) {
    el.presetCount.textContent = String(store.favorites.length);
    if (!$('view-faves').classList.contains('hidden')) renderFaves();
    syncHearts(document.querySelectorAll('.row'), st);
  },
});
