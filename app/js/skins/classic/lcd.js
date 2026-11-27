/* skins/classic/lcd.js — CLASSIC's transport presentation (skin-evolution
   T1.2): every element write the old audio.js made, moved here unchanged,
   plus the CLASSIC control wiring (fader input + wheel, MUTE, PLAY, STOP).
   CONTRACT: registers a painter with engine/player.js at import time; the
   engine calls these hooks synchronously at the exact place the old DOM
   write happened, so timing and order are identical. Owns presentation
   timers: the 1.5 s VOL/MUTED transient on line 2 and the mini 8 s
   station ↔ song alternation on line 1 (full windows pin the song to line 2,
   D8). Marquee overflow measurement lives here; the engine only says when.
   User content (station names, song titles) only via textContent. */

import { el } from '../../dom.js';
import { store } from '../../state.js';
import { refreshActiveRows, renderHistory, renderLog } from '../../render.js';
import {
  setPainter, isPaused,
  togglePlay, stopRadio, setVolume, toggleMute,
} from '../../engine/player.js';
import { initBars } from './bars.js';

const inMini = () => document.body.classList.contains('mini');

/* line-2 song memo (mirrors the engine's current title) and whether the mini
   title line currently shows the song instead of the station */
let songTitle = null;
let showSong = false;

/* line 2 shows the song, or a ~1.5 s transient (VOL 62 / MUTED · VOL 62) */
let transTimer = null;
function paintSong() {
  el.lcdSong.textContent = songTitle ? '♪ ' + songTitle.toUpperCase() : '';
}
function showTransient(text) {
  if (inMini()) return;                 // mini has no line 2
  el.lcdSong.textContent = text;
  el.lcdSong.classList.add('trans');
  clearTimeout(transTimer);
  transTimer = setTimeout(() => {
    transTimer = null;
    el.lcdSong.classList.remove('trans');
    paintSong();
  }, 1500);
}

function marqueeText() {
  if (showSong && songTitle && store.current) return '♪ ' + songTitle.toUpperCase();
  return store.current ? store.current.name.toUpperCase() : 'NO STATION LOADED';
}

function setMarquee(text) {
  el.lcdText.textContent = text;
  el.lcdTitle.classList.remove('marquee');
  // measure after fonts settle; animate only when the text truly overflows
  const measure = () => {
    if (el.lcdText.getBoundingClientRect().width > el.lcdTitle.parentElement.clientWidth + 8) {
      const t = text + '   ✦   ';
      el.lcdText.textContent = t + t;
      el.lcdTitle.classList.add('marquee');
    }
  };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  else requestAnimationFrame(measure);
}

const painter = {
  attachMedia(audio) {
    audio.style.display = 'none';
    document.body.appendChild(audio);
  },
  status(kind, text, faceplateState) {
    el.faceplate.dataset.state = faceplateState;
    el.lcdStatus.className = 'st-' + kind;
    el.lcdStatus.textContent = text;
  },
  notice(kind, text) {
    el.lcdStatus.className = 'st-' + kind;
    el.lcdStatus.textContent = text;
  },
  meta(text) {
    el.lcdMeta.textContent = text;
  },
  marquee() {
    setMarquee(marqueeText());
  },
  songCleared() {
    songTitle = null;
    showSong = false;
    document.body.classList.remove('has-song');
    setMarquee(marqueeText());
    paintSong();
  },
  songArrived(title) {
    songTitle = title;
    showSong = true;
    document.body.classList.add('has-song');      // VFD ♪ ICY annunciator
    if (inMini()) setMarquee(marqueeText());       // mini: alternates on line 1
    else if (!transTimer) paintSong();             // full: permanent line 2
  },
  fx(kind, ms) {
    // 'static': pixel-static burst (stream died / retuning);
    // 'warmup': CRT brightness flicker when the tube comes on
    if (kind !== 'static' && kind !== 'warmup') return;
    el.lcd.classList.add(kind);
    setTimeout(() => el.lcd.classList.remove(kind), ms);
  },
  transport({ playing, label, stopDisabled }) {
    document.body.classList.toggle('playing', playing);   // cassette reels (C2)
    el.btnPlayLabel.textContent = label;
    el.btnPlay.classList.toggle('playing', playing);
    el.btnStop.disabled = stopDisabled;
  },
  volume({ volume, muted, transient, slider }) {
    el.btnMute.classList.toggle('pressed', muted);
    if (slider) {
      el.vol.value = volume;
      el.volSlider.style.setProperty('--vol', volume + '%');   // fader paint (D7)
    }
    el.volPct.textContent = muted ? '---' : String(volume);
    showTransient(transient);
  },
  rowsChanged() { refreshActiveRows(); },
  historyChanged() { renderHistory(); },
  logChanged() { renderLog(); },
};

setPainter(painter);

let wired = false;

/* CLASSIC controls → engine commands, the mini alternation timer and the
   bars; called by audio.js initAudio() before the engine init */
export function initClassicLcd() {
  if (wired) return;
  wired = true;
  el.vol.addEventListener('input', () => setVolume(Number(el.vol.value)));
  // mouse wheel over the fader adjusts volume (D7)
  el.volSlider.addEventListener('wheel', e => {
    e.preventDefault();
    setVolume(store.volume + (e.deltaY < 0 ? 5 : -5));
  }, { passive: false });
  el.btnMute.addEventListener('click', toggleMute);
  el.btnPlay.addEventListener('click', togglePlay);
  el.btnStop.addEventListener('click', stopRadio);
  // MINI keeps the station ↔ song alternation on the title line; full
  // windows pin the song to line 2 instead (D8)
  setInterval(() => {
    if (!store.current || !songTitle || isPaused()) return;
    if (!inMini()) return;
    showSong = !showSong;
    setMarquee(marqueeText());
  }, 8000);
  initBars();
}
