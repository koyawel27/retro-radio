> **Skin evolution (v3 work, uncommitted).** The frontend is now an engine
> plus skins: CLASSIC (the original radio, eleven themes, default)
> and five device skins (DECK, PLATTER, RACK, FLIP, TIMBER). Before any work
> read `docs/design/skin-evolution/README.md`, then `STATUS.md` (current
> state + handoff), `SKIN-CONTRACT.md` and `ENGINE-CONVENTIONS.md`.
> Direction A (`docs/design/direction-a/`) is complete history.

Guide for AI agents (and humans) editing this codebase. Read this before
changing anything under `app/`. The app is a Tauri 2 desktop radio with a
**no-framework, no-bundler** frontend — plain ES modules served straight from
`app/`. Do not introduce React/Vue/Tailwind/npm runtime deps; the small,
explicit structure below is intentional.

## Layout

```
app/
  index.html      static markup; every id JS references lives here
  style.css       layout/chrome CSS + CRT palette in :root (first-paint fallback);
                  Direction A budget: one-row titlebar, faceplate + preset strip,
                  FILTER drawer below 800px, one-row status bar, mini seek row
  js/
    main.js       boot sequence + global keyboard shortcuts (1–8 tune slots,
                  Shift+1–8 store, ←/→ step presets in mini only)
    dom.js        THE id→element map ($, el), NET LED, clock
    api.js        radio-browser.info fetch: mirror failover + 8s timeout, EMERGENCY list
                  (emergency entries carry synthetic stationuuids)
    state.js      localStorage persistence, store/search state,
                  uuidOf/isFav/mini/toggleFavorite (append-only)/addHistory,
                  8 preset slots (setPreset/presetOf, rr.presets)
    audio.js      the single <audio>, transport state machine, LCD status/marquee,
                  faceplate data-state (standby|tuning|onair|nosignal), --vol,
                  LCD line 2 song + VOL/MUTED transients, volume wheel,
                  mediaSession handlers (play/pause/stop + prev/next → presets)
    proxy.js      local Rust stream proxy access: proxiedUrl, whenProxyReady
                  (boot AUTO-PLAY waits for it), tray tooltip, rr:meta events
    visualizer.js WebAudio spectrum bars on the LCD (theme-reactive, fail-safe)
    render.js     browse/faves rows, P1–P8 preset strip (store via right-click /
                  long-press / Shift+n), mini seek label, LOG tab, tabs (all
                  user content via textContent)
    search.js     browse query building, latest-query-wins fetching, FILTER
                  drawer + active-filter chips (compact)
    scan.js       SCAN roulette: weighted-random station honoring browse filters
    sleep.js      sleep timer: SLEEP click cycles 15/30/60, right-click sets
                  custom minutes; LCD countdown + final-minute volume fade
    sfx.js        interface blips + tuning static (C4); own WebAudio graph,
                  fails silent, gated on store.sfx + sleep lamp
    service.js    SERVICE panel (B5): SFX/AUTO-PLAY/LOW BW toggles, session
                  MB estimate, clipboard M3U/JSON backup (v2 incl. presets)
                  + import, ADD STATION custom favorites (D9), shortcuts
    tz.js         countrycode → primary IANA zone (station local time, C7)
    themes.js     ALL CLASSIC theme palettes (the eleven F2 themes) AND materials as data (moulded/machined/
                  piano per skin); generates the CSS variables at boot;
                  GAME KID (gg) locked behind the Konami code (C10)
    bridge.js     Tauri IPC only (tray events, mini mode); no-op in plain browser
src-tauri/        Rust shell: tray, close-to-tray, mini geometry, single-instance,
                  stream proxy (src/proxy.rs: ICY metadata + CORS for WebAudio)
tests/            Playwright smoke test (npm run test) — run after ANY frontend change
```

Module dependency graph (keep it acyclic):

```
main → {dom, audio, render, search, themes, bridge, proxy, sleep, scan, sfx, service}
audio → {dom, state, render, proxy, visualizer, tz}   render → {dom, state}
search → {dom, api, state, render}                    themes → {dom, state}
service → {dom, state, render, themes}   sfx → {dom, state}   tz → ∅
bridge → {dom, audio}        visualizer → {dom}   proxy → ∅
sleep → {dom, audio}         scan → {api, state}  api → ∅   state → ∅
```

## Engine + skins (skin evolution)

```
app/js/
  engine/       logic + state, NO DOM: snapshot.js (getState/publish/subscribe,
                'rr:state'), player.js (the one <audio>), analyser.js, search.js,
                presets.js, sleep.js, library.js (settings/backup/add station),
                window.js (Tauri IPC, polls, window profiles), keys.js (one key
                map), dial.js (TIMBER's debounced dial tuning)
  skins/
    classic/    CLASSIC's DOM painters (lcd, bars, rows, searchbar, sleep,
                service, chrome) — CLASSIC markup stays static in index.html
    registry.js the device skins list (one line per skin)
    deck/ platter/ rack/ flip/ timber/   skin.js (contract object) + skin.css
  ui/           shared widgets: stationlist.js, panels.js, knob.js, color.js
  skinhost.js   mounts one device skin into #skinRoot; switch transaction,
                failure fallback to CLASSIC, boot marker, rAF loop, rr-still
  audio.js render.js search.js sleep.js service.js bridge.js visualizer.js
                old paths kept as SHIMS with their original exports (tests and
                main.js import them)
app/ui.css      shared widget CSS, scoped to device skins only
```

- **Engine purity:** nothing under `app/js/engine/` imports `dom.js`, `ui/`,
  `skins/` or touches the DOM (`tests/engine-graph.spec.mjs` enforces it).
- **Skins** follow `docs/design/skin-evolution/SKIN-CONTRACT.md`: everything
  inside their root, `data-rr` role markers on controls, listeners on
  `ctx.signal`, animation gated on `body:not(.rr-still)`, measured text
  contrast ≥ 4.5:1, honest controls (no seek/rewind/track time/frequency/
  album art/alarm on a live radio).
- **Adding a skin:** build `app/js/skins/<id>/`, pass `tests/skin-kit`
  (parity, honest controls, continuity, recovery, content × 4 scales,
  geometry, motion, measured contrast, baselines), then add one line to
  `skins/registry.js` and regenerate only the six
  `service-panel-device-row-*` CLASSIC images (they list the skins).
- **Tests:** `tests/baseline/` = deterministic CLASSIC pixel baselines (zero
  tolerance; regenerate only from untouched source — see its MANIFEST.md);
  `tests/skin-kit/` = the shared per-skin suite; `tests/<skin>.spec.mjs` per
  skin; `tests/engine-*.spec.mjs` for the engine.

## Hard invariants (breaking these caused past bugs)

1. **Station ids are `uuid || stationuuid`.** radio-browser payloads use
   `stationuuid`; favorites/history records use `uuid`. NEVER read `.uuid`
   off a raw API object — always go through `uuidOf(st)` from `state.js`.

2. **User content never enters via innerHTML.** Station names/tags/countries
   come from a public database. Render with `textContent`; the only allowed
   `innerHTML` is static hint strings. If you add a field, bind it with
   `textContent`.

3. **Playback crosses modules via the `rr:play` DOM event.** `render.js`
   dispatches `new CustomEvent('rr:play', { detail: station })`; `audio.js`
   listens and owns everything about the audio element. Never import
   `audio.js` from `render.js` (cycle), never create a second `Audio()`.

4. **Themes are data, not CSS.** All eleven palettes live in `themes.js`
   (`THEMES` + `PALETTE_KEYS`), each entry also carrying a `material`
   (`moulded|machined|piano` — D1: CRT/FIELD/AMBER moulded,
   WALNUT/SUNSET/SLATE machined, BOOMBOX/SILVER/MINT/NEON/GAME KID piano;
   machined darkens its display glass, so a light LCD needs piano). `injectThemeStyles()` generates the
   `body[data-theme="…"]` rules and throws if a theme is missing a key or
   has an invalid material; `applyTheme()` also sets `body[data-material]`,
   which drives the per-material CSS blocks in `style.css` and the
   visualizer's bar fill mode (solid/segmented/dotted). `style.css` keeps
   **only the CRT values** in `:root` as a first-paint fallback — if you
   change a CRT color in themes.js, mirror it in style.css `:root` (or
   accept a brief flash). To add a theme: append ONE entry to `THEMES`
   (palette + material, before GAME KID), add its id to
   `tests/baseline/helpers.mjs THEMES` (all CLASSIC contrast/fit tests loop
   over it) and `tests/quality.spec.mjs`, then capture its baselines; the
   wide 1280×720 images of every theme change too (one more header swatch).

5. **DOM ids are the JS↔HTML contract (CLASSIC).** Device skins own their
   own DOM inside `#skinRoot`; engine modules never import `dom.js`. Every id in `dom.js` `el{}` must
   exist in `index.html`. Renaming an id = edit both files in the same
   commit. `dom.js` is the only module allowed to call `getElementById`.

6. **Searches are latest-query-wins.** `search.js` bumps `searchSeq`; any
   response whose sequence is stale is discarded. Fetches have an 8 s
   AbortController timeout (a hung mirror must never freeze the UI). MORE
   paging is the only serialized request (`search.loading`).

7. **`body.mini` couples CSS and Rust.** Mini size now comes from the active
   skin's window profile (`set_window_profile`); CLASSIC's stays 400×250. `main.rs` shrinks the window to
   400×250 (the frameless mini keeps its compact titlebar strip: CSS hides
   `logo-mark`, tagline and skins) and `style.css` (`body.mini …`) hides the
   screen + preset strip and shows the seek row (`◀ Pn · NAME ▶`) plus 28 px
   mirrored bars; ←/→ step presets in mini only. The JS side (`bridge.js`)
   applies the class from the `toggle_mini_mode` RETURN VALUE
   (authoritative) and keeps the `mini-mode` event as an idempotent
   fallback — don't rely on the event alone. Don't resize mini from CSS.
   **Frameless window:** `decorations: false` — the masthead is the drag
   region (`data-tauri-drag-region` + capability
   `core:window:allow-start-dragging`). Window ops go through custom Rust
   commands (`win_minimize` / `win_toggle_maximize` / `win_close` /
   `win_set_always_on_top`); close goes through the normal close-requested
   path so close-to-tray keeps working. `.win-controls` is gated on
   `body.tauri` (set by bridge.js) — hidden in plain browsers/tests. The
   animated tray EQ is a Rust thread keyed off the `TRAY_EQ` atomic, driven
   by `set_tray_eq` (called from audio.js via proxy.js on every
   syncTransport).

8. **CSP** (`index.html` meta): `media-src *` and `connect-src *` are
   required (arbitrary station stream hosts + API mirrors). Station logos
   load from arbitrary hosts — `img-src` must keep `https:`. Inline styles
   are allowed (`'unsafe-inline'`) because skin swatches use them.

9. **STATIONS counter** has one owner: `render.js updateHits()` (reads whether
   MORE is hidden to decide the `+` suffix). Don't set `el.hits` elsewhere.

10. **Streams go through the local proxy under Tauri.** `audio.js` plays
   `proxiedUrl(st.url_resolved)` with `audio.crossOrigin = 'anonymous'`;
   `src-tauri/src/proxy.rs` relays bytes and adds CORS + parses ICY song
   titles (re-dispatched to the DOM as `rr:meta`). Direct station URLs must
   NOT get `crossOrigin` (most streams lack CORS headers → load failure),
   and without the proxy + crossOrigin the visualizer gets tainted silence.
   Plain-browser builds/tests: direct URLs, no crossOrigin, flat bars.

11. **Visualizer fails safe.** `visualizer.js` builds its AudioContext chain
   (analyser → destination BEFORE createMediaElementSource) inside one try
   block; on any error it disables itself and draws a flat baseline —
   playback must never be sacrificed for the bars. Colors come from
   `--lcd-fg` / `--lcd-dim` via getComputedStyle, refreshed on
   `body[data-theme]` mutations. Tray tooltip: owned by `audio.js`
   (station name, then `station ♪ song` when metadata arrives).

12. **Tauri events are lossy here — poll, don't trust.** Field incidents
   (stuck mini-restore, missing song titles) showed `emit_to` deliveries
   never arriving in WebView2. Anything that MUST happen goes through
   polled commands: tray Play/Pause bumps `PLAYPAUSE_REQS` in Rust and
   `bridge.js` polls `get_playpause_count` every 500 ms; mini state is
   polled via `get_mini_mode`; song titles via `get_last_title` every 3 s
   (`stream-meta` events remain only as a best-effort instant path).
   Don't add new must-work behavior on events alone.

## Conventions

- Font sizes: 'Press Start 2P' is display-only; never below 8 px (body text
  uses VT323 ≥ 15 px). The status bar sits at the 8 px floor on purpose.
- Persisted keys live in `state.js LS` — `rr.favorites` (append-only; the
  FAVES tab lists all 48), `rr.presets` (exactly 8 slots: mini record or
  null; seeded once from the first 8 favorites, snapshot kept in `rr.favbak`),
  `rr.history`, `rr.songs` (LOG tape: last 50 {t,s,at} records, pushed by
  audio.js applyTitle), `rr.volume`, `rr.theme`, `rr.last` (resume-on-launch
  station, cleared by an explicit STOP), `rr.sfx`, `rr.autoplay`,
  `rr.datasaver`, `rr.konami`. Never write ad-hoc localStorage keys.
- Volume is two-layered: `store.volume` (0–100, the slider's truth) times
  `audio.js`'s fade factor (sleep-timer fade-out). Never set `audio.volume`
  directly outside audio.js; sleep.js goes through `setVolumeFade()`.
- New browser APIs must be guarded (`'mediaSession' in navigator`) — the
  same code runs in a plain browser for tests.
- Opening external pages: `__TAURI__.opener.openUrl` (tauri-plugin-opener,
  permission `opener:default`), fallback `window.open` in plain browsers.
  The right-click station menu lives in `render.js`.

## Verify before you commit

```bash
npm run test        # Playwright smoke test (boots app/, mocks the API)
```

Rust changed? Also:

```bash
cd src-tauri && cargo clippy && cargo build
```

Manual pass for UI-affecting changes: `npm run dev` — play/pause/stop, the
eleven CLASSIC themes (F2), the five device skins (SERVICE → DEVICE; F2 cycles
each skin's finishes), mini mode + RESTORE, tray menu, close-to-tray.
