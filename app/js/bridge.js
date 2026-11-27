/* bridge.js — shim (skin-evolution T1.8). The Tauri IPC (tray play/pause +
   mini poll, mini-mode fast path, toggle_mini_mode return value, window
   commands, PIN state) now lives in engine/window.js; CLASSIC's body
   classes, MINI/RESTORE label, PIN lamp and window-button wiring live in
   skins/classic/chrome.js. This file keeps EXACTLY the old export
   (initBridge) for main.js and the tests. */

import { initWindow } from './engine/window.js';
import { initClassicChrome } from './skins/classic/chrome.js';

/* CLASSIC painter + buttons first (the engine's init paints through it),
   then the engine: body.tauri, mini-mode listener, 500 ms poll */
export function initBridge() {
  initClassicChrome();
  initWindow();
}
