/* visualizer.js — real spectrum bars for the LCD, driven by WebAudio.
   CONTRACT: audio.js calls initVisualizer(audioEl) once at boot. The analyser
   only gets untainted data when the stream comes from the local proxy
   (proxy.js sets crossOrigin='anonymous' + the proxy sends CORS headers) —
   in a plain browser the bars simply stay flat. The chain is built in one
   try block and fails SAFE: if anything throws, the visualizer disables
   itself and the canvas shows a flat baseline — audio keeps flowing.
   Style: mirrored EQ (bars grow up AND down from a dim center line),
   edge-to-edge, bass-weighted bins, fast-attack/slow-release envelopes and
   falling peak caps. Colors come from --lcd-fg / --lcd-dim, refreshed on
   body[data-theme] mutations, so every skin restyles it automatically. */

import { el } from './dom.js';

const CELL = 2;                       // pixel cell
const COL = 4;                        // 2px bar + 2px gap
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const REDUCED_INTERVAL = 500;         // calm 2 fps under reduced motion

let ctx2d = null;
let audioCtx = null;
let analyser = null;
let spectrum = null;
let binMap = null;                    // bar index -> [loBin, hiBin)
let levels = new Float32Array(0);     // per-bar smoothed level 0..1
let peaks = new Float32Array(0);      // per-bar falling peak 0..1
let raf = 0;
let disabled = false;
let fg = '#3dff6e';
let dim = '#1c7c39';

function readColors() {
  const cs = getComputedStyle(document.body);
  fg = cs.getPropertyValue('--lcd-fg').trim() || fg;
  dim = cs.getPropertyValue('--lcd-dim').trim() || dim;
}

function resize() {
  if (!el.viz || !ctx2d) return;
  el.viz.width = el.viz.clientWidth || 300;
  el.viz.height = el.viz.clientHeight || 28;
  const n = Math.max(8, Math.min(110, Math.floor(el.viz.width / COL)));
  if (n !== levels.length) {
    levels = new Float32Array(n);
    peaks = new Float32Array(n);
  }
  if (analyser) buildBinMap(n, analyser.frequencyBinCount);
}

/* exponential bin grouping: bass gets the resolution it needs to feel
   physical, and the near-empty top of the spectrum is cut off */
function buildBinMap(nBars, bins) {
  const lo0 = 2;
  const hi0 = Math.min(bins - 2, 220);
  binMap = [];
  for (let i = 0; i < nBars; i++) {
    const a = Math.max(1, Math.floor(lo0 * Math.pow(hi0 / lo0, i / nBars)));
    const b = Math.min(hi0, Math.max(a + 1, Math.floor(lo0 * Math.pow(hi0 / lo0, (i + 1) / nBars))));
    binMap.push([a, b]);
  }
}

function sampleLevels() {
  analyser.getByteFrequencyData(spectrum);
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
  if (!ctx2d || !el.viz) return;
  const w = el.viz.width, h = el.viz.height;
  ctx2d.clearRect(0, 0, w, h);
  const axisY = h >> 1;                        // middle pixel row
  const rowsUp = Math.floor(axisY / CELL) - 1; // rows available above the axis
  const rowsDn = Math.floor((h - axisY) / CELL) - 1;
  const n = levels.length;

  for (let i = 0; i < n; i++) {
    const x = i * COL;
    if (x + CELL > w) break;

    // dim center line — the mirror axis, always visible
    ctx2d.fillStyle = dim;
    ctx2d.fillRect(x, axisY - CELL, CELL, CELL);

    if (!analyser) continue;                   // idle: axis only

    const lit = Math.round(levels[i] * rowsUp);
    // up from the axis
    ctx2d.fillStyle = fg;
    for (let r = 1; r <= lit; r++) {
      ctx2d.fillRect(x, axisY - CELL * (r + 1), CELL, CELL);
    }
    // down from the axis
    const litDn = Math.round(levels[i] * rowsDn);
    for (let r = 0; r < litDn; r++) {
      ctx2d.fillRect(x, axisY + CELL * r, CELL, CELL);
    }
    // falling peak caps on both wings
    if (peaks[i] > 0.02) {
      const up = Math.round(peaks[i] * rowsUp);
      const dn = Math.round(peaks[i] * rowsDn);
      ctx2d.fillRect(x, axisY - CELL * (up + 1), CELL, CELL);
      if (dn < rowsDn) ctx2d.fillRect(x, axisY + CELL * dn, CELL, CELL);
    }
  }
}

function loop() {
  if (analyser) sampleLevels();
  draw();
  if (REDUCED) {
    setTimeout(() => { raf = requestAnimationFrame(loop); }, REDUCED_INTERVAL);
  } else {
    raf = requestAnimationFrame(loop);
  }
}

function stop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  levels.fill(0);
  peaks.fill(0);
  draw();
}

function isWired() {
  // source creation reroutes the element; treat "context exists" as wired
  return !!audioCtx && !disabled;
}

function ensureChain(audio) {
  if (isWired() || disabled) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('no webaudio');
    audioCtx = new AC();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;                    // 256 bins for ~90 bars
    analyser.smoothingTimeConstant = 0.55;     // envelope below adds the punch
    analyser.connect(audioCtx.destination);    // route BEFORE the source reroutes audio
    const source = audioCtx.createMediaElementSource(audio);
    try {
      source.connect(analyser);
    } catch {
      // analyser branch failed — keep sound alive, drop the visuals
      source.connect(audioCtx.destination);
      analyser = null;
    }
    if (analyser) {
      spectrum = new Uint8Array(analyser.frequencyBinCount);
      buildBinMap(levels.length, analyser.frequencyBinCount);
    }
    audioCtx.resume?.().catch(() => {});
  } catch {
    disabled = true;
    if (audioCtx) { try { audioCtx.close(); } catch { /* already dead */ } }
    audioCtx = null;
    analyser = null;
    draw();                                    // stay visible: honest flat baseline
  }
}

export function initVisualizer(audio) {
  if (!el.viz || disabled) return;
  ctx2d = el.viz.getContext('2d');
  if (!ctx2d) { disabled = true; return; }
  readColors();
  resize();
  addEventListener('resize', resize);
  // restyle with the skins
  new MutationObserver(readColors).observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });

  audio.addEventListener('playing', () => {
    ensureChain(audio);
    if (disabled) return;
    if (!raf) raf = requestAnimationFrame(loop);
  });
  audio.addEventListener('pause', stop);
  audio.addEventListener('error', stop);
  draw();   // visible flat baseline before the first play
}
