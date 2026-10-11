/* RADIO-TRON 3000 — app logic
   Station data: radio-browser.info (community API, no key required)
   Streams: plain HTML5 audio, handled by the system webview */

'use strict';

/* ============================ API ============================ */

const MIRRORS = [
  'https://de1.api.radio-browser.info',
  'https://fi1.api.radio-browser.info',
  'https://nl1.api.radio-browser.info',
];
let goodMirror = null;

async function api(path) {
  const order = goodMirror ? [goodMirror, ...MIRRORS.filter(m => m !== goodMirror)] : MIRRORS;
  let lastErr;
  for (const base of order) {
    try {
      const res = await fetch(base + path);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      goodMirror = base;
      return await res.json();
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('offline');
}

/* Emergency stations when the database is unreachable */
const EMERGENCY = [
  { name: 'SOMA FM GROOVE SALAD', country: 'USA', countrycode: 'US', tags: 'ambient chill', codec: 'MP3', bitrate: 128, url_resolved: 'https://ice1.somafm.com/groovesalad-128-mp3' },
  { name: 'SOMA FM DRONE ZONE',   country: 'USA', countrycode: 'US', tags: 'ambient space',  codec: 'MP3', bitrate: 128, url_resolved: 'https://ice1.somafm.com/dronezone-128-mp3' },
  { name: 'SOMA FM SECRET AGENT', country: 'USA', countrycode: 'US', tags: 'lounge spy',     codec: 'MP3', bitrate: 128, url_resolved: 'https://ice1.somafm.com/secretagent-128-mp3' },
  { name: 'RADIO PARADISE',       country: 'USA', countrycode: 'US', tags: 'eclectic rock',  codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.radioparadise.com/mp3-128' },
  { name: 'RADIO PARADISE MELLOW',country: 'USA', countrycode: 'US', tags: 'mellow eclectic',codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.radioparadise.com/mellow-128' },
  { name: 'KEXP SEATTLE',         country: 'USA', countrycode: 'US', tags: 'alternative',    codec: 'MP3', bitrate: 128, url_resolved: 'https://kexp-mp3-128.streamguys1.com/kexp128.mp3' },
  { name: 'FIP',                  country: 'France', countrycode: 'FR', tags: 'eclectic jazz', codec: 'MP3', bitrate: 128, url_resolved: 'https://icecast.radiofrance.fr/fip-midfi.mp3' },
  { name: 'FIP JAZZ',             country: 'France', countrycode: 'FR', tags: 'jazz',          codec: 'MP3', bitrate: 128, url_resolved: 'https://icecast.radiofrance.fr/fipjazz-midfi.mp3' },
  { name: 'RADIO SWISS JAZZ',     country: 'Switzerland', countrycode: 'CH', tags: 'jazz',    codec: 'MP3', bitrate: 128, url_resolved: 'https://stream.srg-ssr.ch/m/rsj/mp3_128' },
  { name: 'CLASSIC FM UK',        country: 'UK', countrycode: 'GB', tags: 'classical',        codec: 'MP3', bitrate: 128, url_resolved: 'https://media-ssl.musicradio.com/ClassicFMMP3' },
];

/* ========================== STATE ============================ */

const LS = {
  fav: 'rr.favorites',
  hist: 'rr.history',
  vol: 'rr.volume',
  theme: 'rr.theme',
};
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let favorites = load(LS.fav, []);  // [{uuid,name,country,countrycode,tags,codec,bitrate,url_resolved}]
let history   = load(LS.hist, []);

let current = null;      // station currently loaded
let wantPlay = false;    // user intent (survives buffering gaps)
let bufTimer = null;

const state = {
  stations: [],
  hits: 0,
  offset: 0,
  loading: false,
  sort: 'clickcount',
  country: '',
  tag: '',
  query: '',
};

/* ====================== DOM SHORTCUTS ======================== */

const $ = id => document.getElementById(id);
const el = {
  lcdTitle: $('lcdTitle'), lcdText: $('lcdText'), lcdStatus: $('lcdStatus'),
  lcdMeta: $('lcdMeta'), clock: $('clock'),
  btnPlay: $('btnPlay'), btnStop: $('btnStop'), btnMute: $('btnMute'),
  vol: $('vol'), volPct: $('volPct'),
  tabs: $('tabs'),
  searchInput: $('searchInput'), btnGo: $('btnGo'),
  selCountry: $('selCountry'), selTag: $('selTag'), selSort: $('selSort'),
  list: $('list'), listHint: $('listHint'), hits: $('hits'), btnMore: $('btnMore'),
  presetGrid: $('presetGrid'), presetCount: $('presetCount'),
  historyList: $('historyList'), btnClearHist: $('btnClearHist'),
  netLed: $('netLed'), netStatus: $('netStatus'), ledPower: $('ledPower'),
};

/* Tauri IPC bridge (tray actions + mini-size mode) */
const TAURI = window.__TAURI__ || null;

/* ========================== AUDIO ============================ */

const audio = new Audio();
audio.preload = 'none';
let volume = Math.min(100, Math.max(0, Number(load(LS.vol, 80))));
audio.volume = volume / 100;

function setNet(online) {
  el.netLed.classList.toggle('on', online);
  el.netStatus.textContent = online ? 'NET: ONLINE' : 'NET: OFFLINE';
}
setNet(navigator.onLine);
addEventListener('online', () => setNet(true));
addEventListener('offline', () => setNet(false));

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

function playStation(st) {
  if (!st || !st.url_resolved) return;
  current = st;
  wantPlay = true;
  setMarquee(st.name.toUpperCase());
  el.lcdMeta.textContent =
    (st.codec ? st.codec.toUpperCase() : 'RADIO') +
    (st.bitrate ? ' ' + st.bitrate + 'K' : '') +
    (st.countrycode ? ' \u00B7 ' + st.countrycode : '');
  setStatus('buf', 'TUNING...');
  audio.src = st.url_resolved;
  audio.play().catch(() => {
    if (wantPlay) setStatus('err', 'NO SIGNAL');
  });
  clearTimeout(bufTimer);
  bufTimer = setTimeout(() => {
    if (wantPlay && audio.paused) setStatus('err', 'NO SIGNAL');
  }, 15000);
  pushMediaSession();
  addHistory(st);
  refreshActiveRows();
  syncTransport();
}

/* media keys / OS integration (harmless if unsupported) */
function pushMediaSession() {
  if (!('mediaSession' in navigator) || !current) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.name,
      artist: current.country || 'INTERNET RADIO',
      album: 'RADIO-TRON 3000',
    });
  } catch { /* ignore */ }
}

function togglePlay() {
  if (!current) {                       // nothing loaded: play first station on the dial
    const first = state.stations[0] || favorites[0] || history[0];
    if (first) playStation(first);
    return;
  }
  if (audio.paused) {
    if (!audio.src) { playStation(current); return; }
    wantPlay = true;
    setStatus('buf', 'TUNING...');
    audio.play().catch(() => setStatus('err', 'NO SIGNAL'));
  } else {
    wantPlay = false;
    audio.pause();
  }
}

function stopRadio() {
  wantPlay = false;
  current = null;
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
  el.btnPlay.textContent = current && !audio.paused && wantPlay ? 'PAUSE' : 'PLAY';
  el.btnPlay.classList.toggle('playing', !!current && !audio.paused && wantPlay);
}

audio.addEventListener('playing', () => {
  clearTimeout(bufTimer);
  if (wantPlay) { setStatus('on', 'ON AIR'); syncTransport(); }
});
audio.addEventListener('waiting', () => { if (wantPlay) setStatus('buf', 'TUNING...'); });
audio.addEventListener('stalled', () => { if (wantPlay) setStatus('buf', 'TUNING...'); });
audio.addEventListener('pause', () => {
  if (wantPlay && !audio.ended) setStatus('pause', 'PAUSED');
  syncTransport();
});
audio.addEventListener('error', () => {
  if (!current) return;
  clearTimeout(bufTimer);
  if (wantPlay) setStatus('err', 'NO SIGNAL');
  syncTransport();
});

/* ====================== VOLUME / CLOCK ======================= */

function setVolume(v, keepMute) {
  volume = Math.min(100, Math.max(0, Math.round(v)));
  audio.volume = volume / 100;
  if (!keepMute) audio.muted = false;            // nudging volume cancels mute
  el.btnMute.classList.toggle('pressed', audio.muted);
  el.vol.value = volume;
  el.volPct.textContent = audio.muted ? '---' : String(volume);
  save(LS.vol, volume);
}

function toggleMute() {
  audio.muted = !audio.muted;
  el.btnMute.classList.toggle('pressed', audio.muted);
  el.volPct.textContent = audio.muted ? '---' : String(volume);
}

el.vol.addEventListener('input', () => setVolume(Number(el.vol.value)));
el.btnMute.addEventListener('click', toggleMute);

el.btnPlay.addEventListener('click', togglePlay);
el.btnStop.addEventListener('click', stopRadio);

setInterval(() => {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  el.clock.textContent = p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}, 1000);

/* ======================== BROWSE ============================= */

function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

async function loadFilters() {
  try {
    const [countries, tags] = await Promise.all([
      api('/json/countries'),
      api('/json/tags?limit=80&order=stationcount&reverse=true'),
    ]);
    const cs = countries
      .filter(c => c.stationcount > 4)
      .sort((a, b) => b.stationcount - a.stationcount)
      .slice(0, 90);
    for (const c of cs) {
      const o = document.createElement('option');
      o.value = c.iso_3166_1;
      o.textContent = c.name.toUpperCase();
      el.selCountry.appendChild(o);
    }
    for (const t of tags) {
      const o = document.createElement('option');
      o.value = t.name;
      o.textContent = t.name.toUpperCase();
      el.selTag.appendChild(o);
    }
    setNet(true);
  } catch {
    setNet(false);
  }
}

function buildQuery(offset) {
  const p = new URLSearchParams({
    hidebroken: 'true',
    limit: '30',
    offset: String(offset),
  });
  if (state.query) p.set('name', state.query);
  if (state.country) p.set('countrycode', state.country);
  if (state.tag) p.set('tag', state.tag);
  if (state.sort === 'clickcount') { p.set('order', 'clickcount'); p.set('reverse', 'true'); }
  else if (state.sort === 'votes') { p.set('order', 'votes'); p.set('reverse', 'true'); }
  else if (state.sort === 'name_asc') { p.set('order', 'name'); p.set('reverse', 'false'); }
  else if (state.sort === 'name_desc') { p.set('order', 'name'); p.set('reverse', 'true'); }
  return '/json/stations/search?' + p.toString();
}

async function doSearch(reset) {
  if (state.loading) return;
  if (reset) { state.offset = 0; state.stations = []; }
  state.loading = true;
  el.btnMore.classList.add('hidden');
  if (!state.stations.length) {
    el.list.innerHTML = '<div class="hint" id="listHint">SCANNING THE AIRWAVES...</div>';
  }
  try {
    const batch = await api(buildQuery(state.offset));
    state.stations = state.stations.concat(batch);
    state.offset += batch.length;
    renderList();
    setNet(true);
  } catch {
    if (reset) {
      state.stations = EMERGENCY.slice();
      state.hits = EMERGENCY.length;
      renderList();
      el.list.insertAdjacentHTML('afterbegin',
        '<div class="hint">DATABASE OFFLINE \u2014 EMERGENCY STATIONS LOADED</div>');
    }
  }
  state.loading = false;
  el.hits.textContent = 'HITS: ' + state.stations.length + (state.offset >= 30 ? '+' : '');
  if (state.offset >= 30 && state.offset % 30 === 0) el.btnMore.classList.remove('hidden');
}

function stationRow(st, i, listName) {
  const row = document.createElement('div');
  row.className = 'row';
  row.dataset.uuid = st.uuid || st.stationuuid || '';

  const num = document.createElement('div');
  num.className = 'row-num';
  num.textContent = String(i + 1).padStart(2, '0');

  const main = document.createElement('div');
  main.className = 'row-main';
  const name = document.createElement('div');
  name.className = 'row-name';
  name.textContent = st.name || 'UNKNOWN STATION';
  const sub = document.createElement('div');
  sub.className = 'row-sub';
  const tagList = (st.tags || '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 3).join(' / ');
  sub.textContent = ((st.country || '').toUpperCase()) + (tagList ? ' \u00B7 ' + tagList : '');
  main.append(name, sub);

  const meta = document.createElement('div');
  meta.className = 'row-meta';
  const heart = document.createElement('button');
  heart.className = 'heart' + (isFav(st) ? ' on' : '');
  heart.title = 'preset';
  heart.textContent = '\u2665';
  heart.addEventListener('click', e => { e.stopPropagation(); toggleFav(st, row); });
  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = (st.bitrate || '') + (st.codec ? '' : '');
  badge.textContent = st.bitrate ? st.bitrate + 'K' : (st.codec || 'RADIO');
  meta.append(badge, heart);

  row.append(num, main, meta);
  row.addEventListener('click', () => playStation(st));
  return row;
}

function renderList() {
  el.list.innerHTML = '';
  if (!state.stations.length) {
    el.list.innerHTML = '<div class="hint">NO SIGNAL \u2014 TRY ANOTHER FREQUENCY</div>';
  } else {
    state.stations.forEach((st, i) => el.list.appendChild(stationRow(st, i)));
  }
  el.hits.textContent = 'HITS: ' + (state.offset || state.stations.length);
  refreshActiveRows();
}

function refreshActiveRows() {
  const cu = current && (current.uuid || current.stationuuid);
  document.querySelectorAll('.row').forEach(r => {
    r.classList.toggle('active', !!cu && r.dataset.uuid === cu);
  });
  document.querySelectorAll('.preset').forEach(p => {
    p.classList.toggle('active', !!cu && p.dataset.uuid === cu);
  });
}

el.searchInput.addEventListener('input', debounce(() => {
  state.query = el.searchInput.value.trim();
  doSearch(true);
}, 500));
el.btnGo.addEventListener('click', () => {
  state.query = el.searchInput.value.trim();
  doSearch(true);
});
el.searchInput.addEventListener('keydown', e => { if (e.key === 'Enter') el.btnGo.click(); });

el.selCountry.addEventListener('change', () => { state.country = el.selCountry.value; doSearch(true); });
el.selTag.addEventListener('change', () => { state.tag = el.selTag.value; doSearch(true); });
el.selSort.addEventListener('change', () => { state.sort = el.selSort.value; doSearch(true); });
el.btnMore.addEventListener('click', () => doSearch(false));

/* ==================== FAVORITES / PRESETS ==================== */

function isFav(st) {
  const u = st.uuid || st.stationuuid;
  return favorites.some(f => (f.uuid || f.stationuuid) === u);
}

function toggleFav(st, rowEl) {
  const u = st.uuid || st.stationuuid;
  const i = favorites.findIndex(f => (f.uuid || f.stationuuid) === u);
  if (i >= 0) favorites.splice(i, 1);
  else favorites.unshift(mini(st));
  if (favorites.length > 48) favorites.length = 48;
  save(LS.fav, favorites);
  renderPresets();
  document.querySelectorAll('.row').forEach(r => {
    if (r.dataset.uuid === u) {
      const h = r.querySelector('.heart');
      if (h) h.classList.toggle('on', i < 0);
    }
  });
}

function mini(st) {
  return {
    uuid: st.uuid || st.stationuuid,
    name: st.name,
    country: st.country,
    countrycode: st.countrycode,
    tags: st.tags,
    codec: st.codec,
    bitrate: st.bitrate,
    url_resolved: st.url_resolved || st.url,
  };
}

function renderPresets() {
  el.presetGrid.innerHTML = '';
  el.presetCount.textContent = String(favorites.length);
  favorites.slice(0, 8).forEach((st, i) => {
    const b = document.createElement('button');
    b.className = 'preset';
    b.dataset.uuid = st.uuid;
    b.innerHTML =
      '<span class="p-num">P' + (i + 1) + '</span>' +
      '<span class="p-x" title="remove">\u2715</span>' +
      '<div class="p-name"></div><div class="p-sub"></div>';
    b.querySelector('.p-name').textContent = st.name || 'UNKNOWN';
    b.querySelector('.p-sub').textContent = (st.countrycode || '') + ' ' + (st.tags || '').split(',')[0] || '';
    b.addEventListener('click', e => {
      if (e.target.classList.contains('p-x')) {
        favorites = favorites.filter(f => f.uuid !== st.uuid);
        save(LS.fav, favorites);
        renderPresets();
        return;
      }
      playStation(st);
    });
    el.presetGrid.appendChild(b);
  });
  for (let i = favorites.length; i < 8; i++) {
    const e = document.createElement('div');
    e.className = 'preset empty';
    e.textContent = 'P' + (i + 1) + ' \u2014 EMPTY';
    el.presetGrid.appendChild(e);
  }
}

/* ======================== HISTORY ============================ */

function addHistory(st) {
  const m = mini(st);
  history = history.filter(h => h.uuid !== m.uuid);
  history.unshift(m);
  if (history.length > 12) history.length = 12;
  save(LS.hist, history);
  renderHistory();
}

function renderHistory() {
  el.historyList.innerHTML = '';
  if (!history.length) {
    el.historyList.innerHTML = '<div class="hint">NOTHING ON THE TAPE YET</div>';
    return;
  }
  history.forEach((st, i) => el.historyList.appendChild(stationRow(st, i)));
}

el.btnClearHist.addEventListener('click', () => {
  history = [];
  save(LS.hist, history);
  renderHistory();
});

/* ========================== TABS ============================= */

el.tabs.addEventListener('click', e => {
  const btn = e.target.closest('.tab');
  if (!btn) return;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === btn));
  ['browse', 'presets', 'history'].forEach(v => {
    $('view-' + v).classList.toggle('hidden', v !== btn.dataset.tab);
  });
  // the search bar only affects the Browse list
  $('searchGrp').classList.toggle('hidden', btn.dataset.tab !== 'browse');
  if (btn.dataset.tab === 'presets') renderPresets();
  if (btn.dataset.tab === 'history') renderHistory();
});

/* ======================= KEYBOARD ============================ */

addEventListener('keydown', e => {
  const typing = e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT';
  if (typing) return;
  if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
  if (e.code === 'ArrowUp')   { e.preventDefault(); setVolume(volume + 5); }
  if (e.code === 'ArrowDown') { e.preventDefault(); setVolume(volume - 5); }
  if (e.code === 'F2') {
    e.preventDefault();
    const cur = THEMES.findIndex(t => t.id === document.body.dataset.theme);
    applyTheme(THEMES[(cur + 1) % THEMES.length].id);
  }
});

/* ==================== TRAY / MINI BRIDGE ===================== */

function applyMiniUI(on) {
  document.body.classList.toggle('mini', !!on);
  $('btnMini').textContent = on ? 'RESTORE' : 'MINI';
  $('btnMini').title = on ? 'restore window size' : 'mini player';
}

if (TAURI) {
  TAURI.event.listen('tray-playpause', () => togglePlay());
  TAURI.event.listen('tray-toggle-mini', () => TAURI.core.invoke('toggle_mini_mode'));
  TAURI.event.listen('mini-mode', e => applyMiniUI(e.payload));
  TAURI.core.invoke('get_mini_mode').then(applyMiniUI).catch(() => {});
  $('btnMini').addEventListener('click', () => TAURI.core.invoke('toggle_mini_mode'));
}

/* ========================= SKINS ============================= */

const THEMES = [
  { id: 'crt',     label: 'CRT GREEN',  sw: ['#161a10', '#3dff6e'] },
  { id: 'walnut',  label: 'WALNUT',     sw: ['#4a2f1d', '#d8a04c'] },
  { id: 'field',   label: 'FIELD',      sw: ['#4c5c26', '#ffaa00'] },
  { id: 'sunset',  label: 'SUNSET',     sw: ['#8a4c22', '#7fffd0'] },
  { id: 'boombox', label: 'BOOMBOX',    sw: ['#f0b428', '#d8402a'] },
];

function applyTheme(id) {
  if (!THEMES.some(t => t.id === id)) id = 'crt';
  document.body.dataset.theme = id;
  save(LS.theme, id);
  document.querySelectorAll('.skin').forEach(s => s.classList.toggle('active', s.dataset.id === id));
}

THEMES.forEach(t => {
  const b = document.createElement('button');
  b.className = 'skin';
  b.dataset.id = t.id;
  b.title = t.label + ' (F2 to cycle)';
  b.style.background = 'linear-gradient(135deg, ' + t.sw[0] + ' 50%, ' + t.sw[1] + ' 50%)';
  b.addEventListener('click', () => applyTheme(t.id));
  $('skins').appendChild(b);
});
applyTheme(load(LS.theme, 'crt'));

/* ========================= BOOT ============================== */

setVolume(volume);
renderPresets();
renderHistory();
loadFilters();
doSearch(true);
