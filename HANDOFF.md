# HANDOFF — RADIO-TRON 3000

State of the project as of **2026-10-14**, after a full audit + three feature
rounds. Written for a new human or AI reader picking this up cold. If you are
about to **edit code**, also read [AGENTS.md](AGENTS.md) — it has the hard
invariants. This file is the story and the map.

---

## 1. What this is

A retro pixel-art desktop radio for Windows. Tauri 2 shell + **no-framework,
no-bundler** frontend (plain ES modules served from `app/`). Plays 50,000+
stations from the radio-browser.info community API. Five switchable skins
(CRT / WALNUT / FIELD / SUNSET / BOOMBOX), all colors driven by one data table.
Do **not** introduce React/Vue/Tailwind/npm runtime dependencies — the small
explicit structure is deliberate (it exists so AI models can edit it safely;
see §5).

## 2. Current state at a glance

| Thing | Status |
|---|---|
| Version | **1.4.0** (package.json, tauri.conf.json, Cargo.toml in sync) |
| Tags | `v1.2.0` (14696b0) → `v1.3.0` (5d7c87a) → `v1.4.0` (d6cb5ff) |
| Tests | **13/13 Playwright specs green** (`npm run test`), `cargo clippy` clean |
| Deliverables | `src-tauri/target/release/retro-radio.exe` + NSIS installer (2.90 MiB) |
| Repo | Local git only — **no remote yet** (GitHub push + CI is the main backlog item) |
| Docs | README (user-facing), AGENTS.md (editing invariants), this file |

Feature completeness: search/filter/sort/paging, favorites (8 presets),
history, 5 skins, system tray + close-to-tray, mini player, single-instance,
mirror failover + offline emergency list, **local stream proxy with ICY
song titles**, **real WebAudio spectrum visualizer**, bitrate filter, sleep
timer, right-click station menu (copy URL / open homepage), media keys,
keyboard navigation.

## 3. What was done, in order (2026-10-13 → 10-14)

### Round 1 — Audit + stabilization (v1.2.0)
Full-repo audit found the frontend (one 574-line `app.js`, five hand-synced
CSS palettes) was structured so that small models editing it kept breaking
things. User approved three workstreams:

- **A. Bug fixes / hardening**: 8 s AbortController timeout on all API
  fetches; latest-query-wins search sequencing (stale responses discarded);
  unified HITS counter; MORE button visibility tied to "last page was full";
  preset-subtitle precedence bug; Enter-vs-debounce duplicate request;
  version alignment 1.0/1.1/1.2 → 1.2.0 everywhere; removed unused Rust
  deps; release profile `lto/strip`; **single-instance plugin** (second
  launch focuses the running window).
- **B. AI-friendly restructure**: `app.js` → 10 small ES modules under
  `app/js/` (now 11 + sleep.js), each with a stated contract; all five skin
  palettes moved into ONE `THEMES` table in `themes.js` that generates the
  CSS at boot (missing-key validation throws); `style.css` keeps only the CRT
  `:root` values as first-paint fallback; `AGENTS.md` written with 9→12 hard
  invariants; Playwright smoke suite born (caught a real MORE-paging bug in
  its first run, and a missing `$` import — the exact class of mistake it
  exists for).
- **C. UX polish**: 8 px font floor for Press Start 2P (status bar was 6 px);
  BOOMBOX contrast fixes (in `themes.js` — one place now); station favicons
  in fixed 20 px pixelated slots; filter dropdown LOADING/RETRY states;
  search-clear button; media-key handlers; scroll-to-active; focus-visible
  outlines; aria-live LCD status; arrow-key list navigation.
- **Manual-pass fixes** (user found two bugs): tab strip collapsed to text
  height on Presets/History (`.tab { min-height: 37px; nowrap }`); mini-mode
  RESTORE left the UI stuck in mini — the `mini-mode` **event never arrived**.
  Fix: JS applies the state from the `toggle_mini_mode` **return value**;
  Rust un-maximizes before restoring size, falls back to default geometry,
  disables maximize while mini.
- Theme screenshots regenerated deterministically (`gen/capture-themes.mjs`,
  headless Chromium + swatch clicks; the old `capture-themes.ps1` SendKeys
  approach proved unreliable from agent shells).

### Round 2 — Now-playing metadata + visualizer (v1.3.0)
- **`src-tauri/src/proxy.rs`** (new): loopback-only axum/reqwest relay.
  Streams flow byte-identically while the proxy (a) parses ICY metadata
  (`StreamTitle` → `stream-meta` events + polled getter) and (b) adds
  `Access-Control-Allow-Origin: *` — which is what makes the stream
  analyzable by WebAudio. Guardrails: http/https only, loopback targets
  rejected, ephemeral port.
- Playback under Tauri goes through the proxy with
  `audio.crossOrigin='anonymous'`; plain browsers use direct URLs.
- LCD marquee alternates station name ↔ `♪ SONG TITLE` every 8 s; tray
  tooltip = `Station ♪ Song`; MediaSession follows.
- **Field failure round**: user reported ON AIR but no title, no bars.
  Two root causes: (1) Tauri event delivery (`emit_to`) is **lossy in
  WebView2 — confirmed twice**. Everything must-work is now POLLED:
  `get_last_title` every 3 s, `get_playpause_count` + `get_mini_mode` every
  500 ms (tray Play/Pause bumps a Rust counter instead of emitting).
  Events remain only as best-effort fast paths (AGENTS.md invariant #12).
  (2) `prefers-reduced-motion` made the visualizer refuse to animate at all
  (Windows "animation effects" off) — now runs at a calm 2 fps instead.
- **Title diagnosis (settled)**: Easy Rock Manila broadcasts *permanently
  empty* `StreamTitle=''` (12/12 captured blocks empty) — station limitation,
  app correct. KEXP sends real titles (verified end-to-end). Stale-title bug
  fixed: proxy clears its title on every new connection.
- **Visualizer v2** (user's pick): mirrored EQ — ~93 bars auto-sized to the
  canvas, growing up AND down from a dim center axis, bass-weighted
  exponential bin mapping, fast-attack/slow-release envelopes, falling peak
  caps; theme-reactive via `--lcd-fg`/`--lcd-dim`; fails safe (flat baseline,
  audio never sacrificed).
- Layout per user: transport left-aligned under the LCD, MUTE visible in
  mini, MINI/RESTORE pinned right-most in the status bar.

### Round 3 — Sleep timer + right-click actions (v1.4.0)
- **Sleep timer**: SLEEP statusbar button cycles OFF→15→30→60→OFF;
  countdown borrows the LCD clock slot (`SLEEP 14:59`); pauses playback at
  zero (`audio.pausePlayback`); session-only by design.
- **Right-click station menu** (Browse rows + Preset cards): COPY STREAM URL
  (clipboard API, execCommand fallback) and OPEN HOMEPAGE
  (tauri-plugin-opener, capability `opener:default`, `window.open` fallback).
  `homepage` now persisted into favorites/history records.

## 4. Architecture map

```
Frontend (app/, ES modules — graph must stay acyclic)
  main      boot order + keyboard shortcuts
  dom       THE id→element map + NET LED + clock (with sleep override)
  api       radio-browser fetch: mirror failover + 8 s timeout + EMERGENCY
  state     localStorage (rr.*) + store/search state + uuidOf/isFav/mini
  audio     the single <audio>, transport state machine, LCD status/marquee
  proxy     proxiedUrl() + tray tooltip + title polling glue
  visualizer  WebAudio spectrum bars (fail-safe, theme-reactive)
  render    rows/presets/history/tabs + right-click menu (textContent only!)
  search    query building, latest-query-wins, filter dropdowns
  sleep     SLEEP timer
  themes    ALL palettes as data → generates CSS at boot
  bridge    Tauri IPC: 500 ms poll loop (tray actions, mini state)

Rust (src-tauri/src/)
  main.rs   tray, close-to-tray, mini geometry (+maximize lock), single
            instance, opener plugin, polling commands
  proxy.rs  loopback stream relay: ICY parsing + CORS for WebAudio

Key event (DOM): 'rr:play' {detail: station} — render→audio playback requests.
Key rule: Tauri events are best-effort; polls are authoritative.
```

Audio path under Tauri: `<audio>` → `http://127.0.0.1:<ephemeral>/stream?url=…`
→ proxy → station. The proxy's CORS header is what lets the AnalyserNode see
the audio; break that coupling (e.g. drop `crossOrigin`) and the visualizer
goes silent while playback continues.

## 5. Verification

- `npm run test` — 13 specs: boot/render, paging, search, presets, transport
  state machine, history, themes, bitrate, visualizer visibility, right-click
  menu (real clipboard), sleep cycle, emergency fallback, plus
  **tauri-sim.spec.mjs** which runs the real frontend with a stubbed
  `__TAURI__` and a fake proxy serving a real WAV tone — asserts proxied src,
  crossOrigin, polled title on LCD, tooltip, and lit canvas pixels.
- `cd src-tauri && cargo clippy` — must be clean.
- Rust proxy can be validated live: launch exe → `netstat -ano | findstr <pid>`
  → `curl -D - "http://127.0.0.1:<port>/stream?url=<encoded>"`.
- **Human-only checks** (no automation possible): audio output, tray menu,
  mini window feel, media keys. The user has verified: layout rounds, mini
  restore, bars working, single-instance. As of handoff: v1.4.0 features
  (sleep, right-click) are built+tested but await the user's manual pass.

## 6. Known behaviors & limitations (not bugs)

- Stations without ICY metadata never show a song title (many AzuraCast
  installs broadcast `StreamTitle=''` forever — e.g. Easy Rock Manila).
- SomaFM 302-redirects datacenter/scripted clients to an alert file — fine in
  the app (residential IP), unreliable for testing.
- The tray Play/Pause and mini toggles respond within ≤500 ms (poll interval)
  by design.
- `rr.favorites`/`rr.history` etc. live in WebView2 localStorage; old
  pre-1.4 favorites lack `homepage` (menu item disabled gracefully).

## 7. Workflow

```bash
npm install
npm run dev       # tauri dev
npm test          # 13 Playwright specs (boots app/ via tests/server.mjs)
npm run build     # release exe + NSIS installer  (close the app first!)
node gen/capture-themes.mjs   # regenerate docs/theme-*.png (server must run)
```

Gotchas learned the hard way:
- `npm run build` fails with `os error 5` if the exe is running — taskkill it.
- Playwright URL globs can't match `de1.`-style subdomains — use RegExp.
- A `**/` glob inside a JS block comment terminates the comment (`*/`).
- The Mimosa hook blocks shell writes (sed/echo) into source files — use the
  Edit/Write tools.
- Git Bash `/tmp` paths need `cygpath -w` when passed to `node -e`.
- Clippy occasionally fails transiently under parallel load — rerun before
  diagnosing.

## 8. Backlog (agreed with user — ask before starting)

1. **GitHub repo + CI** (needs user's account/public-private decision).
   CI should run `npm test` + `cargo clippy`.
2. Auto-resume last station on launch.
3. Ideas floated, not committed: waveform overlay mode, >8 presets with
   paging, equalizer (CORS-limited), i18n.

## 9. Commit / tag map

```
39c1073 initial as-found state
c4975c4 ES-module restructure + data-driven themes      (v1.2 work)
2b0121e smoke suite + UX polish + MORE fix
de1309d theme screenshots + statusbar nowrap
14696b0 tab collapse + mini-restore fix   ← tag v1.2.0
d0c48dd layout: RESTORE right, transport left, MUTE in mini
f2290a9 v1.3.0 features (proxy, visualizer, bitrate, tooltip)
e6398b8 polling architecture after confirmed event loss
5d7c87a mirrored visualizer v2 + stale-title fix        ← tag v1.3.0
d6cb5ff sleep timer + right-click station actions       ← tag v1.4.0
```
