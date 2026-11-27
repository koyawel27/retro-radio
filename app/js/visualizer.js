/* visualizer.js — shim (skin-evolution T1.7). The AudioContext/analyser
   chain (fail-safe, invariant 11) lives in engine/analyser.js; CLASSIC's
   mirrored bars and their requestAnimationFrame loop in
   skins/classic/bars.js. engine/player.js wires the analyser itself, so
   nothing needs to call this any more; it stays for the old export. */

import { initAnalyser } from './engine/analyser.js';
import { initBars } from './skins/classic/bars.js';

export function initVisualizer(audio) {
  initAnalyser(audio);   // idempotent
  initBars();            // idempotent
}
