/* visualizer.js — real spectrum bars for the LCD, driven by WebAudio.
   CONTRACT: audio.js calls initVisualizer(audioEl) once at boot. The analyser
   only gets untainted data when the stream comes from the local proxy
   (proxy.js sets crossOrigin='anonymous' + the proxy sends CORS headers) —
   in a plain browser the bars simply stay flat. The chain is built in one
   try block and fails SAFE: if anything throws, the visualizer disables
   itself and audio keeps flowing to the destination. Colors come from the
   theme CSS variables, so the bars restyle with every skin. */

import { el } from './dom.js';

const BARS = 32;
/* prefers-reduced-motion: the user asked for the bars, so they still run —
   just at a calm 2 fps instead of 60 (flat-line-only made the feature
   vanish entirely on Windows boxes with "animation effects" off) */
const REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const REDUCED_INTERVAL = 500;

let ctx2d = null;
let audioCtx = null;
let analyser = null;
let spectrum = null;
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
  if (!el.viz) return;
  el.viz.width = el.viz.clientWidth || 300;
  el.viz.height = el.viz.clientHeight || 14;
}

function drawLevel(level) {
  // level[i] = 0..1 per bar; pixel-crisp columns, one dim base pixel each
  if (!ctx2d || !el.viz) return;
  const { width: w, height: h } = el.viz;
  ctx2d.clearRect(0, 0, w, h);
  const cell = 2;                 // 2px bar + 2px gap = retro pixel columns
  const rows = Math.floor(h / cell);
  for (let i = 0; i < BARS; i++) {
    const x = i * cell * 2;
    if (x + cell > w) break;
    const litRows = Math.min(rows, Math.max(1, Math.round(level[i] * rows)));
    ctx2d.fillStyle = dim;
    ctx2d.fillRect(x, h - cell, cell, cell);
    ctx2d.fillStyle = fg;
    for (let r = 1; r < litRows; r++) {
      ctx2d.fillRect(x, h - cell * (r + 1), cell, cell);
    }
  }
}

function loop() {
  if (analyser) {
    analyser.getByteFrequencyData(spectrum);
    // 64 bins -> 32 bars: average each pair
    const levels = new Float32Array(BARS);
    const bins = spectrum.length / BARS || 1;
    for (let i = 0; i < BARS; i++) {
      let sum = 0;
      for (let b = 0; b < bins; b++) sum += spectrum[i * bins + b] || 0;
      levels[i] = sum / bins / 255;
    }
    drawLevel(levels);
  } else {
    drawLevel(zeros());
  }
  if (REDUCED) {
    setTimeout(() => { raf = requestAnimationFrame(loop); }, REDUCED_INTERVAL);
  } else {
    raf = requestAnimationFrame(loop);
  }
}

function zeros() {
  return new Float32Array(BARS);
}

function stop() {
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
  drawLevel(zeros());
}

function ensureChain(audio) {
  if (isWired() || disabled) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error('no webaudio');
    audioCtx = new AC();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 128;               // 64 bins for 32 bars
    analyser.smoothingTimeConstant = 0.72;
    analyser.connect(audioCtx.destination);  // route BEFORE the source reroutes audio
    const source = audioCtx.createMediaElementSource(audio);
    try {
      source.connect(analyser);
    } catch {
      // analyser branch failed — keep sound alive, drop the visuals
      source.connect(audioCtx.destination);
      analyser = null;
    }
    if (analyser) spectrum = new Uint8Array(analyser.frequencyBinCount);
    audioCtx.resume?.().catch(() => {});
  } catch {
    disabled = true;
    if (audioCtx) { try { audioCtx.close(); } catch { /* already dead */ } }
    audioCtx = null;
    analyser = null;
    drawLevel(zeros());   // stay visible: honest flat baseline, no bars
  }
}

function isWired() {
  // source creation reroutes the element; treat "context exists" as wired
  return !!audioCtx && !disabled;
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
  drawLevel(zeros());   // visible flat baseline before the first play
}
