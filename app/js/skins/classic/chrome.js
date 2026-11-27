/* skins/classic/chrome.js — CLASSIC's window chrome + global key wiring
   (skin-evolution T1.8; DOM code moved here unchanged from bridge.js and
   main.js).
   CONTRACT: paints engine/window.js state onto the CLASSIC chassis —
   body.mini (style.css hides the screen/strip, shows the seek row; Rust
   owns the 400×250 size, invariant 7), the MINI/RESTORE label + title,
   btnWinMax disabled in mini, body.pin-on (VFD PIN annunciator) + btnPin
   pressed, body.tauri (reveals .win-controls) — and forwards CLASSIC's
   buttons to engine commands. It also tells engine/keys.js what CLASSIC's
   context is (list focused = Browse view visible, mini = body.mini) and
   supplies the presentation actions (list cursor, F2 theme cycle, Konami).
   All IPC lives in the engine; this file only renders and forwards input. */

import { $, el } from '../../dom.js';
import {
  setPainter, isTauri, toggleMini, togglePinned, minimize, toggleMaximize, close,
} from '../../engine/window.js';
import { setKeyContext, setKeyActions } from '../../engine/keys.js';
import { stepPreset } from '../../engine/presets.js';
import { scan } from '../../scan.js';
import { cursorMove, cursorPlay } from './rows.js';
import { cycleTheme, unlockGameKid } from '../../themes.js';

const inMini = () => document.body.classList.contains('mini');
const browseActive = () => !$('view-browse').classList.contains('hidden');

/* synchronous painter: called by the engine exactly where bridge.js wrote the page */
const painter = {
  mini(on) {
    document.body.classList.toggle('mini', on);
    $('btnMini').textContent = on ? 'RESTORE' : 'MINI';
    $('btnMini').title = on ? 'restore window size' : 'mini player';
    $('btnWinMax').disabled = on;   // maximized mini is a broken state (Rust locks it too)
  },
  pinned(on) {
    $('btnPin').classList.toggle('pressed', on);
    document.body.classList.toggle('pin-on', on);   // VFD PIN annunciator
  },
  tauri() {
    document.body.classList.add('tauri');   // reveals the window controls
  },
};

/* painter + window buttons (called from bridge.js initBridge, before the
   engine's initWindow so its first paint lands here) */
export function initClassicChrome() {
  setPainter(painter);
  $('btnPin').addEventListener('click', togglePinned);

  if (!isTauri()) return;
  // frameless titlebar buttons + double-click-to-maximize on the drag region
  $('btnWinMin').addEventListener('click', minimize);
  $('btnWinMax').addEventListener('click', toggleMaximize);
  $('btnWinClose').addEventListener('click', close);
  $('masthead').addEventListener('dblclick', () => {
    if (!inMini()) toggleMaximize();
  });
  $('btnMini').addEventListener('click', () => toggleMini());
}

/* keyboard context/actions + SCAN / SKIN / seek buttons (called from main.js
   where the old keyboard + button wiring sat) */
export function initClassicControls() {
  setKeyContext(() => ({ listFocused: browseActive(), mini: inMini() }));
  setKeyActions({
    cursorMove,
    cursorPlay,
    cycleSkinFinish: cycleTheme,
    konami: unlockGameKid,
  });

  // SCAN: random station, weighted toward the popular head of the dial
  $('btnScan').addEventListener('click', scan);
  // compact SKIN button cycles like F2 (the swatch row shows when wide)
  el.skinBtn.addEventListener('click', cycleTheme);
  // mini seek row: ◀/▶ step the preset slots (same as ←/→ in mini)
  el.seekPrev.addEventListener('click', () => stepPreset(-1));
  el.seekNext.addEventListener('click', () => stepPreset(1));
}
