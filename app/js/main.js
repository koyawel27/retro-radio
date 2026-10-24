/* main.js — boot sequence + global keyboard shortcuts.
   Load order matters: DOM widgets first, then audio (wires transport), then
   render (needs nothing from audio — playback flows through 'rr:play'),
   then search (fills the list), themes, Tauri bridge. */

import { $, initNet, startClock } from './dom.js';
import { initAudio, togglePlay, toggleMute, setVolume } from './audio.js';
import { store } from './state.js';
import { renderStrip, renderHistory, renderLog, initTabs, cursorMove, cursorPlay, stepPreset, storePreset } from './render.js';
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
   ArrowLeft/Right step presets in mini mode only (D5).
   1–8 tune preset slots, Shift+1–8 store the current station into a slot
   (D4), M mutes, R scans to a random station (all ignored while
   Ctrl/Alt/Cmd is held — that's the browser's). */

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
    if (e.code === 'ArrowLeft' && document.body.classList.contains('mini')) {
      e.preventDefault();
      stepPreset(-1);
    }
    if (e.code === 'ArrowRight' && document.body.classList.contains('mini')) {
      e.preventDefault();
      stepPreset(1);
    }
    if (e.code === 'F2') { e.preventDefault(); cycleTheme(); }
    if (mod) return;
    if (e.code === 'KeyM') { e.preventDefault(); toggleMute(); }
    if (e.code === 'KeyR') { e.preventDefault(); scan(); }
    if (e.key >= '1' && e.key <= '8') {
      const idx = Number(e.key) - 1;
      if (e.shiftKey) storePreset(idx);          // Shift+n stores (D4)
      else {
        const st = store.presets[idx];
        if (st) document.dispatchEvent(new CustomEvent('rr:play', { detail: st }));
      }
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

renderStrip();
renderHistory();
renderLog();
loadFilters();
doSearch(true);
initKeyboard();

// SCAN: random station, weighted toward the popular head of the dial
$('btnScan').addEventListener('click', scan);
// compact SKIN button cycles like F2 (the swatch row shows when wide)
$('skinBtn').addEventListener('click', cycleTheme);
// mini seek row: ◀/▶ step the preset slots (same as ←/→ in mini)
$('seekPrev').addEventListener('click', () => stepPreset(-1));
$('seekNext').addEventListener('click', () => stepPreset(1));
