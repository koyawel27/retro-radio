/* state.js — persistence + all mutable app state.
   CONTRACT: nothing else keeps its own let-variables for favorites/history/
   current/volume — mutate `store` or `search` here so every module sees the
   same values (ES module bindings are read-only for re-export). */

export const LS = {
  fav: 'rr.favorites',
  hist: 'rr.history',
  vol: 'rr.volume',
  theme: 'rr.theme',
  last: 'rr.last',
  sfx: 'rr.sfx',
  autoplay: 'rr.autoplay',
  datasaver: 'rr.datasaver',
  konami: 'rr.konami',
  presets: 'rr.presets',     // 8 fixed preset slots (Direction A, D3/D4)
  favbak: 'rr.favbak',       // one-time snapshot of favorites before slot migration
  songs: 'rr.songs',         // LOG tab: last 50 song titles (Phase 3)
  skin: 'rr.skin',           // active device skin id; absent/'classic' = CLASSIC (skin-evolution T2.2)
  skinBoot: 'rr.skinBoot',   // boot marker: device skin being loaded, cleared after its first paint
  finish: 'rr.finish',       // {skinId: finishId} chosen finish per device skin
  geom: 'rr.geom',           // {skinId: {x,y,w,h}} remembered window geometry per device skin
};

export const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

const savedVolume = Number(load(LS.vol, 80));

export const PRESET_SLOTS = 8;

/* first boot after the Phase 1 redesign: seed P1–P8 from the first eight
   favorites in their existing order and snapshot the old array (kept, never
   re-read automatically — it exists so the user can recover) */
function loadPresets() {
  let p = load(LS.presets, null);
  if (!Array.isArray(p)) {
    save(LS.favbak, store.favorites.slice());
    p = store.favorites.slice(0, PRESET_SLOTS);
  }
  // normalize to exactly PRESET_SLOTS entries (mini record or null)
  return Array.from({ length: PRESET_SLOTS }, (_, i) => {
    const s = p[i];
    return s && typeof s === 'object' && s.uuid && s.url_resolved ? s : null;
  });
}

/* player + persisted collections */
export const store = {
  favorites: load(LS.fav, []),   // [{uuid,name,country,countrycode,tags,codec,bitrate,url_resolved}]
  history: load(LS.hist, []),
  volume: Number.isFinite(savedVolume) ? Math.min(100, Math.max(0, savedVolume)) : 80,
  current: null,                 // station currently loaded
  wantPlay: false,               // user intent (survives buffering gaps)
  playing: false,                // mirror of the transport (rows read it for the EQ glyph)
  presets: null,                 // filled below (needs store.favorites first)
  songs: load(LS.songs, []),     // LOG tape: [{t: title, s: station, at: epoch ms}]
  /* settings (service panel, B5) */
  sfx: load(LS.sfx, true) !== false,
  autoplay: load(LS.autoplay, false) === true,
  datasaver: load(LS.datasaver, false) === true,
  konami: load(LS.konami, false) === true,
  estBytes: 0,                   // session data estimate (D7, not persisted)
};
store.presets = loadPresets();
save(LS.presets, store.presets);

/* browse tab query state */
export const search = {
  stations: [],
  offset: 0,
  loading: false,
  sort: 'clickcount',
  country: '',
  tag: '',
  bitrate: '',
  query: '',
};

/* radio-browser payloads carry `stationuuid`; local minis carry `uuid`.
   ALWAYS normalize through uuidOf — never read .uuid directly. */
export const uuidOf = st => (st && (st.uuid || st.stationuuid)) || '';

export const isFav = st => store.favorites.some(f => uuidOf(f) === uuidOf(st));

/* slim station record kept in favorites/history (uses `uuid`) */
export const mini = st => ({
  uuid: uuidOf(st),
  name: st.name,
  country: st.country,
  countrycode: st.countrycode,
  tags: st.tags,
  codec: st.codec,
  bitrate: st.bitrate,
  homepage: st.homepage || '',
  favicon: st.favicon || '',
  url_resolved: st.url_resolved || st.url,
});

const MAX_FAVORITES = 48;
const MAX_HISTORY = 12;

/* favorites are append-only (D4): the FAVES tab lists them all, and adding
   one never disturbs the P1–P8 slot strip */
export function toggleFavorite(st) {
  const u = uuidOf(st);
  const i = store.favorites.findIndex(f => uuidOf(f) === u);
  // at the cap a new favourite is refused outright (R1): pushing then
  // truncating dropped the station just added while still reporting `true`
  if (i < 0 && store.favorites.length >= MAX_FAVORITES) return false;
  const added = i < 0;
  if (added) store.favorites.push(mini(st));
  else store.favorites.splice(i, 1);
  save(LS.fav, store.favorites);
  return added;
}

/* preset slots (D3/D4): fixed positions, stored as mini records or null */
export function setPreset(idx, st) {
  if (idx < 0 || idx >= PRESET_SLOTS) return;
  store.presets[idx] = st && st.url_resolved ? mini(st) : null;
  save(LS.presets, store.presets);
}

export function presetOf(st) {
  const u = uuidOf(st);
  return u ? store.presets.findIndex(p => p && p.uuid === u) : -1;
}

export function addHistory(st) {
  const m = mini(st);
  store.history = store.history.filter(h => h.uuid !== m.uuid);
  store.history.unshift(m);
  if (store.history.length > MAX_HISTORY) store.history.length = MAX_HISTORY;
  save(LS.hist, store.history);
}

/* LOG tape (Phase 3): newest song titles first, capped */
const MAX_SONGS = 50;
export function addSong(title, st) {
  if (!title || !st) return;
  store.songs.unshift({ t: String(title), s: st.name || '', at: Date.now() });
  if (store.songs.length > MAX_SONGS) store.songs.length = MAX_SONGS;
  save(LS.songs, store.songs);
}
