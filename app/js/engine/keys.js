/* engine/keys.js — the ONE global keyboard map (skin-evolution T1.8; logic
   moved here unchanged from main.js).
   Skipped while a text control is focused (INPUT / SELECT / TEXTAREA), and
   a focused BUTTON keeps Space/Enter for its native click instead of
   double-firing. ArrowUp/Down move the station-list cursor when the skin
   says its list is focused; otherwise they change volume. ArrowLeft/Right
   step presets in mini mode only (D5). 1–8 tune preset slots, Shift+1–8
   store the current station into a slot (D4), M mutes, R scans to a random
   station (all ignored while Ctrl/Alt/Cmd is held — that's the browser's).
   F2 cycles the skin finish; Ctrl+Shift+F2 asks the skin host to force
   CLASSIC (setForceClassic) — checked BEFORE the text-control skip. Konami (C10): ↑↑↓↓←→←→BA unlocks the secret
   skin; arrows also do their normal job while the code is being entered.

   NO page access here (ENGINE-CONVENTIONS.md purity check): only the
   KeyboardEvent is read (its target's tagName included). Context comes from
   the active skin's provider — setKeyContext(fn), fn() → {listFocused,
   mini} — and presentation actions from setKeyActions({cursorMove,
   cursorPlay, cycleSkinFinish, konami}). Missing ones are no-ops. */

import { store } from '../state.js';
import { togglePlay, toggleMute, setVolume } from './player.js';
import { tunePreset, storePreset, stepPreset } from './presets.js';
import { scan } from '../scan.js';

const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA'];
let konamiIdx = 0;

const NO_CONTEXT = { listFocused: false, mini: false };
let contextFn = null;
let actions = {};
let started = false;

/* fn() → {listFocused:boolean, mini:boolean}; null clears */
export function setKeyContext(fn) { contextFn = typeof fn === 'function' ? fn : null; }

/* {cursorMove(delta), cursorPlay(), cycleSkinFinish(), konami()}; null clears */
export function setKeyActions(a) { actions = a || {}; }

/* the current provider / actions, so the skin host can capture CLASSIC's
   and restore them when it switches back (skin-evolution T2.2) */
export function getKeyContext() { return contextFn; }
export function getKeyActions() { return actions; }

/* Ctrl+Shift+F2 escape hatch (ARCHITECTURE §6.3): injected by the skin host,
   NOT part of the skin's actions, so a broken skin cannot replace it.
   fn() → true when it handled the key (a device skin was active or
   switching); false lets the key fall through to cycleSkinFinish as before. */
let forceFn = null;
export function setForceClassic(fn) { forceFn = typeof fn === 'function' ? fn : null; }

function context() {
  try { return { ...NO_CONTEXT, ...(contextFn ? contextFn() : null) }; } catch { return NO_CONTEXT; }
}

function act(name, ...args) {
  const fn = actions[name];
  if (typeof fn === 'function') fn(...args);
}

/* one keydown, exactly as main.js handled it (exported for tests/skins) */
export function handleKey(e) {
  const tag = e.target && e.target.tagName;
  // the Ctrl+Shift+F2 escape hatch works from anywhere, a focused text
  // control included (a broken skin may leave focus in its search box)
  if (e.code === 'F2' && e.ctrlKey && e.shiftKey && forceFn) {
    let forced = false;
    try { forced = forceFn() === true; } catch { forced = false; }
    if (forced) { e.preventDefault(); konamiIdx = 0; return; }
  }
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (e.code === KONAMI[konamiIdx]) {
    konamiIdx++;
    if (konamiIdx === KONAMI.length) { konamiIdx = 0; act('konami'); }
  } else {
    konamiIdx = e.code === KONAMI[0] ? 1 : 0;
  }
  const mod = e.ctrlKey || e.metaKey || e.altKey;
  if (tag === 'BUTTON' && (e.code === 'Space' || e.code === 'Enter')) return; // native click
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.code === 'Enter') { e.preventDefault(); if (context().listFocused) act('cursorPlay'); }
  if (e.code === 'ArrowUp') {
    e.preventDefault();
    if (context().listFocused) act('cursorMove', -1); else setVolume(store.volume + 5);
  }
  if (e.code === 'ArrowDown') {
    e.preventDefault();
    if (context().listFocused) act('cursorMove', 1); else setVolume(store.volume - 5);
  }
  if (e.code === 'ArrowLeft' && context().mini) {
    e.preventDefault();
    stepPreset(-1);
  }
  if (e.code === 'ArrowRight' && context().mini) {
    e.preventDefault();
    stepPreset(1);
  }
  if (e.code === 'F2') {
    e.preventDefault();
    act('cycleSkinFinish');   // a forced CLASSIC returned above
  }
  if (mod) return;
  if (e.code === 'KeyM') { e.preventDefault(); toggleMute(); }
  if (e.code === 'KeyR') { e.preventDefault(); scan(); }
  if (e.key >= '1' && e.key <= '8') {
    const idx = Number(e.key) - 1;
    if (e.shiftKey) storePreset(idx);          // Shift+n stores (D4)
    else tunePreset(idx);                      // empty slot: nothing
  }
}

export function initKeys() {
  if (started) return;
  started = true;
  addEventListener('keydown', handleKey);
}
