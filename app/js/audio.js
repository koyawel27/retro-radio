/* audio.js — the one <audio> element, transport state machine and LCD status.
   CONTRACT: only this module touches audio.src / audio.play / audio.volume.
   Statuses: st-off / st-buf / st-on / st-err / st-pause (CSS classes on #lcdStatus).
   Render modules request playback via the DOM event 'rr:play' (see AGENTS.md). */

import { el } from './dom.js';
import { store, search, addHistory, save, LS } from './state.js';
import { refreshActiveRows, renderHistory } from './render.js';
import { proxiedUrl, setTrayTooltip, listenMeta, getLastTitle } from './proxy.js';
import { initVisualizer } from './visualizer.js';

const audio = new Audio();
audio.preload = 'none';
audio.volume = store.volume / 100;
let bufTimer = null;

/* now-playing: song title arrives via 'rr:meta' (proxy.js); the LCD marquee
   alternates between the station name and the song while playing */
let songTitle = null;
let showSong = false;

function marqueeText() {
  if (showSong && songTitle && store.current) return '\u266A ' + songTitle.toUpperCase();
  return store.current ? store.current.name.toUpperCase() : 'NO STATION LOADED';
}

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
  songTitle = null;
  showSong = false;
  setMarquee(marqueeText());
  el.lcdMeta.textContent =
    (st.codec ? st.codec.toUpperCase() : 'RADIO') +
    (st.bitrate ? ' ' + st.bitrate + 'K' : '') +
    (st.countrycode ? ' \u00B7 ' + st.countrycode : '');
  setStatus('buf', 'TUNING...');
  // under Tauri the stream flows through the local proxy (CORS + ICY
  // metadata + WebAudio); elsewhere directly to the station host
  const proxied = proxiedUrl(st.url_resolved);
  if (proxied) {
    audio.crossOrigin = 'anonymous';
    audio.src = proxied;
  } else {
    audio.removeAttribute('crossorigin');
    audio.src = st.url_resolved;
  }
  audio.play().catch(() => {
    if (store.wantPlay) setStatus('err', 'NO SIGNAL');
  });
  clearTimeout(bufTimer);
  bufTimer = setTimeout(() => {
    if (store.wantPlay && audio.paused) setStatus('err', 'NO SIGNAL');
  }, 15000);
  pushMediaSession();
  setTrayTooltip(st.name);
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
      title: songTitle || store.current.name,
      artist: store.current.name,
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
  songTitle = null;
  showSong = false;
  clearTimeout(bufTimer);
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  setStatus('off', 'OFF');
  el.lcdMeta.textContent = '';
  setMarquee(marqueeText());
  setTrayTooltip('RADIO-TRON 3000');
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
  // attach (hidden) so tests/devtools can inspect the element's state
  audio.style.display = 'none';
  document.body.appendChild(audio);
  el.vol.addEventListener('input', () => setVolume(Number(el.vol.value)));
  el.btnMute.addEventListener('click', toggleMute);
  el.btnPlay.addEventListener('click', togglePlay);
  el.btnStop.addEventListener('click', stopRadio);
  // rows/presets request playback through this event (dispatched by render.js)
  document.addEventListener('rr:play', e => playStation(e.detail));
  // song titles: the proxy's event is the instant path, polling the Rust
  // state is the authority (Tauri event delivery proved lossy in the field)
  const applyTitle = title => {
    if (!store.current || !title || title === songTitle) return;
    songTitle = title;
    showSong = true;
    if (!audio.paused) setMarquee(marqueeText());
    pushMediaSession();
    setTrayTooltip(store.current.name + ' \u266A ' + title);
  };
  listenMeta(applyTitle);
  setInterval(() => { getLastTitle().then(applyTitle); }, 3000);
  // alternate station name / song title on the LCD while playing
  setInterval(() => {
    if (!store.current || !songTitle || audio.paused) return;
    showSong = !showSong;
    setMarquee(marqueeText());
  }, 8000);
  // hardware media keys / Windows SMTC transport
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.setActionHandler('play', togglePlay); } catch { /* unsupported key */ }
    try { navigator.mediaSession.setActionHandler('pause', togglePlay); } catch { /* unsupported key */ }
    try { navigator.mediaSession.setActionHandler('stop', stopRadio); } catch { /* unsupported key */ }
  }
  initVisualizer(audio);
  setVolume(store.volume);
}

function pausePlayback() {
  if (!store.current) return;
  store.wantPlay = false;
  audio.pause();
}

export { playStation, togglePlay, stopRadio, pausePlayback, setVolume, syncTransport };
