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
};

export const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

const savedVolume = Number(load(LS.vol, 80));

/* player + persisted collections */
export const store = {
  favorites: load(LS.fav, []),   // [{uuid,name,country,countrycode,tags,codec,bitrate,url_resolved}]
  history: load(LS.hist, []),
  volume: Number.isFinite(savedVolume) ? Math.min(100, Math.max(0, savedVolume)) : 80,
  current: null,                 // station currently loaded
  wantPlay: false,               // user intent (survives buffering gaps)
  playing: false,                // mirror of the transport (rows read it for the EQ glyph)
  /* settings (service panel, B5) */
  sfx: load(LS.sfx, true) !== false,
  autoplay: load(LS.autoplay, false) === true,
  datasaver: load(LS.datasaver, false) === true,
  konami: load(LS.konami, false) === true,
  estBytes: 0,                   // session data estimate (D7, not persisted)
};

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

export function toggleFavorite(st) {
  const u = uuidOf(st);
  const i = store.favorites.findIndex(f => uuidOf(f) === u);
  const added = i < 0;
  if (added) store.favorites.unshift(mini(st));
  else store.favorites.splice(i, 1);
  if (store.favorites.length > MAX_FAVORITES) store.favorites.length = MAX_FAVORITES;
  save(LS.fav, store.favorites);
  return added;
}

export function addHistory(st) {
  const m = mini(st);
  store.history = store.history.filter(h => h.uuid !== m.uuid);
  store.history.unshift(m);
  if (store.history.length > MAX_HISTORY) store.history.length = MAX_HISTORY;
  save(LS.hist, store.history);
}
