/* render.js — builds every dynamic list: browse rows, the P1–P8 preset
   strip, FAVES, history, tabs and the mini seek label.
   CONTRACT: user content is ALWAYS set via textContent (never innerHTML) —
   station names come from a public database. Playback is requested by
   dispatching `new CustomEvent('rr:play', { detail: station })`; this module
   must not import audio.js (audio imports render, not the other way round). */

import { el, $ } from './dom.js';
import { store, search, uuidOf, isFav, toggleFavorite, save, LS, setPreset, presetOf } from './state.js';

const play = st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st }));

/* ---- right-click station menu (copy stream URL / open homepage) ---- */

function openHomepage(url) {
  const u = /^https?:\/\//i.test(url) ? url : 'https://' + url;
  // Tauri: opener plugin; plain browser (tests/dev): window.open
  const opener = window.__TAURI__ && window.__TAURI__.opener;
  if (opener && opener.openUrl) opener.openUrl(u, undefined).catch(() => window.open(u, '_blank'));
  else window.open(u, '_blank');
}

/* exported for the service panel's backup export (service.js) */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // insecure-context fallback
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

function closeStationMenu() {
  document.getElementById('stationMenu')?.remove();
}

function menuItem(label, fn, disabled) {
  const b = document.createElement('button');
  b.className = 'menu-item';
  b.textContent = label;
  if (disabled) { b.disabled = true; return b; }
  b.addEventListener('click', () => { closeStationMenu(); fn(); });
  return b;
}

function showMenuAt(e, buildItems) {
  e.preventDefault();
  e.stopPropagation();
  closeStationMenu();
  const menu = document.createElement('div');
  menu.id = 'stationMenu';
  buildItems(menu);
  document.body.appendChild(menu);
  menu.style.left = Math.max(4, Math.min(e.clientX, innerWidth - menu.offsetWidth - 6)) + 'px';
  menu.style.top = Math.max(4, Math.min(e.clientY, innerHeight - menu.offsetHeight - 6)) + 'px';
  // defer so this very event can't close it; any click / Escape dismisses
  setTimeout(() => {
    addEventListener('click', closeStationMenu, { once: true });
    addEventListener('contextmenu', closeStationMenu, { once: true });
    addEventListener('keydown', ev => { if (ev.key === 'Escape') closeStationMenu(); }, { once: true });
  }, 0);
}

function showStationMenu(e, st) {
  const url = st.url_resolved || st.url || '';
  const home = (st.homepage || '').trim();
  showMenuAt(e, menu => {
    menu.appendChild(menuItem('COPY STREAM URL', () => copyText(url), !url));
    menu.appendChild(menuItem('OPEN HOMEPAGE', () => openHomepage(home), !home));
  });
}

const withMenu = st => e => showStationMenu(e, st);

/* ---- browse list ---- */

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
  sub.textContent = ((st.country || '').toUpperCase()) + (tagList ? ' \u00B7 ' + tagList : '');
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
  const heart = document.createElement('button');
  heart.className = 'heart' + (isFav(st) ? ' on' : '');
  heart.title = 'favorite';
  heart.textContent = '\u2665';
  heart.addEventListener('click', e => { e.stopPropagation(); toggleFav(st); });
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = st.bitrate ? st.bitrate + 'K' : (st.codec || 'RADIO');
  meta.append(badge, heart);

  row.append(num, eq, main, colCountry, colGenre, meta);
  row.addEventListener('click', () => play(st));
  row.addEventListener('contextmenu', withMenu(st));
  return row;
}

export function renderList() {
  el.list.innerHTML = '';
  cursorIdx = -1;
  if (!search.stations.length) {
    el.list.innerHTML = '<div class="hint">NO SIGNAL \u2014 TRY ANOTHER FREQUENCY</div>';
  } else {
    search.stations.forEach((st, i) => el.list.appendChild(stationRow(st, i)));
  }
  updateHits();
  refreshActiveRows();
}

/* single source of truth for the STATIONS counter; '+' means MORE is available */
export function updateHits() {
  const more = !el.btnMore.classList.contains('hidden');
  el.hits.textContent = search.stations.length + (more ? '+' : '');
}

export function refreshActiveRows() {
  const cu = uuidOf(store.current);
  const playing = !!cu && store.playing;
  document.querySelectorAll('.row').forEach(r => {
    const active = !!cu && r.dataset.uuid === cu;
    r.classList.toggle('active', active);
    r.classList.toggle('playing', active && playing);
  });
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

let cursorIdx = -1;

export function cursorMove(delta) {
  const rows = [...el.list.querySelectorAll('.row')];
  if (!rows.length) return;
  cursorIdx = Math.min(rows.length - 1, Math.max(0, cursorIdx + delta));
  rows.forEach((r, i) => r.classList.toggle('selected', i === cursorIdx));
  rows[cursorIdx].scrollIntoView({ block: 'nearest' });
}

export function cursorPlay() {
  const st = search.stations[cursorIdx];
  if (st) play(st);
}

/* ---- preset slots (D3/D4): 8 fixed keys, stored stations ---- */

/* flash "Pn SET" on the LCD status line, then restore (audio.js owns it) */
function flashStored(idx) {
  document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'P' + (idx + 1) + ' SET', kind: 'pause' } }));
  setTimeout(() => document.dispatchEvent(new CustomEvent('rr:status', { detail: { restore: true } })), 1200);
}

export function storePreset(idx) {
  if (!store.current || !store.current.url_resolved) return false;
  setPreset(idx, store.current);
  renderStrip();
  flashStored(idx);
  return true;
}

export function clearPreset(idx) {
  setPreset(idx, null);
  renderStrip();
}

/* ◀/▶ (and ←/→ in mini): step to the next stored slot, wrapping */
export function stepPreset(dir) {
  const stored = store.presets.map((p, i) => p ? i : -1).filter(i => i >= 0);
  if (!stored.length) return;
  const cur = presetOf(store.current);
  let at = stored.indexOf(cur);
  at = at < 0 ? 0 : (at + dir + stored.length) % stored.length;
  play(store.presets[stored[at]]);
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
    b.title = p ? (p.name + ' \u2014 right-click / hold to replace') : 'empty \u2014 right-click / hold to store here';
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
      dash.textContent = '\u2014';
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
    el.seekLabel.textContent = 'NO PRESETS \u2014 HOLD A SLOT KEY TO STORE';
    return;
  }
  if (!store.current) {
    el.seekLabel.textContent = 'PICK A PRESET';
    return;
  }
  const i = presetOf(store.current);
  el.seekLabel.textContent = (i >= 0 ? 'P' + (i + 1) + ' \u00B7 ' : '') + store.current.name.toUpperCase();
}

/* ---- favorites (FAVES tab: all of them, append-ordered) ---- */

function toggleFav(st) {
  toggleFavorite(st);
  el.presetCount.textContent = String(store.favorites.length);
  if (!$('view-faves').classList.contains('hidden')) renderFaves();
  const u = uuidOf(st);
  document.querySelectorAll('.row').forEach(r => {
    if (r.dataset.uuid === u) {
      const h = r.querySelector('.heart');
      if (h) h.classList.toggle('on', isFav(st));
    }
  });
}

export function renderFaves() {
  el.faveList.innerHTML = '';
  if (!store.favorites.length) {
    el.faveList.innerHTML = '<div class="hint">NO FAVORITES YET \u2014 TAP \u2665 IN BROWSE</div>';
    return;
  }
  store.favorites.forEach((st, i) => el.faveList.appendChild(stationRow(st, i)));
  refreshActiveRows();
}

/* ---- history ---- */

export function renderHistory() {
  el.historyList.innerHTML = '';
  if (!store.history.length) {
    el.historyList.innerHTML = '<div class="hint">NOTHING ON THE TAPE YET</div>';
    return;
  }
  store.history.forEach((st, i) => el.historyList.appendChild(stationRow(st, i)));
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
      title.textContent = '\u266A ' + song.t;
      const sub = document.createElement('div');
      sub.className = 'row-sub';
      const d = new Date(song.at || 0);
      sub.textContent = [song.s, two(d.getHours()) + ':' + two(d.getMinutes())].filter(Boolean).join(' \u00B7 ');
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
  document.dispatchEvent(new CustomEvent('rr:status', { detail: { text: 'COPIED \u2713', kind: 'pause' } }));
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
    t.textContent = '\u266A ' + song.t;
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
