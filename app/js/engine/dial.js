/* engine/dial.js — TIMBER's tuning dial (skin-evolution T5.1, CONCEPTS §4,
   PLAN §1.2). The dial is a browse control over one of three bands:
     presets  the 8 P-slots (null = empty slot; stepping skips empty ones)
     faves    store.favorites
     world    search.stations (the current browse results)
   Moving the needle NEVER opens a stream. Only after the needle has rested
   REST_MS with no further movement does the dial dispatch ONE 'rr:play' for
   the station under it — and only when that station differs from
   store.current (compared through uuidOf). Stepping through N stations
   therefore opens one stream, not N.

   EVENTS (on document; this module never touches sfx.js):
     'rr:dialtick'  {band, index, station}  fired each time the needle lands
                    on a different position — a cheap hook for the skin's
                    or sfx's static burst while turning. No stream opens.
     'rr:play'      the single deferred tune (invariant 3: player.js owns
                    the audio element).
   SNAPSHOT: publishes a NEW top-level field `dial` ({band, index, count,
   station, pending}, same shape as getDial()) through snapshot.publish();
   no existing field changes. onChange(fn) is the synchronous repaint hook.

   Sync: when playback changes elsewhere (preset key, list click) to a
   station in the current band, the needle moves there without tuning. Any
   external playback request drops a pending dial tune (the newer choice
   wins) — also one for the station already playing, which changes nothing
   in store.current (an 'rr:play' that is not the dial's own). Pausing
   (statusKind turns 'pause') or stopping drops it too. In the world band
   the index is clamped when search results shrink, and a refresh with
   nothing pending puts the needle back on the playing station if the new
   results hold it.
   The pending tune is ARMED on one station (its uuid): if the band's list
   changes under the needle (new results, an un-hearted favourite, an
   overwritten preset) so that another station sits there, the tune is
   dropped instead of opening the new occupant.

   NO page access here (ENGINE-CONVENTIONS.md purity check). */

import { store, search, uuidOf, mini } from '../state.js';
import { publish, subscribe, getState } from './snapshot.js';

export const BANDS = ['presets', 'faves', 'world'];
export const REST_MS = 400;

let band = 'presets';
let index = 0;
let timer = null;
let armedUuid = '';       // uuidOf the station the pending tune will open
let firing = false;       // true while fire() dispatches the dial's own rr:play
let lastPlaying = uuidOf(store.current);
const listeners = new Set();

/* the band's list (presets keeps its 8 positions, nulls included) */
export function stations(b = band) {
  if (b === 'presets') return (store.presets || []).slice();
  if (b === 'faves') return (store.favorites || []).slice();
  if (b === 'world') return (search.stations || []).slice();
  return [];
}

const filled = list => list.map((s, i) => (s ? i : -1)).filter(i => i >= 0);

/* index of the playing station in the band, or -1 */
function playingIndex(list) {
  const u = uuidOf(store.current);
  return u ? list.findIndex(s => s && uuidOf(s) === u) : -1;
}

/* default needle position for a band with nothing playing in it */
function homeIndex(list) {
  if (band === 'presets') { const f = filled(list); return f.length ? f[0] : 0; }
  return 0;
}

function clamp(i, list) {
  const max = Math.max(0, list.length - 1);
  return Math.min(max, Math.max(0, i | 0));
}

/* an empty list (e.g. a search refresh in flight) keeps the stored index,
   so the needle lands back near its place when the results return */
function view() {
  const list = stations();
  if (list.length) index = clamp(index, list);
  const st = (list.length && list[index]) || null;
  return {
    band,
    index,
    count: list.length,
    station: st ? Object.freeze(mini(st)) : null,   // null: empty slot / empty band
    pending: timer !== null,
  };
}

export function getDial() { return Object.freeze(view()); }

let lastKey = '';
function changed() {
  const d = getDial();
  const key = `${d.band}|${d.index}|${d.count}|${d.station ? d.station.uuid : ''}|${d.pending}`;
  if (key === lastKey) return d;
  lastKey = key;
  publish({ dial: d });
  for (const fn of listeners) { try { fn(d); } catch { /* a listener never breaks the dial */ } }
  return d;
}

function tick(d) {
  try {
    document.dispatchEvent(new CustomEvent('rr:dialtick', {
      detail: { band: d.band, index: d.index, station: d.station },
    }));
  } catch { /* no document */ }
}

const uuidAt = i => { const st = stations()[i]; return st ? uuidOf(st) : ''; };

function fire() {
  timer = null;
  const list = stations();
  if (list.length) index = clamp(index, list);
  const st = list[index];
  // another station under the needle than the one armed: the list changed
  // while the needle rested — never open the new occupant
  if (st && uuidOf(st) === armedUuid && uuidOf(st) !== uuidOf(store.current)) {
    firing = true;
    try { document.dispatchEvent(new CustomEvent('rr:play', { detail: st })); } finally { firing = false; }
  }
  changed();
}

function arm() {
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(fire, REST_MS);
}

/* needle → i (already validated); tick on a real move; (re)arm the rest timer */
function moveTo(i) {
  const prev = index;
  index = i;
  armedUuid = uuidAt(i);
  arm();
  const d = changed();
  if (d.index !== prev) tick(d);
  return d.index;
}

export function setBand(b) {
  if (!BANDS.includes(b)) return getDial();
  cancel();
  band = b;
  const list = stations();
  if (b === 'world') lastWorld = listSig(list);
  const p = playingIndex(list);
  index = p >= 0 ? p : homeIndex(list);
  return changed();
}

/* ±n stations within the band, clamped (no wrap); presets skip empty slots */
export function step(delta) {
  const n = Math.trunc(Number(delta) || 0);
  const list = stations();
  if (!n || !list.length) return view().index;
  let i = clamp(index, list);
  if (band === 'presets') {
    const f = filled(list);
    if (!f.length) return i;
    const dir = Math.sign(n);
    for (let k = 0; k < Math.abs(n); k++) {
      const next = dir > 0 ? f.find(x => x > i) : [...f].reverse().find(x => x < i);
      if (next === undefined) break;
      i = next;
    }
  } else {
    i = clamp(i + n, list);
  }
  return moveTo(i);
}

/* jump to a position (e.g. a tick click); same rest-timer rule */
export function setIndex(i) {
  const list = stations();
  return moveTo(clamp(Number(i) || 0, list));
}

/* listener for needle/band changes; returns an unsubscribe function */
export function onChange(fn, signal) {
  if (typeof fn !== 'function') return () => {};
  listeners.add(fn);
  const off = () => listeners.delete(fn);
  if (signal) signal.addEventListener('abort', off, { once: true });
  return off;
}

/* drop a pending tune (skin unmount, external playback change) */
export function cancel() {
  if (timer === null) return;
  clearTimeout(timer);
  timer = null;
  changed();
}

const drop = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
const listSig = list => list.length + '|' + list.map(s => (s ? uuidOf(s) : '')).join(',');

let lastKind = '';
let lastTransport = '';
let lastWorld = '';
try { ({ statusKind: lastKind = '', transport: lastTransport = '' } = getState() || {}); } catch { /* no snapshot */ }

/* follow playback / result changes made elsewhere */
function sync(snap) {
  const s = snap || getState() || {};
  const now = uuidOf(store.current);
  if (now !== lastPlaying) {
    lastPlaying = now;
    // the dial's own tune clears `timer` before dispatching, so a playback
    // change seen while a tune is pending came from elsewhere: it wins
    drop();
    const p = playingIndex(stations());
    if (p >= 0) index = p;
  }
  // OFF (pause) or a stop while the needle rests: nothing should start
  // playing behind the user's back. Edge-triggered, so stepping the dial
  // while already paused / stopped still tunes after the rest.
  if (s.statusKind !== lastKind && s.statusKind === 'pause') drop();
  if (s.transport !== lastTransport && s.transport === 'standby' && !store.wantPlay) drop();
  lastKind = s.statusKind;
  lastTransport = s.transport;
  // the band's list changed under a pending needle: another station there
  if (timer !== null && uuidAt(clamp(index, stations())) !== armedUuid) drop();
  // a WORLD refresh with nothing pending: the needle follows the playing
  // station to its new place (no tune)
  if (band === 'world') {
    const list = stations();
    const sig = listSig(list);
    if (sig !== lastWorld) {
      lastWorld = sig;
      if (timer === null) {
        const p = playingIndex(list);
        if (p >= 0) index = p;
      }
    }
  }
  changed();              // clamps (world band results) and republishes on change
}

/* any playback request that is not the dial's own wins over a pending
   tune — including one for the station already playing (store.current
   does not change, so sync() alone would miss it) */
function onPlay() {
  if (firing || timer === null) return;
  drop();
  changed();
}

try { subscribe(sync); } catch { /* no document */ }
try { document.addEventListener('rr:play', onPlay); } catch { /* no document */ }
index = homeIndex(stations());
{
  const p = playingIndex(stations());
  if (p >= 0) index = p;
}
changed();
