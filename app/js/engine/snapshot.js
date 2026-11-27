/* engine/snapshot.js — the engine state snapshot (skin-evolution T1.1).
   CONTRACT: one plain object describing everything a skin needs to paint,
   kept current by the existing modules through publish(). Readers call
   getState() (frozen copy) or subscribe() to the coalesced 'rr:state'
   DOM event. This module imports NOTHING from dom.js, render.js or any UI
   module (keeps the graph acyclic: dom.js imports this, not the reverse),
   and it never reads or writes the DOM beyond dispatching 'rr:state'.
   See docs/design/skin-evolution/ARCHITECTURE.md §3. */

import { store, presetOf, uuidOf } from '../state.js';

const copyPresets = () =>
  Object.freeze((store.presets || []).map(p => (p ? Object.freeze({ ...p }) : null)));

let state = {
  transport: 'standby',        // audio.js FACEPLATE_STATE of statusKind
  statusKind: 'off',           // off | pause | buf | on | err
  statusText: 'OFF',           // exactly the LCD status text
  notice: null,                // {text, kind} while an rr:status override shows
  station: null,
  song: null,
  meta: '',                    // codec/bitrate/country, no local time
  localTime: '',
  onAirSince: null,
  playing: false,
  volume: store.volume,
  muted: false,
  presets: copyPresets(),
  activePreset: -1,
  sleep: Object.freeze({ active: false, remaining: 0, minutes: 0 }),
  search: Object.freeze({ status: 'loading', hasMore: false, count: 0, filtersFailed: false }),
  net: typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  mini: false,
  pinned: false,
  lowBw: store.datasaver === true,
};

let frozen = null;            // cached frozen copy, dropped on every change
let scheduled = false;

/* equal = identical, or plain objects/arrays whose own entries are === */
function same(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    const x = a[k];
    const y = b[k];
    if (x === y) continue;
    // one more level for preset records / station copies
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x)) {
      const kx = Object.keys(x);
      if (kx.length !== Object.keys(y).length || kx.some(j => x[j] !== y[j])) return false;
      continue;
    }
    return false;
  }
  return true;
}

function freezeValue(v) {
  return v && typeof v === 'object' && !Object.isFrozen(v)
    ? Object.freeze(Array.isArray(v) ? v.slice() : { ...v })
    : v;
}

export function getState() {
  if (!frozen) frozen = Object.freeze({ ...state });
  return frozen;
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    scheduled = false;
    try {
      document.dispatchEvent(new CustomEvent('rr:state', { detail: getState() }));
    } catch { /* no document (never in the app) — the snapshot stays readable */ }
  });
}

/* shallow-merge `partial`; one coalesced rr:state per microtask on change.
   Setting `transport` maintains onAirSince (stamped on entering 'onair',
   null whenever not on air). Never throws. */
export function publish(partial) {
  if (!partial || typeof partial !== 'object') return;
  let changed = false;
  const next = { ...state };
  for (const k of Object.keys(partial)) {
    const v = partial[k];
    if (same(next[k], v)) continue;
    next[k] = freezeValue(v);
    changed = true;
  }
  if ('transport' in partial) {
    const since = next.transport === 'onair'
      ? (state.transport === 'onair' && state.onAirSince !== null ? state.onAirSince : Date.now())
      : null;
    if (since !== next.onAirSince) { next.onAirSince = since; changed = true; }
  }
  if (!changed) return;
  state = next;
  frozen = null;
  schedule();
}

/* fn(snapshot) on every rr:state; returns an unsubscribe function. An
   optional AbortSignal also removes the listener when aborted. */
export function subscribe(fn, signal) {
  const h = e => fn(e.detail);
  document.addEventListener('rr:state', h, signal ? { signal } : undefined);
  return () => document.removeEventListener('rr:state', h);
}

/* engine-side copy of a station record (uuid normalized through uuidOf) */
export function stationOf(st) {
  if (!st) return null;
  return {
    uuid: uuidOf(st),
    name: st.name || '',
    country: st.country || '',
    countrycode: st.countrycode || '',
    codec: st.codec || '',
    bitrate: st.bitrate || 0,
    favicon: st.favicon || '',
    homepage: st.homepage || '',
    tags: st.tags || '',
  };
}

/* re-read store.presets and recompute activePreset (called from
   audio.js syncTransport; publishes only when something differs) */
export function refreshPresets() {
  publish({ presets: copyPresets(), activePreset: store.current ? presetOf(store.current) : -1 });
}
