/* skins/classic/bars.js — CLASSIC's spectrum bars on the LCD canvas
   (skin-evolution T1.7; drawing moved here unchanged from visualizer.js).
   CONTRACT: the single requestAnimationFrame owner for the bars. Reads bin
   data from engine/analyser.js (which owns the AudioContext and fails safe,
   invariant 11) and hears start / stop / fail from it. With no data (plain
   browser, chain disabled) it draws the flat baseline only.
   Style: mirrored EQ (bars grow up AND down from a dim center line),
   edge-to-edge, bass-weighted bins, fast-attack/slow-release envelopes and
   falling peak caps. Colors come from --lcd-fg / --lcd-dim, refreshed on
   body[data-theme] / body[data-material] mutations, so every theme restyles
   it automatically. Reduced motion: a calm 2 fps.
   While a DEVICE skin is shown (body[data-skin] set, not 'classic') the
   canvas is hidden: no sampling, no drawing, no rAF; the loop resumes (and
   the canvas is re-measured) on the next frame after CLASSIC is back. */

import { el } from '../../dom.js';
import { onActivity, isActive, bins, read } from '../../engine/analyser.js';

const CELL = 2;                       // pixel cell
const COL = 4;                        // 2px bar + 2px gap
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const REDUCED_INTERVAL = 500;         // calm 2 fps under reduced motion

let ctx2d = null;
let spectrum = null;
let binMap = null;                    // bar index -> [loBin, hiBin)
let mapFor = -1;                      // bin count binMap was built for
let levels = new Float32Array(0);     // per-bar smoothed level 0..1
let peaks = new Float32Array(0);      // per-bar falling peak 0..1
let raf = 0;
let timer = 0;                        // reduced-motion pacing timeout
let disabled = false;
let started = false;
let fg = '#3dff6e';
let dim = '#1c7c39';
let material = 'moulded';               // bar fill mode (Phase 2): solid | segmented | dotted

const deviceShown = () => {
  const s = document.body.dataset.skin;
  return !!s && s !== 'classic';
};

function cancelLoop() {
  if (raf) cancelAnimationFrame(raf);
  if (timer) clearTimeout(timer);
  raf = 0;
  timer = 0;
}

/* body[data-skin] changed: pause while a device skin is shown, resume after */
function syncSkin() {
  if (deviceShown()) { cancelLoop(); return; }
  if (raf || timer) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    if (deviceShown()) return;
    resize();                                  // re-measure + redraw (was hidden)
    if (isActive() && !raf && !timer) raf = requestAnimationFrame(loop);
  });
}

function onBodyAttrs(records) {
  readColors();
  if (records.some(r => r.attributeName === 'data-skin')) syncSkin();
}

function readColors() {
  const cs = getComputedStyle(document.body);
  fg = cs.getPropertyValue('--lcd-fg').trim() || fg;
  dim = cs.getPropertyValue('--lcd-dim').trim() || dim;
  material = document.body.dataset.material || 'moulded';
}

/* (re)build the bin map when the analyser's bin count or the bar count
   changed — same moments the old visualizer rebuilt it */
function ensureBinMap() {
  const n = bins();
  if (!n) return false;
  if (!spectrum || spectrum.length !== n) spectrum = new Uint8Array(n);
  if (!binMap || mapFor !== n || binMap.length !== levels.length) buildBinMap(levels.length, n);
  return true;
}

function resize() {
  if (!el.viz || !ctx2d || deviceShown()) return;
  el.viz.width = el.viz.clientWidth || 300;
  el.viz.height = el.viz.clientHeight || 28;
  const n = Math.max(8, Math.min(110, Math.floor(el.viz.width / COL)));
  if (n !== levels.length) {
    levels = new Float32Array(n);
    peaks = new Float32Array(n);
  }
  if (isActive()) buildBinMap(n, bins());
  draw();  // resize clears the bitmap, including the paused/idle baseline
}

/* exponential bin grouping: bass gets the resolution it needs to feel
   physical, and the near-empty top of the spectrum is cut off */
function buildBinMap(nBars, nBins) {
  const lo0 = 2;
  const hi0 = Math.min(nBins - 2, 220);
  binMap = [];
  mapFor = nBins;
  for (let i = 0; i < nBars; i++) {
    const a = Math.max(1, Math.floor(lo0 * Math.pow(hi0 / lo0, i / nBars)));
    const b = Math.min(hi0, Math.max(a + 1, Math.floor(lo0 * Math.pow(hi0 / lo0, (i + 1) / nBars))));
    binMap.push([a, b]);
  }
}

function sampleLevels() {
  if (!ensureBinMap() || !read(spectrum)) return;
  const n = levels.length;
  for (let i = 0; i < n; i++) {
    const [lo, hi] = binMap[i];
    let sum = 0;
    for (let b = lo; b < hi; b++) sum += spectrum[b];
    const v = Math.pow(sum / (hi - lo) / 255, 0.75);   // gamma: lift the highs a touch
    // fast attack, slow release — the "follows the music" feel
    levels[i] = v > levels[i] ? v : levels[i] * 0.88 + v * 0.12;
    peaks[i] = Math.max(levels[i], peaks[i] - 0.012);  // caps hang, then fall
  }
}

function draw() {
  if (!ctx2d || !el.viz || deviceShown()) return;
  const w = el.viz.width, h = el.viz.height;
  ctx2d.clearRect(0, 0, w, h);
  const axisY = Math.floor((h - CELL) / 2);
  const rows = Math.floor(Math.min(axisY, h - axisY - CELL) / CELL);
  const n = levels.length;
  // Keep the bounded FFT workload, but distribute bars across the whole LCD.
  // Fixed i * COL stopped drawing after 440px in wide windows.
  const pitch = w / n;
  const barWidth = Math.max(CELL, Math.floor(pitch / 2 / CELL) * CELL);
  const live = isActive();

  for (let i = 0; i < n; i++) {
    const x = Math.floor((i + 0.5) * pitch - barWidth / 2);

    // dim center line — the mirror axis, always visible
    ctx2d.fillStyle = dim;
    ctx2d.fillRect(x, axisY, barWidth, CELL);

    if (!live) continue;                       // idle: axis only

    // bar fill mode per material: moulded solid, machined segmented
    // (2px on / 2px off), piano dotted (narrow + gapped)
    const step = material === 'moulded' ? 1 : 2;
    const w = material === 'piano' ? Math.max(CELL, barWidth - CELL) : barWidth;
    const lit = Math.round(levels[i] * rows);
    ctx2d.fillStyle = fg;
    // up from the axis
    for (let r = step; r <= lit; r += step) {
      ctx2d.fillRect(x, axisY - CELL * r, w, CELL);
    }
    // down from the axis
    for (let r = step; r <= lit; r += step) {
      ctx2d.fillRect(x, axisY + CELL * r, w, CELL);
    }
    // falling peak caps on both wings
    if (peaks[i] > 0.02) {
      const peak = Math.round(peaks[i] * rows);
      ctx2d.fillRect(x, axisY - CELL * peak, w, CELL);
      ctx2d.fillRect(x, axisY + CELL * peak, w, CELL);
    }
  }
}

function loop() {
  raf = 0;
  if (deviceShown()) return;                   // hidden: stop until CLASSIC is back
  if (isActive()) sampleLevels();
  draw();
  if (REDUCED) {
    timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(loop); }, REDUCED_INTERVAL);
  } else {
    raf = requestAnimationFrame(loop);
  }
}

function stop() {
  cancelLoop();
  levels.fill(0);
  peaks.fill(0);
  draw();
}

/* once at boot (visualizer.js shim / CLASSIC lcd init); idempotent */
export function initBars() {
  if (started || !el.viz || disabled) return;
  ctx2d = el.viz.getContext('2d');
  if (!ctx2d) { disabled = true; return; }
  started = true;
  readColors();
  resize();
  addEventListener('resize', resize);
  // restyle with the themes — palette (data-theme) and bar mode (data-material)
  // … and pause / resume with the presentation (data-skin): one observer
  new MutationObserver(onBodyAttrs).observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'data-material', 'data-skin'] });

  onActivity(kind => {
    if (kind === 'start') { if (!raf && !timer && !deviceShown()) raf = requestAnimationFrame(loop); }
    else if (kind === 'stop') stop();
    else if (kind === 'fail') draw();          // stay visible: honest flat baseline
  });
  draw();   // visible flat baseline before the first play
}
