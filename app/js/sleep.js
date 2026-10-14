/* sleep.js — classic clock-radio sleep timer.
   CONTRACT: the SLEEP statusbar button cycles OFF → 15 → 30 → 60 → OFF.
   While active it borrows the LCD clock slot for a "SLEEP MM:SS" countdown
   (via dom.setClockDisplay) and pauses playback at zero. Session-only —
   the timer deliberately survives pause/stop but not an app restart. */

import { el, setClockDisplay } from './dom.js';
import { pausePlayback } from './audio.js';

const STEPS = [0, 15, 30, 60];   // minutes, 0 = off
let idx = 0;
let remain = 0;                  // seconds
let iv = null;

function fmt(total) {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return 'SLEEP ' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function setTimer(minutes) {
  clearInterval(iv);
  iv = null;
  remain = minutes * 60;
  const on = minutes > 0;
  el.btnSleep.classList.toggle('pressed', on);
  el.btnSleep.title = on ? 'sleep timer: ' + minutes + ' min left — click to change'
                         : 'sleep timer — click: 15 / 30 / 60 min';
  setClockDisplay(on ? () => fmt(remain) : null);
  if (!on) return;
  iv = setInterval(() => {
    remain--;
    if (remain > 0) return;
    idx = 0;
    setTimer(0);
    pausePlayback();
  }, 1000);
}

export function initSleep() {
  el.btnSleep.addEventListener('click', () => {
    idx = (idx + 1) % STEPS.length;
    setTimer(STEPS[idx]);
  });
}
