/* engine/analyser.js — the WebAudio analyser behind every skin's visuals
   (skin-evolution T1.7). CONTRACT: engine/player.js calls initAnalyser(audio)
   once with THE <audio> element. The chain is built on the first 'playing'
   inside ONE try block and fails SAFE (AGENTS.md invariant 11): analyser →
   destination is connected BEFORE createMediaElementSource reroutes the
   element; on any error the analyser disables itself for the session and
   audio keeps flowing. Only untainted data arrives when the stream comes
   through the local proxy with crossOrigin (invariant 10) — in a plain
   browser the bins stay zero and level() is 0.
   Readers: read(arr) / level() / bins() / isActive(); presentation code
   (skins/classic/bars.js) hears start / stop / fail through onActivity(fn).
   Imports nothing and never touches the page. */

let audioCtx = null;
let analyser = null;
let disabled = false;
let wired = false;
let frame = null;                     // scratch buffer for level()
const subs = new Set();

function notify(kind) {
  for (const fn of subs) {
    try { fn(kind); } catch { /* a painter bug never breaks the chain */ }
  }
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
    analyser.smoothingTimeConstant = 0.55;     // the bars' envelope adds the punch
    analyser.connect(audioCtx.destination);    // route BEFORE the source reroutes audio
    const source = audioCtx.createMediaElementSource(audio);
    try {
      source.connect(analyser);
    } catch {
      // analyser branch failed — keep sound alive, drop the visuals
      source.connect(audioCtx.destination);
      analyser = null;
    }
    if (analyser) frame = new Uint8Array(analyser.frequencyBinCount);
    audioCtx.resume?.().catch(() => {});
  } catch {
    disabled = true;
    if (audioCtx) { try { audioCtx.close(); } catch { /* already dead */ } }
    audioCtx = null;
    analyser = null;
    frame = null;
    notify('fail');                            // painters show an honest flat baseline
  }
}

/* once, with the player's element; idempotent */
export function initAnalyser(audio) {
  if (wired || !audio) return;
  wired = true;
  audio.addEventListener('playing', () => {
    ensureChain(audio);
    if (disabled) return;
    notify('start');
  });
  audio.addEventListener('pause', () => notify('stop'));
  audio.addEventListener('error', () => notify('stop'));
}

/* fn(kind): 'start' (on air, chain usable), 'stop' (pause/error), 'fail'
   (chain could not be built; nothing more will come). Returns unsubscribe. */
export function onActivity(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

/* an analyser node exists and the chain is not disabled */
export function isActive() {
  return !!analyser && !disabled;
}

/* frequency bin count (0 while inactive) */
export function bins() {
  return isActive() ? analyser.frequencyBinCount : 0;
}

/* fill a Uint8Array with the current byte frequency data; false (array
   untouched) while inactive */
export function read(arr) {
  if (!isActive() || !arr) return false;
  try { analyser.getByteFrequencyData(arr); return true; } catch { return false; }
}

/* 0..1 mean of the current frame; 0 when disabled or without data */
export function level() {
  if (!isActive()) return 0;
  if (!frame || frame.length !== analyser.frequencyBinCount) frame = new Uint8Array(analyser.frequencyBinCount);
  if (!read(frame) || !frame.length) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i];
  return sum / frame.length / 255;
}
