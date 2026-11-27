/* sfx.js — interface sounds (C4). CONTRACT: purely decorative — a tiny
   WebAudio graph of its own, fails silent on any error, never touches the
   <audio> element or the visualizer chain. Gated by the SFX toggle (service
   panel, store.sfx) and silent while the sleep timer runs (engine state:
   snapshot sleep.active, published by engine/sleep.js — not any skin's
   button lamp). The click blip fires for CLASSIC's chunky controls
   (.btn, .tab, .preset, .skin) and for any element a skin marks [data-sfx]. */

import { store } from './state.js';
import { getState } from './engine/snapshot.js';

let ctx = null;
let dead = false;

function ac() {
  if (dead) return null;
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  } catch {
    dead = true;
    return null;
  }
}

const allowed = () => store.sfx && !getState().sleep.active;

/* soft UI blip: a 60 ms square pip, very low */
export function blip() {
  if (!allowed()) return;
  const a = ac();
  if (!a) return;
  try {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'square';
    o.frequency.value = 1240;
    g.gain.setValueAtTime(0.035, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.06);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + 0.07);
  } catch { /* silent */ }
}

/* short radio static when a new station is dialed */
export function staticBurst() {
  if (!allowed()) return;
  const a = ac();
  if (!a) return;
  try {
    const n = Math.floor(a.sampleRate * 0.18);
    const buf = a.createBuffer(1, n, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
    const s = a.createBufferSource();
    const g = a.createGain();
    const f = a.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 2400;
    f.Q.value = 0.6;
    g.gain.value = 0.06;
    s.buffer = buf;
    s.connect(f).connect(g).connect(a.destination);
    s.start();
  } catch { /* silent */ }
}

/* the dial needle landing on a station while turning (engine/dial.js
   'rr:dialtick', CONCEPTS §4): the same static, at most one per 80 ms so a
   fast spin is a crackle, not a pile-up. Gated like every other sound
   (staticBurst checks allowed()). */
const DIALTICK_GAP_MS = 80;
let lastTick = -Infinity;
function dialTick() {
  if (!allowed()) return;
  const now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  if (now - lastTick < DIALTICK_GAP_MS) return;
  lastTick = now;
  staticBurst();
}

export function initSfx() {
  document.addEventListener('rr:play', staticBurst);
  document.addEventListener('rr:dialtick', dialTick);
  // delegated: one listener for every chunky button on the chassis;
  // [data-sfx] lets other skins opt their own controls in
  document.addEventListener('click', e => {
    if (e.target.closest('.btn, .tab, .preset, .skin, [data-sfx]')) blip();
  });
}
