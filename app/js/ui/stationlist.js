/* ui/stationlist.js — the shared station-list widget (skin-evolution T1.6,
   ARCHITECTURE.md §5). Any skin mounts it on a container with its own row
   template; CLASSIC is the first client (skins/classic/rows.js).
   CONTRACT: user content (names, tags, countries, URLs) only ever via
   textContent / properties — never innerHTML; the only innerHTML is the
   caller's static hint string for an empty list. Playback is requested with
   the 'rr:play' DOM event (invariant 3). Station ids via uuidOf (invariant 1).
   Also owns the station context menu (#stationMenu) and the clipboard /
   homepage helpers it uses. */

import { uuidOf, isFav } from '../state.js';

export const play = st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st }));

/* ---- clipboard / homepage ---- */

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

export function openHomepage(url) {
  const u = /^https?:\/\//i.test(url) ? url : 'https://' + url;
  // Tauri: opener plugin; plain browser (tests/dev): window.open
  const opener = window.__TAURI__ && window.__TAURI__.opener;
  if (opener && opener.openUrl) opener.openUrl(u, undefined).catch(() => window.open(u, '_blank'));
  else window.open(u, '_blank');
}

/* ---- context menu (#stationMenu) ---- */

let openMenu = null;

export function closeStationMenu() {
  if (openMenu) { openMenu.remove(); openMenu = null; }
}

export function menuItem(label, fn, disabled) {
  const b = document.createElement('button');
  b.className = 'menu-item';
  b.textContent = label;
  if (disabled) { b.disabled = true; return b; }
  b.addEventListener('click', () => { closeStationMenu(); fn(); });
  return b;
}

/* build a menu at the pointer: buildItems(menu) appends menuItem()s */
export function showMenuAt(e, buildItems) {
  e.preventDefault();
  e.stopPropagation();
  closeStationMenu();
  const menu = document.createElement('div');
  menu.id = 'stationMenu';
  buildItems(menu);
  document.body.appendChild(menu);
  openMenu = menu;
  menu.style.left = Math.max(4, Math.min(e.clientX, innerWidth - menu.offsetWidth - 6)) + 'px';
  menu.style.top = Math.max(4, Math.min(e.clientY, innerHeight - menu.offsetHeight - 6)) + 'px';
  // defer so this very event can't close it; any click / Escape dismisses
  setTimeout(() => {
    addEventListener('click', closeStationMenu, { once: true });
    addEventListener('contextmenu', closeStationMenu, { once: true });
    addEventListener('keydown', ev => { if (ev.key === 'Escape') closeStationMenu(); }, { once: true });
  }, 0);
}

/* the default row menu: COPY STREAM URL / OPEN HOMEPAGE */
export function showStationMenu(e, st) {
  const url = st.url_resolved || st.url || '';
  const home = (st.homepage || '').trim();
  showMenuAt(e, menu => {
    menu.appendChild(menuItem('COPY STREAM URL', () => copyText(url), !url));
    menu.appendChild(menuItem('OPEN HOMEPAGE', () => openHomepage(home), !home));
  });
}

/* ---- ♥ ---- */

/* the favourite toggle for a row; onToggle(st) changes the favourite */
export function heartButton(st, onToggle) {
  const heart = document.createElement('button');
  heart.className = 'heart' + (isFav(st) ? ' on' : '');
  heart.title = 'favorite';
  heart.textContent = '♥';
  heart.addEventListener('click', e => { e.stopPropagation(); onToggle(st); });
  return heart;
}

/* repaint every ♥ for station st inside `rows` (rows carry data-uuid) */
export function syncHearts(rows, st) {
  const u = uuidOf(st);
  const on = isFav(st);
  rows.forEach(r => {
    if (r.dataset.uuid === u) {
      const h = r.querySelector('.heart');
      if (h) h.classList.toggle('on', on);
    }
  });
}

/* ---- active row ---- */

/* `active` on the loaded station's rows, `playing` (EQ glyph) while on air */
export function markActive(rows, current, playing) {
  const cu = uuidOf(current);
  const on = !!cu && !!playing;
  rows.forEach(r => {
    const active = !!cu && r.dataset.uuid === cu;
    r.classList.toggle('active', active);
    r.classList.toggle('playing', active && on);
  });
}

/* ---- the list ---- */

/* createStationList(container, getItems, opts) → { render, rows, cursorMove,
   cursorPlay, refreshActive }
   opts.row(st, i) → Element     the skin's row template (required)
   opts.layout 'rows' | 'grid'   grid only adds the container class 'sl-grid'
   opts.onPlay(st)               row click / cursorPlay (default: rr:play)
   opts.onMenu(e, st)            row right-click (default: showStationMenu)
   opts.empty                    STATIC hint HTML for an empty collection */
export function createStationList(container, getItems, opts = {}) {
  const row = opts.row;
  const onPlay = opts.onPlay || play;
  const onMenu = opts.onMenu || showStationMenu;
  const empty = opts.empty || '';
  const mine = new WeakSet();
  let cursor = -1;

  if (opts.layout === 'grid') container.classList.add('sl-grid');

  // the widget's rows currently in the container (live: hints replace them)
  const rows = () => [...container.children].filter(c => mine.has(c));

  function render() {
    container.innerHTML = '';
    cursor = -1;
    const items = getItems() || [];
    if (!items.length) {
      if (empty) container.innerHTML = empty;
      return 0;
    }
    items.forEach((st, i) => {
      const r = row(st, i);
      if (!r.dataset.uuid) r.dataset.uuid = uuidOf(st);
      r.addEventListener('click', () => onPlay(st));
      r.addEventListener('contextmenu', e => onMenu(e, st));
      mine.add(r);
      container.appendChild(r);
    });
    return items.length;
  }

  /* keyboard cursor: clamp-move the `selected` row and keep it in view */
  function cursorMove(delta) {
    const rs = rows();
    if (!rs.length) return;
    cursor = Math.min(rs.length - 1, Math.max(0, cursor + delta));
    rs.forEach((r, i) => r.classList.toggle('selected', i === cursor));
    rs[cursor].scrollIntoView({ block: 'nearest' });
  }

  function cursorPlay() {
    const st = (getItems() || [])[cursor];
    if (st) onPlay(st);
  }

  return {
    render,
    rows,
    cursorMove,
    cursorPlay,
    refreshActive: (current, playing) => markActive(rows(), current, playing),
  };
}
