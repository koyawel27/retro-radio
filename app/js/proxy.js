/* proxy.js — local Rust stream proxy access.
   CONTRACT: under Tauri, ALL audio goes through proxiedUrl() with
   crossOrigin='anonymous' on the <audio> element — the visualizer's WebAudio
   graph only works because the proxy adds CORS headers to its relay (direct
   station URLs are cross-origin without CORS and would taint the analyser).
   In a plain browser (tests, dev without Tauri) proxiedUrl() returns null and
   callers fall back to the direct URL with no crossOrigin. Song titles from
   the proxy arrive as 'stream-meta' Tauri events and are re-dispatched as the
   DOM event 'rr:meta' (detail = title string). */

const TAURI = window.__TAURI__ || null;
let proxyPort = 0;
let proxyReady = null;

export function initProxy() {
  if (!TAURI) { proxyReady = Promise.resolve(0); return proxyReady; }
  proxyReady = TAURI.core.invoke('get_proxy_port')
    .then(port => { proxyPort = port; return port; })
    .catch(() => 0);
  return proxyReady;
}

/* resolves once the proxy port is known (or the attempt failed → 0). Boot's
   AUTO-PLAY tune waits on this so the first stream URL is always the proxied
   one — tuning before the port arrives would load the direct URL with no
   crossOrigin: no ICY titles, tainted/blank bars (N1). */
export function whenProxyReady() {
  return proxyReady || Promise.resolve(0);
}

/* null when not under Tauri or the port isn't known yet */
export function proxiedUrl(url) {
  if (!TAURI || !proxyPort || !url) return null;
  return `http://127.0.0.1:${proxyPort}/stream?url=${encodeURIComponent(url)}`;
}

export function setTrayTooltip(text) {
  if (!TAURI) return;
  TAURI.core.invoke('set_tray_tooltip', { text }).catch(() => {});
}

/* true while on air — Rust animates the tray icon as a tiny equalizer */
export function setTrayEq(on) {
  if (!TAURI) return;
  TAURI.core.invoke('set_tray_eq', { on }).catch(() => {});
}

export function listenMeta(handler) {
  if (!TAURI) return;
  TAURI.event.listen('stream-meta', e => handler(e.payload));
}

/* polled by audio.js — the authoritative title path (events are lossy) */
export function getLastTitle() {
  if (!TAURI) return Promise.resolve(null);
  return TAURI.core.invoke('get_last_title').catch(() => null);
}
