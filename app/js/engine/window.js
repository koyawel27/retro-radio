/* engine/window.js — Tauri window IPC: tray play/pause, mini mode, PIN and
   the frameless window commands (skin-evolution T1.8; logic moved here
   unchanged from bridge.js).
   CONTRACT: window.__TAURI__ only exists inside the Tauri webview
   (withGlobalTauri: true in tauri.conf.json). Every access goes through the
   TAURI guard so the same code runs in a plain browser (tests, dev), where
   every command is a no-op — except PIN, which still flips its state (and
   the skin's lamp): there is just no window manager to talk to.
   Tauri event delivery proved lossy in the field (AGENTS.md invariant 12),
   so the tray actions and mini state are POLL driven (500 ms): Rust counts
   play/pause requests and owns the mini flag; the mini-mode event remains a
   best-effort fast path. toggleMini() applies toggle_mini_mode's RETURN
   VALUE (invariant 7) so mini stays right even if the event is lost.
   win_close goes through the normal close-requested path, so close-to-tray
   keeps working.

   NO page access here (ENGINE-CONVENTIONS.md purity check). Publishes
   `mini` and `pinned`; presentation follows through the registered painter,
   synchronously, at the place bridge.js used to write the page:
     painter.tauri()      once at init, inside Tauri only
     painter.mini(on)     every applied mini state (event, poll, toggle)
     painter.pinned(on)   every PIN change */

import { togglePlay } from './player.js';
import { publish } from './snapshot.js';

const TAURI = (typeof window !== 'undefined' && window.__TAURI__) || null;

let painter = null;
let mini = false;
let pinned = false;
let started = false;
let miniSeq = 0;   // bumped by every non-poll mini apply (toggle return / event)

/* the active presentation's synchronous hooks (see header); null clears */
export function setPainter(p) { painter = p || null; }

function paint(hook, ...args) {
  const fn = painter && painter[hook];
  if (typeof fn === 'function') fn.apply(painter, args);
}

function invoke(cmd, args) {
  if (!TAURI) return null;
  return TAURI.core.invoke(cmd, args).catch(() => {});
}

export function isTauri() { return !!TAURI; }
export function isMini() { return mini; }
export function isPinned() { return pinned; }

function applyMini(on) {
  mini = !!on;
  paint('mini', mini);
  publish({ mini });
}

/* ---- commands ---- */

/* PIN: keep the radio floating above other windows (session-only) */
export function setPinned(on) {
  pinned = !!on;
  paint('pinned', pinned);
  invoke('win_set_always_on_top', { on: pinned });
  publish({ pinned });
}

export function togglePinned() { setPinned(!pinned); }

/* toggle_mini_mode returns the new state; applying it from the return value
   keeps mini correct even if the event emission is ever lost. Resolves to
   the applied state (plain browser: no-op, resolves to the current state). */
export function toggleMini() {
  if (!TAURI) return Promise.resolve(mini);
  return TAURI.core.invoke('toggle_mini_mode')
    .then(on => { miniSeq++; applyMini(on); return mini; })
    .catch(() => mini);
}

/* ---- per-skin window profiles (skin-evolution T2.1, FEASIBILITY §6a) ----
   Skins describe their window in the SKIN-CONTRACT §3 shape; Rust takes
   { full: { w, h, resize, min_w, min_h }, mini: { w, h }, geom? { x, y, w, h, maximized? } }. Every call
   resolves to the AppliedGeometry Rust read back AFTER applying —
   { w, h, x, y, mini, maximized }, logical px (CSS px), w/h = inner size,
   x/y = outer position — or null in a plain browser / on a failed invoke.
   Apply state from these RETURN VALUES (invariant 12), never from events. */

/* CLASSIC's numbers, exactly as Rust's built-in default profile */
export const CLASSIC_PROFILE = Object.freeze({
  full: Object.freeze({ w: 430, h: 660, resize: 'both' }),
  mini: Object.freeze({ w: 400, h: 250 }),
  drawer: Object.freeze({ h: 0 }),
  minFull: Object.freeze({ w: 360, h: 520 }),
});

/* contract geometry → the Rust profile shape (minFull defaults to full) */
export function toRustProfile(g) {
  const full = (g && g.full) || CLASSIC_PROFILE.full;
  const mini = (g && g.mini) || CLASSIC_PROFILE.mini;
  const min = (g && g.minFull) || full;
  const out = {
    full: {
      w: full.w, h: full.h, resize: full.resize || 'none',
      min_w: min.w, min_h: min.h,
    },
    mini: { w: mini.w, h: mini.h },
  };
  // optional remembered geometry (G4): Rust applies its position always and
  // its size only for 'both' / 'height' (clamped to the work area / minimum)
  const gm = g && g.geom;
  const num = v => typeof v === 'number' && Number.isFinite(v);
  if (gm && num(gm.x) && num(gm.y) && num(gm.w) && num(gm.h) && gm.w > 0 && gm.h > 0) {
    out.geom = { x: gm.x, y: gm.y, w: gm.w, h: gm.h };
  }
  // maximized when it was left (N1): Rust re-maximizes after applying
  // ('both' only); x/y/w/h are then optional (the normal size underneath)
  if (gm && gm.maximized === true) out.geom = { ...(out.geom || {}), maximized: true };
  return out;
}

function invokeGeom(cmd, args) {
  if (!TAURI) return Promise.resolve(null);
  try {
    return Promise.resolve(TAURI.core.invoke(cmd, args))
      .then(g => g || null)
      .catch(() => null);
  } catch { return Promise.resolve(null); }
}

export function applyProfile(geometry) {
  return invokeGeom('set_window_profile', { profile: toRustProfile(geometry) });
}

export function getGeometry() { return invokeGeom('get_window_geometry'); }

/* drawers: grow (+) / shrink (−) the window height in logical px; Rust clamps
   to the monitor work area and the profile minimum; no-op in mini */
export function growHeight(delta) {
  return invokeGeom('set_window_height_delta', { delta: Number(delta) || 0 });
}

export function minimize() { return invoke('win_minimize'); }
export function toggleMaximize() { return invoke('win_toggle_maximize'); }
export function close() { return invoke('win_close'); }

/* ---- init: mini-mode fast path + the 500 ms poll (Tauri only) ---- */

export function initWindow() {
  if (!TAURI || started) return;
  started = true;
  paint('tauri');   // reveals the window controls

  // best-effort instant path (the poll below is the authority)
  TAURI.event.listen('mini-mode', e => { miniSeq++; applyMini(e.payload); });

  let lastPP = null;
  let lastMini = null;
  const poll = async () => {
    const seq = miniSeq;
    try {
      const [pp, on] = await Promise.all([
        TAURI.core.invoke('get_playpause_count'),
        TAURI.core.invoke('get_mini_mode'),
      ]);
      if (lastPP !== null && pp > lastPP) togglePlay();
      lastPP = pp;
      // compare with the APPLIED state, not the last poll: a toggle applied
      // from its return value between two polls must not hide a later Rust
      // flip; an answer that raced such an apply is stale and skipped
      if (seq === miniSeq && (lastMini === null || on !== mini)) applyMini(on);
      lastMini = on;
    } catch { /* plain browser or webview shutting down */ }
  };
  poll();
  setInterval(poll, 500);
}
