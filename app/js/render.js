/* render.js — builds every dynamic list: browse rows, presets, history, tabs.
   CONTRACT: user content is ALWAYS set via textContent (never innerHTML) —
   station names come from a public database. Playback is requested by
   dispatching `new CustomEvent('rr:play', { detail: station })`; this module
   must not import audio.js (audio imports render, not the other way round). */

import { el, $ } from './dom.js';
import { store, search, uuidOf, isFav, toggleFavorite, save, LS } from './state.js';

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

function showStationMenu(e, st) {
  e.preventDefault();
  e.stopPropagation();
  closeStationMenu();
  const url = st.url_resolved || st.url || '';
  const home = (st.homepage || '').trim();
  const menu = document.createElement('div');
  menu.id = 'stationMenu';
  const item = (label, fn, disabled) => {
    const b = document.createElement('button');
    b.className = 'menu-item';
    b.textContent = label;
    if (disabled) { b.disabled = true; return b; }
    b.addEventListener('click', () => { closeStationMenu(); fn(); });
    return b;
  };
  menu.appendChild(item('COPY STREAM URL', () => copyText(url), !url));
  menu.appendChild(item('OPEN HOMEPAGE', () => openHomepage(home), !home));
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

  const meta = document.createElement('div');
  meta.className = 'row-meta';
  const heart = document.createElement('button');
  heart.className = 'heart' + (isFav(st) ? ' on' : '');
  heart.title = 'preset';
  heart.textContent = '\u2665';
  heart.addEventListener('click', e => { e.stopPropagation(); toggleFav(st); });
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = st.bitrate ? st.bitrate + 'K' : (st.codec || 'RADIO');
  meta.append(badge, heart);

  row.append(num, eq, main, meta);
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
  el.hits.textContent = 'STATIONS: ' + search.stations.length + (more ? '+' : '');
}

export function refreshActiveRows() {
  const cu = uuidOf(store.current);
  const playing = !!cu && store.playing;
  document.querySelectorAll('.row').forEach(r => {
    const active = !!cu && r.dataset.uuid === cu;
    r.classList.toggle('active', active);
    r.classList.toggle('playing', active && playing);
  });
  document.querySelectorAll('.preset').forEach(p => {
    p.classList.toggle('active', !!cu && p.dataset.uuid === cu);
  });
  // tuning from Presets/History brings the station into view in Browse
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

/* ---- favorites / presets ---- */

function toggleFav(st) {
  const added = toggleFavorite(st);
  renderPresets();
  const u = uuidOf(st);
  document.querySelectorAll('.row').forEach(r => {
    if (r.dataset.uuid === u) {
      const h = r.querySelector('.heart');
      if (h) h.classList.toggle('on', added);
    }
  });
}

export function renderPresets() {
  el.presetGrid.innerHTML = '';
  el.presetCount.textContent = String(store.favorites.length);
  store.favorites.slice(0, 8).forEach((st, i) => {
    const b = document.createElement('button');
    b.className = 'preset';
    b.dataset.uuid = st.uuid;
    b.innerHTML =
      '<span class="p-num">P' + (i + 1) + '</span>' +
      '<span class="p-x" title="remove">\u2715</span>' +
      '<div class="p-name"></div><div class="p-sub"></div>';
    b.querySelector('.p-name').textContent = st.name || 'UNKNOWN';
    const firstTag = (st.tags || '').split(',')[0].trim();
    b.querySelector('.p-sub').textContent = [st.countrycode, firstTag].filter(Boolean).join(' ');
    b.addEventListener('click', e => {
      if (e.target.classList.contains('p-x')) {
        store.favorites = store.favorites.filter(f => uuidOf(f) !== uuidOf(st));
        save(LS.fav, store.favorites);
        renderPresets();
        return;
      }
      play(st);
    });
    b.addEventListener('contextmenu', withMenu(st));
    el.presetGrid.appendChild(b);
  });
  for (let i = store.favorites.length; i < 8; i++) {
    const e = document.createElement('div');
    e.className = 'preset empty';
    e.textContent = 'P' + (i + 1) + ' \u2014 EMPTY';
    el.presetGrid.appendChild(e);
  }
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

/* ---- tabs ---- */

export function initTabs() {
  el.tabs.addEventListener('click', e => {
    const btn = e.target.closest('.tab');
    if (!btn) return;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === btn));
    ['browse', 'presets', 'history'].forEach(v => {
      $('view-' + v).classList.toggle('hidden', v !== btn.dataset.tab);
    });
    // the search bar only affects the Browse list
    $('searchGrp').classList.toggle('hidden', btn.dataset.tab !== 'browse');
    if (btn.dataset.tab === 'presets') renderPresets();
    if (btn.dataset.tab === 'history') renderHistory();
  });

  el.btnClearHist.addEventListener('click', () => {
    store.history = [];
    save(LS.hist, store.history);
    renderHistory();
  });
}
