/* main.js — boot sequence + global keyboard shortcuts.
   Load order matters: DOM widgets first, then audio (wires transport), then
   render (needs nothing from audio — playback flows through 'rr:play'),
   then search (fills the list), themes, Tauri bridge. */

import { $, initNet, startClock } from './dom.js';
import { initAudio, togglePlay, setVolume } from './audio.js';
import { store } from './state.js';
import { renderPresets, renderHistory, initTabs, cursorMove, cursorPlay } from './render.js';
import { initSearch, loadFilters, doSearch } from './search.js';
import { initThemes, cycleTheme } from './themes.js';
import { initBridge } from './bridge.js';
import { initProxy } from './proxy.js';
import { initSleep } from './sleep.js';

/* ---- keyboard shortcuts ----
   Skipped while a control is focused so Space/Enter activate the focused
   button natively instead of double-firing. ArrowUp/Down navigate the Browse
   list when the Browse tab is visible; otherwise they change volume. */

const browseActive = () => !$('view-browse').classList.contains('hidden');

function initKeyboard() {
  addEventListener('keydown', e => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (tag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return; // native click
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.code === 'Enter') { e.preventDefault(); if (browseActive()) cursorPlay(); }
    if (e.code === 'ArrowUp') {
      e.preventDefault();
      if (browseActive()) cursorMove(-1); else setVolume(store.volume + 5);
    }
    if (e.code === 'ArrowDown') {
      e.preventDefault();
      if (browseActive()) cursorMove(1); else setVolume(store.volume - 5);
    }
    if (e.code === 'F2') { e.preventDefault(); cycleTheme(); }
  });
}

/* ---- boot ---- */

initNet();
startClock();
initThemes();
initProxy();
initAudio();
initTabs();
initSearch();
initBridge();
initSleep();

renderPresets();
renderHistory();
loadFilters();
doSearch(true);
initKeyboard();
