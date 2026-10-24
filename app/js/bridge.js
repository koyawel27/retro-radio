/* bridge.js — Tauri IPC (tray actions + mini-size mode + window controls).
   CONTRACT: window.__TAURI__ only exists inside the Tauri webview
   (withGlobalTauri: true in tauri.conf.json). Every access goes through the
   TAURI guard so the same code runs in a plain browser (tests, dev).
   Tauri event delivery proved lossy in the field, so the tray actions and
   mini state are POLL driven (500 ms): Rust counts play/pause requests and
   owns the mini flag; the mini-mode event remains a best-effort fast path.
   Window ops (min/max/close, always-on-top PIN) are custom Rust commands —
   the close button goes through the normal close-requested path, so
   close-to-tray keeps working. The PIN works in a plain browser too (it just
   toggles its lamp; there is no window manager to talk to). */

import { $ } from './dom.js';
import { togglePlay } from './audio.js';

const TAURI = window.__TAURI__ || null;

function invoke(cmd, args) {
  if (!TAURI) return null;
  return TAURI.core.invoke(cmd, args).catch(() => {});
}

function applyMiniUI(on) {
  document.body.classList.toggle('mini', !!on);
  $('btnMini').textContent = on ? 'RESTORE' : 'MINI';
  $('btnMini').title = on ? 'restore window size' : 'mini player';
  $('btnWinMax').disabled = !!on;   // maximized mini is a broken state (Rust locks it too)
}

export function initBridge() {
  // PIN: keep the radio floating above other windows (session-only)
  let pinned = false;
  $('btnPin').addEventListener('click', () => {
    pinned = !pinned;
    $('btnPin').classList.toggle('pressed', pinned);
    document.body.classList.toggle('pin-on', pinned);   // VFD PIN annunciator
    invoke('win_set_always_on_top', { on: pinned });
  });

  if (!TAURI) return;
  document.body.classList.add('tauri');   // reveals the window controls

  // frameless titlebar buttons + double-click-to-maximize on the drag region
  $('btnWinMin').addEventListener('click', () => invoke('win_minimize'));
  $('btnWinMax').addEventListener('click', () => invoke('win_toggle_maximize'));
  $('btnWinClose').addEventListener('click', () => invoke('win_close'));
  $('masthead').addEventListener('dblclick', () => {
    if (!document.body.classList.contains('mini')) invoke('win_toggle_maximize');
  });

  // best-effort instant paths (the poll below is the authority)
  TAURI.event.listen('mini-mode', e => applyMiniUI(e.payload));
  $('btnMini').addEventListener('click', () => requestMiniToggle());

  let lastPP = null;
  let lastMini = null;
  const poll = async () => {
    try {
      const [pp, mini] = await Promise.all([
        TAURI.core.invoke('get_playpause_count'),
        TAURI.core.invoke('get_mini_mode'),
      ]);
      if (lastPP !== null && pp > lastPP) togglePlay();
      lastPP = pp;
      if (mini !== lastMini) { lastMini = mini; applyMiniUI(mini); }
    } catch { /* plain browser or webview shutting down */ }
  };
  poll();
  setInterval(poll, 500);
}

/* toggle_mini_mode returns the new state; applying it from the return value
   keeps body.mini correct even if the event emission is ever lost */
function requestMiniToggle() {
  TAURI.core.invoke('toggle_mini_mode').then(applyMiniUI).catch(() => {});
}
