/* main.js — boot sequence + global keyboard shortcuts.
   Load order matters: DOM widgets first, then audio (wires transport), then
   render (needs nothing from audio — playback flows through 'rr:play'),
   then search (fills the list), themes, Tauri bridge. */

import { $, initNet, startClock } from './dom.js';
import { initAudio, togglePlay, toggleMute, setVolume } from './audio.js';
import { store } from './state.js';
import { renderPresets, renderHistory, initTabs, cursorMove, cursorPlay } from './render.js';
import { initSearch, loadFilters, doSearch } from './search.js';
import { initThemes, cycleTheme, unlockGameKid } from './themes.js';
import { initBridge } from './bridge.js';
import { initProxy } from './proxy.js';
import { initSleep } from './sleep.js';
import { initSfx } from './sfx.js';
import { initService } from './service.js';
import { scan } from './scan.js';

/* ---- keyboard shortcuts ----
   Skipped while a control is focused so Space/Enter activate the focused
   button natively instead of double-firing. ArrowUp/Down navigate the Browse
   list when the Browse tab is visible; otherwise they change volume.
   1–8 tune the first eight presets, M mutes, R scans to a random station
   (all three ignored while Ctrl/Alt/Cmd is held — that's the browser's). */

/* Konami easter egg (C10): ↑↑↓↓←→←→BA unlocks the secret GAME KID skin.
   Arrows also do their normal job while the code is being entered. */
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];
let konamiIdx = 0;

const browseActive = () => !$('view-browse').classList.contains('hidden');

function initKeyboard() {
  addEventListener('keydown', e => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
    if (e.code === KONAMI[konamiIdx]) {
      konamiIdx++;
      if (konamiIdx === KONAMI.length) { konamiIdx = 0; unlockGameKid(); }
    } else {
      konamiIdx = e.code === KONAMI[0] ? 1 : 0;
    }
    const mod = e.ctrlKey || e.metaKey || e.altKey;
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
    if (mod) return;
    if (e.code === 'KeyM') { e.preventDefault(); toggleMute(); }
    if (e.code === 'KeyR') { e.preventDefault(); scan(); }
    if (e.key >= '1' && e.key <= '8') {
      const st = store.favorites[Number(e.key) - 1];
      if (st) document.dispatchEvent(new CustomEvent('rr:play', { detail: st }));
    }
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
initSfx();
initService();

renderPresets();
renderHistory();
loadFilters();
doSearch(true);
initKeyboard();

// SCAN: random station, weighted toward the popular head of the dial
$('btnScan').addEventListener('click', scan);
