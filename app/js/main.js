/* main.js — boot sequence + global keyboard shortcuts.
   Load order matters: DOM widgets first, then audio (wires transport), then
   render (needs nothing from audio — playback flows through 'rr:play'),
   then search (fills the list), themes, Tauri bridge. */

import { initNet, startClock } from './dom.js';
import { initAudio, togglePlay, setVolume } from './audio.js';
import { store } from './state.js';
import { renderPresets, renderHistory, initTabs } from './render.js';
import { initSearch, loadFilters, doSearch } from './search.js';
import { initThemes, cycleTheme } from './themes.js';
import { initBridge } from './bridge.js';

/* ---- keyboard shortcuts (ignored while typing in inputs/selects) ---- */

function initKeyboard() {
  addEventListener('keydown', e => {
    const typing = e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT';
    if (typing) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.code === 'ArrowUp')   { e.preventDefault(); setVolume(store.volume + 5); }
    if (e.code === 'ArrowDown') { e.preventDefault(); setVolume(store.volume - 5); }
    if (e.code === 'F2') { e.preventDefault(); cycleTheme(); }
  });
}

/* ---- boot ---- */

initNet();
startClock();
initThemes();
initAudio();
initTabs();
initSearch();
initBridge();

renderPresets();
renderHistory();
loadFilters();
doSearch(true);
initKeyboard();
