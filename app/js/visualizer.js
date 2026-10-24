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
let material = 'moulded';               // bar fill mode (Phase 2): solid | segmented | dotted

function readColors() {
  const cs = getComputedStyle(document.body);
  fg = cs.getPropertyValue('--lcd-fg').trim() || fg;
  dim = cs.getPropertyValue('--lcd-dim').trim() || dim;
  material = document.body.dataset.material || 'moulded';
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
  draw();  // resize clears the bitmap, including the paused/idle baseline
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
  const axisY = Math.floor((h - CELL) / 2);
  const rows = Math.floor(Math.min(axisY, h - axisY - CELL) / CELL);
  const n = levels.length;
  // Keep the bounded FFT workload, but distribute bars across the whole LCD.
  // Fixed i * COL stopped drawing after 440px in wide windows.
  const pitch = w / n;
  const barWidth = Math.max(CELL, Math.floor(pitch / 2 / CELL) * CELL);

  for (let i = 0; i < n; i++) {
    const x = Math.floor((i + 0.5) * pitch - barWidth / 2);

    // dim center line — the mirror axis, always visible
    ctx2d.fillStyle = dim;
    ctx2d.fillRect(x, axisY, barWidth, CELL);

    if (!analyser) continue;                   // idle: axis only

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
  // restyle with the skins — palette (data-theme) and bar mode (data-material)
  new MutationObserver(readColors).observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'data-material'] });

  audio.addEventListener('playing', () => {
    ensureChain(audio);
    if (disabled) return;
    if (!raf) raf = requestAnimationFrame(loop);
  });
  audio.addEventListener('pause', stop);
  audio.addEventListener('error', stop);
  draw();   // visible flat baseline before the first play
}
