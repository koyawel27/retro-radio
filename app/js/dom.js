/* dom.js — element map + always-on DOM widgets.
   CONTRACT: every id listed here must exist in index.html. Renaming an id
   requires editing BOTH files (see AGENTS.md). No other module may call
   getElementById directly — import `el` from here instead. */

import { publish } from './engine/snapshot.js';

export const $ = id => document.getElementById(id);

export const el = {
  lcd: $('lcd'),
  lcdTitle: $('lcdTitle'), lcdText: $('lcdText'), lcdSong: $('lcdSong'),
  lcdStatus: $('lcdStatus'), lcdMeta: $('lcdMeta'), clock: $('clock'), viz: $('viz'),
  faceplate: $('faceplate'), btnPlay: $('btnPlay'), btnPlayLabel: $('btnPlayLabel'),
  btnStop: $('btnStop'), btnMute: $('btnMute'),
  vol: $('vol'), volSlider: $('volSlider'), volPct: $('volPct'),
  presetStrip: $('presetStrip'),
  tapeList: $('tapeList'),
  seekPrev: $('seekPrev'), seekNext: $('seekNext'), seekLabel: $('seekLabel'),
  skinBtn: $('skinBtn'), skinChip: $('skinChip'),
  tabs: $('tabs'),
  searchInput: $('searchInput'), btnGo: $('btnGo'), btnFilters: $('btnFilters'),
  filterDrawer: $('filterDrawer'), filterChips: $('filterChips'),
  selCountry: $('selCountry'), selTag: $('selTag'), selSort: $('selSort'), selBitrate: $('selBitrate'),
  list: $('list'), hits: $('hits'), btnMore: $('btnMore'),
  faveList: $('faveList'), presetCount: $('presetCount'),
  historyList: $('historyList'), btnClearHist: $('btnClearHist'),
  logList: $('logList'),
  netLed: $('netLed'), netStatus: $('netStatus'),
  btnSleep: $('btnSleep'),
};

/* ---- network LED (single place that paints NET: ONLINE / OFFLINE) ---- */

export function setNet(online) {
  el.netLed.classList.toggle('on', online);
  el.netStatus.classList.toggle('on', online);
  el.netStatus.textContent = online ? 'NET: ONLINE' : 'NET: OFFLINE';
  publish({ net: !!online });
}

export function initNet() {
  setNet(navigator.onLine);
  addEventListener('online', () => setNet(true));
  addEventListener('offline', () => setNet(false));
}

/* ---- live clock in the LCD status row ---- */

/* clock slot can be borrowed for other displays (sleep countdown) */
let clockOverride = null;
export function setClockDisplay(fn) { clockOverride = fn; }

export function startClock() {
  const tick = () => {
    if (clockOverride) {
      const t = clockOverride();
      if (t !== null) { el.clock.textContent = t; return; }
    }
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    el.clock.textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  };
  tick();
  setInterval(tick, 1000);
}
