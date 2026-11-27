/* engine/presets.js — the P1–P8 slots and the favourite toggle
   (skin-evolution T1.6; logic moved here unchanged from render.js).
   CONTRACT: slots live in state.js (store.presets, setPreset/presetOf);
   every slot change re-publishes the snapshot's presets/activePreset at
   once through refreshPresets(). Playback is requested with the 'rr:play'
   DOM event (invariant 3) — this module never imports player.js, so
   player.js can import stepPreset from here without a cycle.

   NO page access here (ENGINE-CONVENTIONS.md purity check). Presentation
   follows through the registered painter, synchronously, at the place the
   old render.js repainted:
     painter.presetsChanged()      a slot was stored or cleared
     painter.stored(idx)           a store succeeded ('Pn SET' flash)
     painter.favoritesChanged(st)  a favourite was added or removed */

import { store, setPreset, presetOf, toggleFavorite as toggleFavoriteRecord } from '../state.js';
import { refreshPresets } from './snapshot.js';

let painter = null;

/* the active presentation's synchronous hooks (see header); null clears */
export function setPainter(p) { painter = p || null; }

function paint(hook, ...args) {
  const fn = painter && painter[hook];
  if (typeof fn === 'function') fn.apply(painter, args);
}

const play = st => document.dispatchEvent(new CustomEvent('rr:play', { detail: st }));

/* tune slot i (empty slot: nothing) */
export function tunePreset(idx) {
  const st = store.presets[idx];
  if (st) play(st);
  return !!st;
}

/* current station → slot i; refused (false) without a playable station */
export function storePreset(idx) {
  if (!store.current || !store.current.url_resolved) return false;
  setPreset(idx, store.current);
  refreshPresets();
  paint('presetsChanged');
  paint('stored', idx);
  return true;
}

export function clearPreset(idx) {
  setPreset(idx, null);
  refreshPresets();
  paint('presetsChanged');
}

/* ◀/▶ (and ←/→ in mini, media prev/next): step to the next stored slot,
   wrapping and skipping empty ones; from a non-preset station, the first */
export function stepPreset(dir) {
  const stored = store.presets.map((p, i) => p ? i : -1).filter(i => i >= 0);
  if (!stored.length) return;
  const cur = presetOf(store.current);
  let at = stored.indexOf(cur);
  at = at < 0 ? 0 : (at + dir + stored.length) % stored.length;
  play(store.presets[stored[at]]);
}

/* add / remove a favourite (append-only list, state.js rules); true = added */
export function toggleFavorite(st) {
  const added = toggleFavoriteRecord(st);
  paint('favoritesChanged', st);
  return added;
}
