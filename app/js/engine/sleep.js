/* engine/sleep.js — sleep timer engine (skin-evolution T1.3).
   CONTRACT: countdown state only. cycle() steps OFF → 15 → 30 → 60 → OFF,
   set(minutes) starts any duration (capped at MAX), off() cancels. While
   running it fades the volume over the final minute (audio.setVolumeFade)
   and pauses playback at zero (audio.pausePlayback). Session-only — the
   timer survives pause/stop but not an app restart. State is published as
   snapshot `sleep: {active, remaining, minutes}`; the active skin paints
   it through a synchronous painter hook (setPainter) called at the exact
   point the DOM used to be written, so CLASSIC timing is unchanged.
   No DOM access here (ENGINE-CONVENTIONS.md purity rule). */

import { pausePlayback, setVolumeFade } from './player.js';
import { publish } from './snapshot.js';

export const STEPS = [0, 15, 30, 60];   // minutes, 0 = off
export const MAX = 480;                 // 8 h cap on a custom duration
let idx = 0;
let remain = 0;                         // seconds
let total = 0;                          // minutes of the running timer, 0 = off
let iv = null;
let painter = null;

/* painter.sleep({active, remaining, minutes}) runs synchronously on every
   start/cancel, before the snapshot publish (where the DOM writes were). */
export function setPainter(p) { painter = p || null; }

/* the exact LCD countdown text, e.g. 'SLEEP 14:59' */
export function fmtSleep(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return 'SLEEP ' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

export function getSleep() {
  return { active: total > 0, remaining: remain, minutes: total };
}

function setTimer(minutes) {
  clearInterval(iv);
  iv = null;
  setVolumeFade(1);              // a fresh/cancelled timer always restores volume
  remain = minutes * 60;
  const on = minutes > 0;
  total = on ? minutes : 0;
  const st = getSleep();
  try { painter?.sleep(st); } catch (err) { console.error('[sleep] painter', err); }
  publish({ sleep: st });
  if (!on) return;
  iv = setInterval(() => {
    remain--;
    if (remain <= 0) {
      idx = 0;
      setTimer(0);
      pausePlayback();
      return;
    }
    publish({ sleep: { active: true, remaining: remain, minutes } });
    if (remain <= 60) setVolumeFade(remain / 60);   // fade out the final minute
  }, 1000);
}

/* after a custom duration, the next cycle() advances to the next step above */
function syncIdx(minutes) {
  idx = 0;
  for (let i = 0; i < STEPS.length && STEPS[i] <= minutes; i++) idx = i;
}

/* OFF → 15 → 30 → 60 → OFF */
export function cycle() {
  idx = (idx + 1) % STEPS.length;
  setTimer(STEPS[idx]);
}

/* any duration in minutes (rounded, clamped to 1..MAX); <= 0 cancels;
   non-numeric input is ignored. */
export function set(minutes) {
  const n = Math.round(Number(minutes));
  if (!Number.isFinite(n)) return;
  if (n <= 0) { off(); return; }
  const m = Math.min(MAX, n);
  syncIdx(m);
  setTimer(m);
}

export function off() {
  idx = 0;
  setTimer(0);
}
