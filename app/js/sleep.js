/* sleep.js — classic clock-radio sleep timer.
   CONTRACT: the SLEEP statusbar button cycles OFF → 15 → 30 → 60 → OFF on
   click; right-click opens a minutes panel (-5 / value / +5 / SET / OFF) for
   any duration. While active it borrows the LCD clock slot for a
   "SLEEP MM:SS" countdown (via dom.setClockDisplay), fades the volume over
   the final minute and pauses playback at zero. Session-only — the timer
   deliberately survives pause/stop but not an app restart. */

import { el, setClockDisplay } from './dom.js';
import { pausePlayback, setVolumeFade } from './audio.js';

const STEPS = [0, 15, 30, 60];   // minutes, 0 = off
const MAX = 480;                 // 8 h cap on a custom duration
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
  setVolumeFade(1);              // a fresh/cancelled timer always restores volume
  remain = minutes * 60;
  const on = minutes > 0;
  el.btnSleep.classList.toggle('pressed', on);
  document.body.classList.toggle('sleep-on', on);   // VFD SLEEP annunciator
  el.btnSleep.title = on ? 'sleep timer: ' + minutes + ' min — click: presets, right-click: custom'
                         : 'sleep timer — click: 15 / 30 / 60, right-click: set minutes';
  setClockDisplay(on ? () => fmt(remain) : null);
  if (!on) return;
  iv = setInterval(() => {
    remain--;
    if (remain <= 0) {
      idx = 0;
      setTimer(0);
      pausePlayback();
      return;
    }
    if (remain <= 60) setVolumeFade(remain / 60);   // fade out the final minute
  }, 1000);
}

/* after a custom duration, the next click advances to the next preset above */
function syncIdx(minutes) {
  idx = 0;
  for (let i = 0; i < STEPS.length && STEPS[i] <= minutes; i++) idx = i;
}

/* ---- right-click panel: any duration in minutes ---- */

let panel = null;
let dismiss = [];

function closeSleepPanel() {
  panel?.remove();
  panel = null;
  dismiss.forEach(off => off());
  dismiss = [];
}

function applySleepPanel(input) {
  const n = Math.round(Number(input.value));
  if (!Number.isFinite(n)) return;   // empty/garbage: keep the panel open
  const minutes = Math.min(MAX, Math.max(1, n));
  syncIdx(minutes);
  setTimer(minutes);
}

function showSleepPanel(e) {
  e.preventDefault();
  e.stopPropagation();
  closeSleepPanel();
  const input = document.createElement('input');
  input.type = 'number';
  input.className = 'sleep-num';
  input.min = '1';
  input.max = String(MAX);
  input.value = String(remain > 0 ? Math.ceil(remain / 60) : 30);
  const step = (txt, delta) => {
    const b = document.createElement('button');
    b.className = 'btn btn-tiny';
    b.textContent = txt;
    b.addEventListener('click', () => {
      input.value = String(Math.min(MAX, Math.max(1, (Number(input.value) || 0) + delta)));
    });
    return b;
  };
  const set = document.createElement('button');
  set.className = 'btn btn-tiny';
  set.textContent = 'SET';
  set.addEventListener('click', () => { applySleepPanel(input); closeSleepPanel(); });
  const off = document.createElement('button');
  off.className = 'btn btn-tiny';
  off.textContent = 'OFF';
  off.addEventListener('click', () => { idx = 0; setTimer(0); closeSleepPanel(); });
  const row = document.createElement('div');
  row.className = 'sleep-row';
  row.append(step('-5', -5), input, step('+5', 5), set, off);
  const label = document.createElement('span');
  label.textContent = 'SLEEP TIMER — MINUTES';
  panel = document.createElement('div');
  panel.id = 'sleepPanel';
  panel.append(label, row);
  document.body.appendChild(panel);
  // anchor above the SLEEP button, growing left from its right edge
  const r = el.btnSleep.getBoundingClientRect();
  panel.style.left = Math.max(4, Math.min(r.right - panel.offsetWidth, innerWidth - panel.offsetWidth - 6)) + 'px';
  panel.style.top = Math.max(4, r.top - panel.offsetHeight - 8) + 'px';
  input.focus();
  input.select();
  // defer so this very event can't dismiss the panel; clicks INSIDE it keep it open
  setTimeout(() => {
    const onClick = ev => { if (panel && !panel.contains(ev.target)) closeSleepPanel(); };
    const onCtx = () => closeSleepPanel();
    const onKey = ev => {
      if (ev.key === 'Escape') closeSleepPanel();
      else if (ev.key === 'Enter') { applySleepPanel(input); closeSleepPanel(); }
    };
    addEventListener('click', onClick);
    addEventListener('contextmenu', onCtx, { once: true });
    addEventListener('keydown', onKey);
    dismiss = [
      () => removeEventListener('click', onClick),
      () => removeEventListener('keydown', onKey),
    ];
  }, 0);
}

export function initSleep() {
  el.btnSleep.addEventListener('click', () => {
    idx = (idx + 1) % STEPS.length;
    setTimer(STEPS[idx]);
  });
  el.btnSleep.addEventListener('contextmenu', showSleepPanel);
}
