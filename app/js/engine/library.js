/* engine/library.js — SERVICE logic without the panel (skin-evolution T1.4).
   CONTRACT: settings toggles (store + state.js LS keys only, lowBw published
   to the snapshot), the M3U text and the v2 backup object/text, backup
   import (validated before it touches favorites/history/presets), ADD
   STATION validation + creation, and the session data estimate. Commands
   return plain results; this module never touches the DOM. The presentation
   side (body class, volume slider, theme) is reached through a registered
   painter and through appliers the caller passes to importBackup().
   See docs/design/skin-evolution/ENGINE-CONVENTIONS.md. */

import { store, save, LS, PRESET_SLOTS, toggleFavorite } from '../state.js';
import { publish, refreshPresets } from './snapshot.js';

/* settings the SERVICE panel toggles; each store key is also its LS key name */
const SETTINGS = ['sfx', 'autoplay', 'datasaver'];

/* synchronous presentation hook: painter.lowBw(on) runs exactly where the
   old panel toggled the VFD LOW BW annunciator */
let painter = null;
export function setPainter(obj) { painter = obj || null; }

export function getSetting(key) {
  return SETTINGS.includes(key) ? store[key] : undefined;
}

/* flip one setting, persist it; returns the new value (undefined if unknown) */
export function toggleSetting(key) {
  if (!SETTINGS.includes(key)) return undefined;
  store[key] = !store[key];
  save(LS[key], store[key]);
  if (key === 'datasaver') {
    painter?.lowBw?.(store.datasaver);
    publish({ lowBw: store.datasaver });
  }
  return store[key];
}

/* boot: paint + publish the persisted LOW BW state */
export function initLibrary() {
  painter?.lowBw?.(store.datasaver);
  publish({ lowBw: store.datasaver });
}

/* ---- session data estimate (D7) ---- */
export function sessionMB() {
  return store.estBytes / 1048576;
}

/* ---- export (D10) ---- */
export function m3uText() {
  return '#EXTM3U\n' + store.favorites
    .map(f => '#EXTINF:-1,' + (f.name || 'UNKNOWN') + '\n' + f.url_resolved)
    .join('\n') + '\n';
}

/* `theme` is the applied theme id (presentation state, passed in by the skin) */
export function backupObject(theme) {
  return {
    app: 'radio-tron-3000', version: 2,
    favorites: store.favorites, history: store.history, presets: store.presets,
    volume: store.volume, theme,
  };
}

export function backupText(theme) {
  return JSON.stringify(backupObject(theme));
}

/* ---- import ---- */

/* v2 backups carry the 8 preset slots; v1 backups (Phase 0 era) don't */
export function importPresets(list) {
  if (!Array.isArray(list)) return;
  store.presets = Array.from({ length: PRESET_SLOTS }, (_, i) => {
    const p = list[i];
    return p && typeof p === 'object' && p.uuid && p.url_resolved ? p : null;
  });
  save(LS.presets, store.presets);
  refreshPresets();
}

/* restore a parsed backup. `apply.setVolume(v)` and `apply.applyTheme(id)`
   are the live appliers (the player owns the volume, the skin the theme);
   they run in the same order as before: volume, then theme. */
export function importBackup(json, apply = {}) {
  const ok = st => st && typeof st === 'object' && st.uuid && st.url_resolved;
  if (Array.isArray(json.favorites)) store.favorites = json.favorites.filter(ok);
  if (Array.isArray(json.history)) store.history = json.history.filter(ok);
  save(LS.fav, store.favorites);
  save(LS.hist, store.history);
  if (json.version >= 2) importPresets(json.presets);
  if (Number.isFinite(json.volume)) {
    const v = Math.min(100, Math.max(0, Math.round(json.volume)));
    apply.setVolume?.(v);
  }
  // theme from the backup is applied (and re-persisted) immediately (B7)
  if (typeof json.theme === 'string' && json.theme) apply.applyTheme?.(json.theme);
}

/* ---- ADD STATION (D9): manual favorites from a name + stream URL ----
   Custom stations are ordinary favorite records carrying a synthetic
   `custom-…` uuid (same trick as the EMERGENCY list, B5), so preset slots,
   backup/M3U export and the rr:play path all work on them unchanged. */

export function slugUnique(name) {
  const base = 'custom-' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 24) || 'station');
  let u = base;
  let n = 2;
  while (store.favorites.some(f => f.uuid === u)) u = base + '-' + n++;
  return u;
}

/* {ok:true, name, url} or {ok:false, error, field: 'name'|'url'|null} */
export function validateStation(rawName, rawUrl) {
  const name = String(rawName ?? '').trim();
  const url = String(rawUrl ?? '').trim();
  if (!name) return { ok: false, error: 'NAME REQUIRED', field: 'name' };
  if (!/^https?:\/\/\S+$/i.test(url)) return { ok: false, error: 'HTTP(S) URL REQUIRED', field: 'url' };
  if (store.favorites.some(f => f.url_resolved === url)) return { ok: false, error: 'ALREADY IN FAVORITES', field: null };
  return { ok: true, name, url };
}

/* validate, then append the custom favorite; returns the validation failure
   or {ok:true, station} */
export function addStation(rawName, rawUrl) {
  const v = validateStation(rawName, rawUrl);
  if (!v.ok) return v;
  const station = { uuid: slugUnique(v.name), name: v.name, country: 'CUSTOM', url_resolved: v.url, url: v.url };
  toggleFavorite(station);
  return { ok: true, station };
}
