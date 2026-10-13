/* audio.js — the one <audio> element, transport state machine and LCD status.
   CONTRACT: only this module touches audio.src / audio.play / audio.volume.
   Statuses: st-off / st-buf / st-on / st-err / st-pause (CSS classes on #lcdStatus).
   Render modules request playback via the DOM event 'rr:play' (see AGENTS.md). */

import { el } from './dom.js';
import { store, search, addHistory, save, LS } from './state.js';
import { refreshActiveRows, renderHistory } from './render.js';

const audio = new Audio();
audio.preload = 'none';
audio.volume = store.volume / 100;
let bufTimer = null;

/* ---- LCD status + marquee ---- */

function setStatus(kind, text) {
  el.lcdStatus.className = 'st-' + kind;
  el.lcdStatus.textContent = text;
}

function setMarquee(text) {
  el.lcdText.textContent = text;
  el.lcdTitle.classList.remove('marquee');
  // measure after fonts settle; animate only when the text truly overflows
  const measure = () => {
    if (el.lcdText.getBoundingClientRect().width > el.lcdTitle.parentElement.clientWidth + 8) {
      const t = text + '   \u2726   ';
      el.lcdText.textContent = t + t;
      el.lcdTitle.classList.add('marquee');
    }
  };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
  else requestAnimationFrame(measure);
}

/* ---- transport ---- */

function playStation(st) {
  if (!st || !st.url_resolved) return;
  store.current = st;
  store.wantPlay = true;
  setMarquee(st.name.toUpperCase());
  el.lcdMeta.textContent =
    (st.codec ? st.codec.toUpperCase() : 'RADIO') +
    (st.bitrate ? ' ' + st.bitrate + 'K' : '') +
    (st.countrycode ? ' \u00B7 ' + st.countrycode : '');
  setStatus('buf', 'TUNING...');
  audio.src = st.url_resolved;
  audio.play().catch(() => {
    if (store.wantPlay) setStatus('err', 'NO SIGNAL');
  });
  clearTimeout(bufTimer);
  bufTimer = setTimeout(() => {
    if (store.wantPlay && audio.paused) setStatus('err', 'NO SIGNAL');
  }, 15000);
  pushMediaSession();
  addHistory(st);
  renderHistory();
  refreshActiveRows();
  syncTransport();
}

/* media keys / OS integration (harmless if unsupported) */
function pushMediaSession() {
  if (!('mediaSession' in navigator) || !store.current) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: store.current.name,
      artist: store.current.country || 'INTERNET RADIO',
      album: 'RADIO-TRON 3000',
    });
  } catch { /* ignore */ }
}

function togglePlay() {
  if (!store.current) {           // nothing loaded: play first station on the dial
    const first = search.stations[0] || store.favorites[0] || store.history[0];
    if (first) playStation(first);
    return;
  }
  if (audio.paused) {
    if (!audio.src) { playStation(store.current); return; }
    store.wantPlay = true;
    setStatus('buf', 'TUNING...');
    audio.play().catch(() => setStatus('err', 'NO SIGNAL'));
  } else {
    store.wantPlay = false;
    audio.pause();
  }
}

function stopRadio() {
  store.wantPlay = false;
  store.current = null;
  clearTimeout(bufTimer);
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  setStatus('off', 'OFF');
  el.lcdMeta.textContent = '';
  setMarquee('NO STATION LOADED');
  refreshActiveRows();
  syncTransport();
}

function syncTransport() {
  const playing = !!store.current && !audio.paused && store.wantPlay;
  el.btnPlay.textContent = playing ? 'PAUSE' : 'PLAY';
  el.btnPlay.classList.toggle('playing', playing);
}

audio.addEventListener('playing', () => {
  clearTimeout(bufTimer);
  if (store.wantPlay) { setStatus('on', 'ON AIR'); syncTransport(); }
});
audio.addEventListener('waiting', () => { if (store.wantPlay) setStatus('buf', 'TUNING...'); });
audio.addEventListener('stalled', () => { if (store.wantPlay) setStatus('buf', 'TUNING...'); });
audio.addEventListener('pause', () => {
  // store.current is already null when stopRadio() paused us — only a real
  // pause of a loaded station shows PAUSED (user pause OR buffer stall)
  if (store.current && !audio.ended) setStatus('pause', 'PAUSED');
  syncTransport();
});
audio.addEventListener('error', () => {
  if (!store.current) return;
  clearTimeout(bufTimer);
  if (store.wantPlay) setStatus('err', 'NO SIGNAL');
  syncTransport();
});

/* ---- volume ---- */

function setVolume(v, keepMute) {
  store.volume = Math.min(100, Math.max(0, Math.round(v)));
  audio.volume = store.volume / 100;
  if (!keepMute) audio.muted = false;          // nudging volume cancels mute
  el.btnMute.classList.toggle('pressed', audio.muted);
  el.vol.value = store.volume;
  el.volPct.textContent = audio.muted ? '---' : String(store.volume);
  save(LS.vol, store.volume);
}

function toggleMute() {
  audio.muted = !audio.muted;
  el.btnMute.classList.toggle('pressed', audio.muted);
  el.volPct.textContent = audio.muted ? '---' : String(store.volume);
}

/* ---- wiring ---- */

export function initAudio() {
  el.vol.addEventListener('input', () => setVolume(Number(el.vol.value)));
  el.btnMute.addEventListener('click', toggleMute);
  el.btnPlay.addEventListener('click', togglePlay);
  el.btnStop.addEventListener('click', stopRadio);
  // rows/presets request playback through this event (dispatched by render.js)
  document.addEventListener('rr:play', e => playStation(e.detail));
  // hardware media keys / Windows SMTC transport
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.setActionHandler('play', togglePlay); } catch { /* unsupported key */ }
    try { navigator.mediaSession.setActionHandler('pause', togglePlay); } catch { /* unsupported key */ }
    try { navigator.mediaSession.setActionHandler('stop', stopRadio); } catch { /* unsupported key */ }
  }
  setVolume(store.volume);
}

export { playStation, togglePlay, stopRadio, setVolume, syncTransport };
