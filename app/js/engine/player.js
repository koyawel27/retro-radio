/* engine/player.js — the one <audio> element and the transport state machine
   (skin-evolution T1.2; logic moved here unchanged from audio.js).
   CONTRACT: only this module touches audio.src / audio.play / audio.volume
   (AGENTS.md invariants 3, 10). Statuses (statusKind): off / buf / on / err /
   pause; STANDBY (pause) = a resumed station loaded but not yet playing.
   Playback requests arrive as the DOM event 'rr:play'; transient notices as
   'rr:status'. State goes out through engine/snapshot.js publish().

   NO page access here (ENGINE-CONVENTIONS.md purity check). Every write the
   old audio.js made to CLASSIC's elements is now a synchronous call to the
   registered painter, at exactly the place the write used to happen:
     painter.attachMedia(audio)               once at init (element into the page)
     painter.status(kind, text, faceplate)    transport-owned status line
     painter.notice(kind, text)               rr:status override / restore
     painter.meta(text)                       codec/bitrate/country · local time
     painter.marquee()                        repaint title line from store.current
     painter.songCleared()                    new station / stop: no song yet
     painter.songArrived(title)               a new ICY title
     painter.fx('static'|'warmup', ms)        LCD effects
     painter.transport({playing, label, stopDisabled})
     painter.volume({volume, muted, transient, slider})
     painter.rowsChanged() / historyChanged() / logChanged()
   Missing painter or hook = nothing painted; the engine still works.

   Media-key prev/next step the preset slots through engine/presets.js
   stepPreset (T1.6; presets.js never imports this module). */

import { store, search, addHistory, addSong, save, load, LS, mini } from '../state.js';
import { proxiedUrl, whenProxyReady, setTrayTooltip, setTrayEq, listenMeta, getLastTitle } from '../proxy.js';
import { stationLocalTime } from '../tz.js';
import { publish, refreshPresets, stationOf, getState } from './snapshot.js';
import { initAnalyser } from './analyser.js';
import { stepPreset } from './presets.js';

const audio = new Audio();
audio.preload = 'none';
audio.volume = store.volume / 100;
let bufTimer = null;
/* stall watchdog (R2): audio.currentTime at the latest waiting/stalled event
   while a stall watchdog is pending on bufTimer; null = none pending */
let stallBase = null;

let painter = null;

/* the active presentation's synchronous hooks (see header); null clears */
export function setPainter(p) { painter = p || null; }

function paint(hook, ...args) {
  const fn = painter && painter[hook];
  if (typeof fn === 'function') fn.apply(painter, args);
}

/* element-level paused flag (presentation timers ask it, e.g. mini alternation) */
export function isPaused() { return audio.paused; }

function clearWatchdog() {
  clearTimeout(bufTimer);
  bufTimer = null;
  stallBase = null;
}

/* dead-stream recovery: brief pixel static, then auto-retry with backoff;
   after the last attempt the transport gives up (PLAY retries from scratch) */
const RETRY_DELAYS = [1000, 2000, 4000];
let retries = 0;
let retryTimer = null;

/* now-playing: song title arrives via 'rr:meta' / the get_last_title poll */
let songTitle = null;

/* ---- status ---- */

/* last transport-owned status — a transient override (SCANNING...) is
   restored from this memo when its owner says it's done */
let statusMemo = { kind: 'off', text: 'OFF' };

/* faceplate transport state (lamps, PLAY icon swap) */
const FACEPLATE_STATE = { off: 'standby', pause: 'standby', buf: 'tuning', on: 'onair', err: 'nosignal' };

function setStatus(kind, text) {
  statusMemo = { kind, text };
  paint('status', kind, text, FACEPLATE_STATE[kind] || 'standby');
  publish({ transport: FACEPLATE_STATE[kind] || 'standby', statusKind: kind, statusText: text, notice: null });
}

function metaText(st) {
  return (st.codec ? st.codec.toUpperCase() : 'RADIO') +
    (st.bitrate ? ' ' + st.bitrate + 'K' : '') +
    (st.countrycode ? ' · ' + st.countrycode : '');
}

/* meta = codec/bitrate/country + the station's local time (C7) */
function updateMeta() {
  if (!store.current) return;
  const t = stationLocalTime(store.current.countrycode);
  paint('meta', metaText(store.current) + (t ? ' · ' + t : ''));
  publish({ meta: metaText(store.current), localTime: t || '' });
}

function clearRetry() {
  clearTimeout(retryTimer);
  retryTimer = null;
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
  clearWatchdog();
  bufTimer = setTimeout(() => {
    bufTimer = null;
    if (store.wantPlay && audio.paused) handleStreamDeath();
  }, 15000);
}

function playStation(st) {
  if (!st || !st.url_resolved) return;
  store.current = st;
  store.wantPlay = true;
  retries = 0;
  songTitle = null;
  publish({ station: stationOf(st), song: null });
  paint('songCleared');
  updateMeta();
  setStatus('buf', 'TUNING...');
  tune(st);
  pushMediaSession();
  setTrayTooltip(st.name);
  addHistory(st);
  save(LS.last, mini(st));       // remembered for the next launch (D8)
  paint('historyChanged');
  paint('rowsChanged');
  syncTransport();
}

/* a stream died mid-tune: static burst, retry with backoff, then give up */
function handleStreamDeath() {
  if (!store.current || !store.wantPlay || retryTimer) { syncTransport(); return; }
  clearWatchdog();
  if (retries < RETRY_DELAYS.length) {
    retries++;
    paint('fx', 'static', 700);
    setStatus('err', 'SIGNAL LOST — RETRY ' + retries + '/' + RETRY_DELAYS.length);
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
    clearWatchdog();             // a pending stall watchdog must not fire after a later resume
    audio.pause();
  }
}

function stopRadio() {
  store.wantPlay = false;
  store.current = null;
  songTitle = null;
  retries = 0;
  clearRetry();
  clearWatchdog();
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  save(LS.last, null);           // an explicit stop forgets the resume station
  setStatus('off', 'OFF');
  paint('meta', '');
  publish({ station: null, song: null, meta: '', localTime: '' });
  paint('songCleared');
  setTrayTooltip('RADIO-TRON 3000');
  paint('rowsChanged');
  syncTransport();
}

function syncTransport() {
  const playing = !!store.current && !audio.paused && store.wantPlay;
  store.playing = playing;
  paint('transport', {
    playing,
    label: playing ? 'PAUSE' : (statusMemo.kind === 'err' ? 'RETRY' : 'PLAY'),
    stopDisabled: !store.current,
  });
  setTrayEq(playing);
  paint('rowsChanged');
  publish({ playing });
  refreshPresets();
}

audio.addEventListener('playing', () => {
  clearWatchdog();
  clearRetry();
  retries = 0;
  if (store.wantPlay) {
    if (!store.playing) paint('fx', 'warmup', 750);   // CRT power-on flicker (cold start only)
    setStatus('on', 'ON AIR');
    syncTransport();
  }
});
/* a stall (buffer underrun / fetch starved) shows TUNING... and (re)arms the
   15 s watchdog, so a stream that never comes back enters the retry path
   instead of sitting on TUNING... forever (R2). tune()'s watchdog tests
   audio.paused, but a stalled element is NOT paused, so this one asks:
   "is the transport still on TUNING... (no 'playing', pause, stop or error
   since — each of those disarms or changes the status) AND has currentTime
   not moved since the last stall event?" A network 'stalled' while the
   buffer keeps playing fires no 'playing' on recovery; that progress check
   keeps such a healthy stream alive and puts ON AIR back. Repeated stall
   events refresh the baseline but never push the deadline out. */
function onStall() {
  if (!store.wantPlay) return;
  setStatus('buf', 'TUNING...');
  const armed = stallBase !== null;
  stallBase = audio.currentTime;
  if (armed) return;
  clearTimeout(bufTimer);
  bufTimer = setTimeout(() => {
    const progressed = audio.currentTime > stallBase;
    bufTimer = null;
    stallBase = null;
    if (!store.wantPlay || statusMemo.kind !== 'buf') return;
    if (progressed) { setStatus('on', 'ON AIR'); syncTransport(); }
    else handleStreamDeath();
  }, 15000);
}
audio.addEventListener('waiting', onStall);
audio.addEventListener('stalled', onStall);
audio.addEventListener('pause', () => {
  // store.current is already null when stopRadio() paused us — only a real
  // pause of a loaded station shows PAUSED (user pause OR buffer stall)
  if (store.current && !audio.ended) setStatus('pause', 'PAUSED');
  syncTransport();
});
audio.addEventListener('error', handleStreamDeath);
// a live stream never "ends" on purpose: the server closed it → same as a death
// (retry with backoff while the user still wants playback)
audio.addEventListener('ended', handleStreamDeath);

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
  paint('volume', { volume: store.volume, muted: audio.muted, transient: 'VOL ' + store.volume, slider: true });
  save(LS.vol, store.volume);
  publish({ volume: store.volume, muted: audio.muted });
}

function toggleMute() {
  audio.muted = !audio.muted;
  paint('volume', {
    volume: store.volume, muted: audio.muted,
    transient: audio.muted ? 'MUTED · VOL ' + store.volume : 'VOL ' + store.volume,
    slider: false,
  });
  publish({ volume: store.volume, muted: audio.muted });
}

function pausePlayback() {
  if (!store.current) return;
  store.wantPlay = false;
  clearWatchdog();               // same as a user pause (sleep timer reaching zero)
  audio.pause();
}

/* ---- wiring ---- */

let initDone = false;

export function initPlayer() {
  if (initDone) return;
  initDone = true;
  // attach (hidden) so tests/devtools can inspect the element's state
  paint('attachMedia', audio);
  // rows/presets request playback through this event (dispatched by render.js)
  document.addEventListener('rr:play', e => playStation(e.detail));
  // transient status from outside the transport (SCAN's busy state, B8);
  // {restore:true} puts the transport's own status back
  document.addEventListener('rr:status', e => {
    if (!e.detail) return;
    if (e.detail.restore) {
      paint('notice', statusMemo.kind, statusMemo.text);
      publish({ notice: null });
    } else {
      paint('notice', e.detail.kind || 'buf', e.detail.text || '...');
      publish({ notice: { text: e.detail.text || '...', kind: e.detail.kind || 'buf' } });
    }
  });
  // song titles: the proxy's event is the instant path, polling the Rust
  // state is the authority (Tauri event delivery proved lossy in the field)
  const applyTitle = title => {
    if (!store.current || !title || title === songTitle) return;
    songTitle = title;
    publish({ song: title });
    addSong(title, store.current);                // LOG tape (Phase 3)
    paint('songArrived', title);
    paint('logChanged');
    pushMediaSession();
    setTrayTooltip(store.current.name + ' ♪ ' + title);
  };
  listenMeta(applyTitle);
  setInterval(() => { getLastTitle().then(applyTitle); }, 3000);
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
    if (store.current && getState().transport === 'nosignal') playStation(store.current);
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
  initAnalyser(audio);
  // resume the last session: station loaded and shown, paused (STANDBY)
  // until PLAY — or straight on air when AUTO-PLAY is set (B5)
  const last = load(LS.last, null);
  if (last && last.url_resolved) {
    store.current = last;
    publish({ station: stationOf(last), song: null });
    if (store.autoplay) {
      // never tune before the proxy port is known — a direct URL here would
      // lose ICY titles and the visualizer for the whole session (N1)
      whenProxyReady().then(() => playStation(last));
    } else {
      updateMeta();
      paint('marquee');
      setStatus('pause', 'STANDBY');
    }
  }
  setVolume(store.volume);
  syncTransport();
}

export { playStation, togglePlay, stopRadio, pausePlayback, setVolume, setVolumeFade, toggleMute, syncTransport };
