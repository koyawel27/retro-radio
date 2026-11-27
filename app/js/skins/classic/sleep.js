/* skins/classic/sleep.js — CLASSIC's sleep-timer UI (skin-evolution T1.3).
   CONTRACT: paints engine/sleep.js state onto the CLASSIC chassis: the
   SLEEP statusbar button (pressed lamp + title), body.sleep-on (VFD SLEEP
   annunciator) and the borrowed LCD clock slot ("SLEEP MM:SS" via
   dom.setClockDisplay). Click → engine cycle(); right-click opens the
   #sleepPanel minutes panel (-5 / value / +5 / SET / OFF). All timing and
   state live in the engine; this file only renders and forwards input.
   T2.3: showSleepPanel(evOrAnchor) is exported for ui/panels.js openSleep —
   a MouseEvent anchors above the control it came from (CLASSIC: the SLEEP
   button, unchanged); an Element anchors under that element. */

import { el, setClockDisplay } from '../../dom.js';
import { setPainter, cycle, set, off, getSleep, fmtSleep, MAX } from '../../engine/sleep.js';

/* synchronous painter: called by the engine exactly where the DOM used to be written */
function paint({ active, minutes }) {
  el.btnSleep.classList.toggle('pressed', active);
  document.body.classList.toggle('sleep-on', active);   // VFD SLEEP annunciator
  el.btnSleep.title = active ? 'sleep timer: ' + minutes + ' min — click: presets, right-click: custom'
                             : 'sleep timer — click: 15 / 30 / 60, right-click: set minutes';
  setClockDisplay(active ? () => fmtSleep(getSleep().remaining) : null);
}

/* ---- right-click panel: any duration in minutes ---- */

let panel = null;
let dismiss = [];

export function closeSleepPanel() {
  panel?.remove();
  panel = null;
  dismiss.forEach(stop => stop());
  dismiss = [];
}

function applySleepPanel(input) {
  const n = Math.round(Number(input.value));
  if (!Number.isFinite(n)) return;   // empty/garbage: no change
  set(Math.min(MAX, Math.max(1, n)));
}

/* where to put the panel: { anchor, below } */
function anchorOf(evOrAnchor) {
  if (typeof Element !== 'undefined' && evOrAnchor instanceof Element) return { anchor: evOrAnchor, below: true };
  if (evOrAnchor && typeof evOrAnchor.preventDefault === 'function') {
    evOrAnchor.preventDefault();
    evOrAnchor.stopPropagation();
    const t = evOrAnchor.target instanceof Element ? evOrAnchor.target.closest('button, [role="button"]') : null;
    const ct = evOrAnchor.currentTarget instanceof Element ? evOrAnchor.currentTarget : null;
    return { anchor: t || ct || el.btnSleep, below: false };
  }
  return { anchor: el.btnSleep, below: false };
}

export function showSleepPanel(evOrAnchor) {
  const { anchor, below } = anchorOf(evOrAnchor);
  closeSleepPanel();
  const remain = getSleep().remaining;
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
  const setBtn = document.createElement('button');
  setBtn.className = 'btn btn-tiny';
  setBtn.textContent = 'SET';
  setBtn.addEventListener('click', () => { applySleepPanel(input); closeSleepPanel(); });
  const offBtn = document.createElement('button');
  offBtn.className = 'btn btn-tiny';
  offBtn.textContent = 'OFF';
  offBtn.addEventListener('click', () => { off(); closeSleepPanel(); });
  const row = document.createElement('div');
  row.className = 'sleep-row';
  row.append(step('-5', -5), input, step('+5', 5), setBtn, offBtn);
  const label = document.createElement('span');
  label.textContent = 'SLEEP TIMER — MINUTES';
  panel = document.createElement('div');
  panel.id = 'sleepPanel';
  panel.append(label, row);
  document.body.appendChild(panel);
  // anchor above the control (CLASSIC: the SLEEP button), growing left from
  // its right edge; an element anchor puts the panel under it instead; a
  // hidden anchor (zero box) centres the panel
  const r = anchor.getBoundingClientRect();
  const w = panel.offsetWidth;
  const h = panel.offsetHeight;
  if (!r.width && !r.height) {
    panel.style.left = Math.max(4, Math.round((innerWidth - w) / 2)) + 'px';
    panel.style.top = Math.max(4, Math.round((innerHeight - h) / 2)) + 'px';
  } else if (below) {
    panel.style.left = Math.max(4, Math.min(r.left, innerWidth - w - 6)) + 'px';
    const under = r.bottom + 8;
    panel.style.top = (under + h <= innerHeight - 4 ? under : Math.max(4, r.top - h - 8)) + 'px';
  } else {
    panel.style.left = Math.max(4, Math.min(r.right - w, innerWidth - w - 6)) + 'px';
    panel.style.top = Math.max(4, r.top - h - 8) + 'px';
  }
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

export function initClassicSleep() {
  setPainter({ sleep: paint });
  el.btnSleep.addEventListener('click', cycle);
  el.btnSleep.addEventListener('contextmenu', showSleepPanel);
}
