/* bridge.js — Tauri IPC (tray actions + mini-size mode).
   CONTRACT: window.__TAURI__ only exists inside the Tauri webview
   (withGlobalTauri: true in tauri.conf.json). Every access goes through the
   TAURI guard so the same code runs in a plain browser (tests, dev). */

import { $ } from './dom.js';
import { togglePlay } from './audio.js';

const TAURI = window.__TAURI__ || null;

function applyMiniUI(on) {
  document.body.classList.toggle('mini', !!on);
  $('btnMini').textContent = on ? 'RESTORE' : 'MINI';
  $('btnMini').title = on ? 'restore window size' : 'mini player';
}

export function initBridge() {
  if (!TAURI) return;
  TAURI.event.listen('tray-playpause', () => togglePlay());
  TAURI.event.listen('tray-toggle-mini', () => requestMiniToggle());
  // fallback only — the authoritative state comes from the invoke return
  TAURI.event.listen('mini-mode', e => applyMiniUI(e.payload));
  TAURI.core.invoke('get_mini_mode').then(applyMiniUI).catch(() => {});
  $('btnMini').addEventListener('click', () => requestMiniToggle());
}

/* toggle_mini_mode returns the new state; applying it from the return value
   keeps body.mini correct even if the event emission is ever lost */
function requestMiniToggle() {
  TAURI.core.invoke('toggle_mini_mode').then(applyMiniUI).catch(() => {});
}
