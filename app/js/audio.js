/* audio.js — the one <audio> element, transport state machine and LCD status.
   CONTRACT: only this module touches audio.src / audio.play / audio.volume.
   Statuses: st-off / st-buf / st-on / st-err / st-pause (CSS classes on #lcdStatus);
   STANDBY (st-pause) = a resumed station loaded but not yet playing.
   Render modules request playback via the DOM event 'rr:play' (see AGENTS.md). */

import { el } from './dom.js';
import { store, search, addHistory, addSong, save, load, LS, mini } from './state.js';
import { refreshActiveRows, renderHistory, renderLog, stepPreset } from './render.js';
import { proxiedUrl, whenProxyReady, setTrayTooltip, setTrayEq, listenMeta, getLastTitle } from './proxy.js';
import { stationLocalTime } from './tz.js';
import { initVisualizer } from './visualizer.js';

const audio = new Audio();
audio.preload = 'none';
audio.volume = store.volume / 100;
let bufTimer = null;

/* dead-stream recovery: brief pixel static, then auto-retry with backoff;
   after the last attempt the transport gives up (PLAY retries from scratch) */
const RETRY_DELAYS = [1000, 2000, 4000];
let retries = 0;
let retryTimer = null;

/* now-playing: song title arrives via 'rr:meta' (proxy.js); compact/wide
   show it permanently on LCD line 2 (D8) — mini keeps the old 8 s
   alternation on the single title line */
let songTitle = null;
let showSong = false;

const inMini = () => document.body.classList.contains('mini');

/* line 2 shows the song, or a ~1.5 s transient (VOL 62 / MUTED · VOL 62) */
let transTimer = null;
function paintSong() {
  el.lcdSong.textContent = songTitle ? '\u266A ' + songTitle.toUpperCase() : '';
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
  if (showSong && songTitle && store.current) return '\u266A ' + songTitle.toUpperCase();
  return store.current ? store.current.name.toUpperCase() : 'NO STATION LOADED';
}

/* ---- LCD status + marquee ---- */

/* last transport-owned status — a transient override (SCANNING...) is
   restored from this memo when its owner says it's done */
let statusMemo = { kind: 'off', text: 'OFF' };

/* faceplate transport state (CSS reads it: lamps, PLAY icon swap) */
const FACEPLATE_STATE = { off: 'standby', pause: 'standby', buf: 'tuning', on: 'onair', err: 'nosignal' };

function setStatus(kind, text) {
  statusMemo = { kind, text };
  el.faceplate.dataset.state = FACEPLATE_STATE[kind] || 'standby';
  el.lcdStatus.className = 'st-' + kind;
  el.lcdStatus.textContent = text;
}

function metaText(st) {
  return (st.codec ? st.codec.toUpperCase() : 'RADIO') +
    (st.bitrate ? ' ' + st.bitrate + 'K' : '') +
    (st.countrycode ? ' \u00B7 ' + st.countrycode : '');
}

/* LCD meta = codec/bitrate/country + the station's local time (C7) */
function updateMeta() {
  if (!store.current) return;
  const t = stationLocalTime(store.current.countrycode);
  el.lcdMeta.textContent = metaText(store.current) + (t ? ' \u00B7 ' + t : '');
}

/* brief pixel-static burst on the LCD (stream died / retuning) */
function lcdStatic(ms = 700) {
  el.lcd.classList.add('static');
  setTimeout(() => el.lcd.classList.remove('static'), ms);
}

/* CRT warm-up: a short brightness flicker when the tube comes on */
function lcdWarmup() {
  el.lcd.classList.add('warmup');
  setTimeout(() => el.lcd.classList.remove('warmup'), 750);
}

function clearRetry() {
  clearTimeout(retryTimer);
  retryTimer = null;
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

/* the raw tuning step (src + play + buffer watchdog), shared by playStation
   and the retry path; callers own the status text around it */
function tune(st) {
  clearRetry();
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
  audio.play().catch(() => handleStreamDeath());
  clearTimeout(bufTimer);
  bufTimer = setTimeout(() => {
    if (store.wantPlay && audio.paused) handleStreamDeath();
  }, 15000);
}

function playStation(st) {
  if (!st || !st.url_resolved) return;
  store.current = st;
  store.wantPlay = true;
  retries = 0;
  songTitle = null;
  showSong = false;
  document.body.classList.remove('has-song');
  setMarquee(marqueeText());
  paintSong();
  updateMeta();
  setStatus('buf', 'TUNING...');
  tune(st);
  pushMediaSession();
  setTrayTooltip(st.name);
  addHistory(st);
  save(LS.last, mini(st));       // remembered for the next launch (D8)
  renderHistory();
  refreshActiveRows();
  syncTransport();
}

/* a stream died mid-tune: static burst, retry with backoff, then give up */
function handleStreamDeath() {
  if (!store.current || !store.wantPlay || retryTimer) { syncTransport(); return; }
  clearTimeout(bufTimer);
  if (retries < RETRY_DELAYS.length) {
    retries++;
    lcdStatic();
    setStatus('err', 'SIGNAL LOST \u2014 RETRY ' + retries + '/' + RETRY_DELAYS.length);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (store.wantPlay && store.current) {
        setStatus('buf', 'TUNING...');
        tune(store.current);
      }
    }, RETRY_DELAYS[retries - 1]);
  } else {
    retries = 0;
    store.wantPlay = false;      // give up; PLAY retries the station from scratch
    setStatus('err', 'NO SIGNAL');
  }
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
      artwork: store.current.favicon ? [{ src: store.current.favicon, sizes: 'any' }] : [],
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
    retries = 0;
    store.wantPlay = true;
    setStatus('buf', 'TUNING...');
    audio.play().catch(() => handleStreamDeath());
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
  retries = 0;
  clearRetry();
  clearTimeout(bufTimer);
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  save(LS.last, null);           // an explicit stop forgets the resume station
  setStatus('off', 'OFF');
  document.body.classList.remove('has-song');
  el.lcdMeta.textContent = '';
  setMarquee(marqueeText());
  paintSong();
  setTrayTooltip('RADIO-TRON 3000');
  refreshActiveRows();
  syncTransport();
}

function syncTransport() {
  const playing = !!store.current && !audio.paused && store.wantPlay;
  store.playing = playing;
  document.body.classList.toggle('playing', playing);   // cassette reels (C2)
  el.btnPlayLabel.textContent = playing ? 'PAUSE' : (statusMemo.kind === 'err' ? 'RETRY' : 'PLAY');
  el.btnPlay.classList.toggle('playing', playing);
  el.btnStop.disabled = !store.current;
  setTrayEq(playing);
  refreshActiveRows();
}

audio.addEventListener('playing', () => {
  clearTimeout(bufTimer);
  clearRetry();
  retries = 0;
  if (store.wantPlay) {
    if (!store.playing) lcdWarmup();   // CRT power-on flicker (cold start only)
    setStatus('on', 'ON AIR');
    syncTransport();
  }
});
audio.addEventListener('waiting', () => { if (store.wantPlay) setStatus('buf', 'TUNING...'); });
audio.addEventListener('stalled', () => { if (store.wantPlay) setStatus('buf', 'TUNING...'); });
audio.addEventListener('pause', () => {
  // store.current is already null when stopRadio() paused us — only a real
  // pause of a loaded station shows PAUSED (user pause OR buffer stall)
  if (store.current && !audio.ended) setStatus('pause', 'PAUSED');
  syncTransport();
});
audio.addEventListener('error', handleStreamDeath);

/* ---- volume ---- */

/* sleep-timer fade: scales the audible volume without touching store.volume
   (the slider keeps the user's chosen level; the fade is multiplicative) */
let fadeFactor = 1;

function setVolumeFade(f) {
  fadeFactor = Math.min(1, Math.max(0, Number(f) || 0));
  audio.volume = (store.volume / 100) * fadeFactor;
}

function setVolume(v, keepMute) {
  store.volume = Math.min(100, Math.max(0, Math.round(v)));
  audio.volume = (store.volume / 100) * fadeFactor;
  if (!keepMute) audio.muted = false;          // nudging volume cancels mute
  el.btnMute.classList.toggle('pressed', audio.muted);
  el.vol.value = store.volume;
  el.volSlider.style.setProperty('--vol', store.volume + '%');   // fader paint (D7)
  el.volPct.textContent = audio.muted ? '---' : String(store.volume);
  showTransient('VOL ' + store.volume);
  save(LS.vol, store.volume);
}

function toggleMute() {
  audio.muted = !audio.muted;
  el.btnMute.classList.toggle('pressed', audio.muted);
  el.volPct.textContent = audio.muted ? '---' : String(store.volume);
  showTransient(audio.muted ? 'MUTED \u00B7 VOL ' + store.volume : 'VOL ' + store.volume);
}

/* ---- wiring ---- */

export function initAudio() {
  // attach (hidden) so tests/devtools can inspect the element's state
  audio.style.display = 'none';
  document.body.appendChild(audio);
  el.vol.addEventListener('input', () => setVolume(Number(el.vol.value)));
  // mouse wheel over the fader adjusts volume (D7)
  el.volSlider.addEventListener('wheel', e => {
    e.preventDefault();
    setVolume(store.volume + (e.deltaY < 0 ? 5 : -5));
  }, { passive: false });
  el.btnMute.addEventListener('click', toggleMute);
  el.btnPlay.addEventListener('click', togglePlay);
  el.btnStop.addEventListener('click', stopRadio);
  // rows/presets request playback through this event (dispatched by render.js)
  document.addEventListener('rr:play', e => playStation(e.detail));
  // transient LCD status from outside the transport (SCAN's busy state, B8);
  // {restore:true} puts the transport's own status back
  document.addEventListener('rr:status', e => {
    if (!e.detail) return;
    if (e.detail.restore) {
      el.lcdStatus.className = 'st-' + statusMemo.kind;
      el.lcdStatus.textContent = statusMemo.text;
    } else {
      el.lcdStatus.className = 'st-' + (e.detail.kind || 'buf');
      el.lcdStatus.textContent = e.detail.text || '...';
    }
  });
  // song titles: the proxy's event is the instant path, polling the Rust
  // state is the authority (Tauri event delivery proved lossy in the field)
  const applyTitle = title => {
    if (!store.current || !title || title === songTitle) return;
    songTitle = title;
    showSong = true;
    document.body.classList.add('has-song');      // VFD ♪ ICY annunciator
    addSong(title, store.current);                // LOG tape (Phase 3)
    renderLog();
    if (inMini()) setMarquee(marqueeText());       // mini: alternates on line 1
    else if (!transTimer) paintSong();             // full: permanent line 2
    pushMediaSession();
    setTrayTooltip(store.current.name + ' \u266A ' + title);
  };
  listenMeta(applyTitle);
  setInterval(() => { getLastTitle().then(applyTitle); }, 3000);
  // MINI keeps the station ↔ song alternation on the title line; full
  // windows pin the song to line 2 instead (D8)
  setInterval(() => {
    if (!store.current || !songTitle || audio.paused) return;
    if (!inMini()) return;
    showSong = !showSong;
    setMarquee(marqueeText());
  }, 8000);
  // station's local time drifts — refresh the readout every 30 s (C7)
  setInterval(updateMeta, 30000);
  // session data estimate: bitrate × seconds on air (D7, display only)
  setInterval(() => {
    if (store.playing && store.current && store.current.bitrate) {
      store.estBytes += (Number(store.current.bitrate) || 0) * 1000 / 8 * 5;
    }
  }, 5000);
  // network came back mid-session: retry a station that hit NO SIGNAL (D12)
  addEventListener('online', () => {
    if (store.current && el.lcdStatus.classList.contains('st-err')) playStation(store.current);
  });
  // hardware media keys / Windows SMTC transport
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.setActionHandler('play', togglePlay); } catch { /* unsupported key */ }
    try { navigator.mediaSession.setActionHandler('pause', togglePlay); } catch { /* unsupported key */ }
    try { navigator.mediaSession.setActionHandler('stop', stopRadio); } catch { /* unsupported key */ }
    // prev/next media keys step the preset slots (Phase 3)
    try { navigator.mediaSession.setActionHandler('previoustrack', () => stepPreset(-1)); } catch { /* unsupported key */ }
    try { navigator.mediaSession.setActionHandler('nexttrack', () => stepPreset(1)); } catch { /* unsupported key */ }
  }
  initVisualizer(audio);
  // resume the last session: station loaded and shown on the LCD, paused
  // (STANDBY) until PLAY — or straight on air when AUTO-PLAY is set (B5)
  const last = load(LS.last, null);
  if (last && last.url_resolved) {
    store.current = last;
    if (store.autoplay) {
      // never tune before the proxy port is known — a direct URL here would
      // lose ICY titles and the visualizer for the whole session (N1)
      whenProxyReady().then(() => playStation(last));
    } else {
      updateMeta();
      setMarquee(marqueeText());
      setStatus('pause', 'STANDBY');
    }
  }
  setVolume(store.volume);
  syncTransport();
}

function pausePlayback() {
  if (!store.current) return;
  store.wantPlay = false;
  audio.pause();
}

export { playStation, togglePlay, stopRadio, pausePlayback, setVolume, setVolumeFade, toggleMute, syncTransport };
