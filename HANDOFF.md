# HANDOFF — RADIO-TRON 3000

State reconciled **2026-10-23**, including the v1.5.0 feature batches and local
layout/visualizer follow-up. Written for a new reader picking this up cold. If you are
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
| Version | **2.0.0** (package.json, tauri.conf.json, Cargo.toml in sync) — the Direction A redesign release (Phases 0–4, 2026-10-24) |
| Tags | `v1.2.0` (14696b0) → `v1.3.0` (5d7c87a) → `v1.4.0` (d6cb5ff) → `v1.5.0` → `v1.6.0` (reverted chassis, kept as record) → **`v2.0.0`** |
| Tests | **43/43 Playwright specs passed** on 2026-10-24 (41 + D9: ADD STATION ×2). No Rust changed since the last clippy run. |
| Deliverables | Release exe and NSIS installer rebuilt 2026-10-24 at **2.0.0**. |
| Repo | Local git only — **no remote yet** (GitHub push + CI is the main backlog item) |
| Docs | README (user-facing, refreshed for 2.0.0), AGENTS.md (editing invariants), this file, docs/design/direction-a/ (design package) |

Feature completeness: search/filter/sort/paging, favorites (8 presets,
1–8 keys), history, 5 skins + **secret GAME KID**, system tray + close-to-tray
+ **animated tray EQ icon**, **frameless pixel titlebar**, mini player
(compact titlebar strip), **always-on-top PIN**, single-instance, mirror
failover + offline emergency list, **local stream proxy with ICY song
titles**, **real WebAudio spectrum visualizer**, bitrate filter, sleep timer
(custom minutes + final-minute fade), right-click station menu (copy URL /
open homepage), **SCAN roulette (R key)**, **dead-stream retry with
backoff**, **resume-on-launch in STANDBY (optional auto-play)**,
**playing-row EQ glyph**, **CRT warm-up**, **SERVICE panel (SFX / auto-play /
LOW BW / backup)**, **interface SFX**, **station world clock**, **network
recovery retry**, media keys + SMTC artwork, keyboard navigation.

## 3. What was done, in order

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
- **Post-handoff follow-up (2026-10-14, user request)**: SLEEP moved from the
  left status cluster to sit beside MINI on the right (was stranded next to
  the credit line); right-click SLEEP opens a minutes panel
  (`-5 / value / +5 / SET / OFF`, 1–480 min). Click still cycles 15/30/60;
  after a custom value the next click jumps to the next preset above it.

### Round 4 — Feel batch + quick wins (2026-10-15, roadmap A2–A5/B4/C5/D1/D3/D8)

- **A2**: the playing row's rank number is replaced by an animated pixel EQ
  glyph (3 bars, `steps()` keyframes, theme `--active-bar`); pauses/stop
  restore the number. Works in Browse and History rows.
- **A3**: STOP is disabled while nothing is loaded; shared `.btn:disabled`
  styling (dimmed, sunken).
- **A4**: dead streams get a pixel-static burst on the LCD
  (`.lcd.static::after`), status `SIGNAL LOST — RETRY n/3`, auto-retry with
  1/2/4 s backoff, then `NO SIGNAL` and the transport gives up (PLAY retries
  the station from scratch). Detected via `error`/`play()`-rejection AND the
  15 s buffer watchdog (a hung stream with no error event still retries).
- **A5**: bitrate badges are quiet now (plain VT323, dim, unboxed) — this
  also fixes a font-floor violation (was Press Start 2P @ 7 px).
- **B4**: labels `HITS:` → `STATIONS:` and `TOP CLICKS` → `POPULAR`; presets
  count is a chip; volume slider gained 0/25/50/75/100 tick marks and a
  chunkier thumb; favicons get a 2 px ink border + slight desaturation;
  shortcuts **1–8** (presets via `rr:play`), **M** (mute), **R** (scan),
  all ignored while Ctrl/Alt/Cmd is held.
- **C5**: `scan.js` — SCAN button (search row) + R fetch the top 500 stations
  matching the current browse filters and tune to one rank-weighted
  (`weight = 1/(rank+1)`).
- **D1**: sleep timer fades `audio.volume` linearly to zero over the final
  minute (`setVolumeFade()` multiplies `store.volume`; the slider keeps the
  user's level and any new timer/cancel restores factor 1).
- **D3**: mediaSession metadata carries `artwork` from the station favicon
  (`mini()` records now persist `favicon`).
- **D8**: `rr.last` (state.js LS) saves a mini record on every tune; boot
  loads it paused with status **STANDBY**; PLAY tunes it; STOP clears it.
- Test suite grew 13 → 21 specs (EQ glyph, SCAN/R, M/1-8 keys, resume +
  forget-on-stop, retry-recovery via a fail-twice stub, permanent
  dead-stream give-up, sleep fade via `expect.poll`); suite `timeout`
  bumped 20 s → 45 s (first test pays browser/server cold start).

### Round 5 — Native batch (2026-10-15, roadmap B1/B3 + C9)

- **B1 frameless window**: `decorations: false` in tauri.conf.json — the
  Windows titlebar is gone everywhere. The masthead is the drag region
  (`data-tauri-drag-region` on every child too, since the drag handler sits
  per-element; capability `core:window:allow-start-dragging` added) and
  double-click on it toggles maximize (skipped in mini). Pixel
  minimize/maximize/close buttons (`.win-controls`, CSS-drawn glyphs) sit
  beside the skin swatches, revealed by `body.tauri` (bridge.js sets it) so
  plain browsers/tests don't show dead chrome. Close goes through the normal
  close-requested path → close-to-tray unchanged. Rust commands:
  `win_minimize` / `win_toggle_maximize` / `win_close` /
  `win_set_always_on_top`.
- **Mini rework**: mini keeps the masthead as a compact titlebar strip
  (logo text + NET LED + window buttons; `logo-mark`, tagline and skins are
  hidden) so the frameless mini stays draggable/closable; window height
  400×205 → **400×250** (Rust `apply_mini` + CSS strip). F2 still cycles
  skins in mini.
- **B3 PIN**: status-bar PIN button (left of SLEEP, visible in mini) toggles
  always-on-top via `win_set_always_on_top`; in a plain browser it only
  toggles its lamp (no window manager). Session-only, like mini.
- **B3 tray EQ**: `TRAY_EQ` atomic + `set_tray_eq(on)` command; a Rust
  thread swaps 4 procedural 32×32 RGBA frames (green pixel bars on the CRT
  colors) at 400 ms while on air; turning it off restores the default icon.
  audio.js calls `setTrayEq(playing)` from `syncTransport` (proxy.js passes
  it through) — no new poll needed, syncTransport fires on every state
  change and redundant calls are harmless.
- **C9 CRT warm-up**: `audio.js lcdWarmup()` adds `.warmup` to `#lcd` for
  750 ms on the first `playing` event of a session (`steps(7)` brightness
  flicker, disabled under `prefers-reduced-motion`).
- Tests 21 → 22: smoke asserts win-controls hidden in plain browser, PIN
  lamp, warm-up class lifecycle; tauri-sim now also asserts win-controls
  VISIBLE under the stubbed `__TAURI__` and `set_tray_eq(true)` invoked on
  play (stub gained the `win_*` / `set_tray_eq` commands).
- Rust: `eq_frame()` builds frames as raw RGBA (`Image::new_owned`, 4 bytes
  per pixel); the EQ thread sleeps 400 ms and no-ops while `TRAY_EQ` is
  false. Clippy clean.

### Round 6 — Service panel + Fun/Useful batch (2026-10-16, roadmap B5/C2/C4/C7/C10/D7/D10/D12)

All frontend-only (no Rust changes this round). New modules: `sfx.js`,
`service.js`, `tz.js` (see AGENTS.md for the updated dependency graph).

- **B5 SERVICE panel**: status-bar SERVICE button (hidden in mini) opens a
  hatch above the status bar — toggles SFX / AUTO-PLAY / LOW BW (persisted
  via `rr.sfx`/`rr.autoplay`/`rr.datasaver`), session data estimate,
  clipboard backup (COPY M3U / COPY BACKUP / IMPORT via validated JSON file),
  keyboard reference, about + version. Outside click / Escape closes.
- **C4 SFX**: `sfx.js` keeps its own tiny WebAudio graph (blip on chassis
  buttons via delegated click, band-passed static burst on every `rr:play`),
  fails silent, silent while the sleep lamp is lit, toggleable.
- **C2 cassette reels**: `.reels` in the transport row, BOOMBOX-only
  (`body[data-theme="boombox"] .reels`), dashed circles spinning on
  `body.playing` (set by `syncTransport`), reduced-motion safe.
- **C7 world clock**: `tz.js` maps countrycode → primary IANA zone;
  `updateMeta()` appends the station's local `HH:MM` to the LCD meta line,
  refreshed every 30 s. Approximation — one zone per country.
- **D7 LOW BW**: `bitrateMax=64` added to browse + SCAN queries while the
  toggle is on; `store.estBytes` accrues bitrate×time and the panel shows
  the MB estimate.
- **D10 backup**: M3U export (favorites) and full JSON backup (favorites,
  history, volume, theme) via the clipboard; IMPORT validates records
  (`uuid` + `url_resolved`) before replacing state.
- **D12 network recovery**: `online` event re-tunes a station that ended in
  `st-err` (NO SIGNAL).
- **C10 easter egg**: Konami code (↑↑↓↓←→←→BA) unlocks the secret sixth
  **GAME KID** skin (`gg`, DMG-green palette) and jumps into it; `rr.konami`
  persists the unlock, swatches/F2 respect the lock.
- AUTO-PLAY (service panel) makes the resume path tune immediately instead
  of STANDBY.
- Tests 22 → 26 (service panel round-trip incl. clipboard stub + import,
  reels, Konami, station local time; clipboard writes captured by stubbing
  `writeText` — `readText` needs a permission headless denies).
- Mimosa hook flagged `Math.random` in sfx.js as weak crypto — false
  positive (audio noise synthesis), ignored.

### Round 7 — Full-width visualizer and compact usability (2026-10-23, local/uncommitted)

- User clarified the intended design: the radio fills the window. Do not
  restore the rejected centered 920px chassis. The visualizer spans the LCD
  width, with bars mirrored around the vertical center of the spectrum area.
- Starting state: `main` at `7e116f9` (revert of `46e216e`); four existing
  modified files contained the footer regrouping, its test and the roadmap note.
  That work was preserved and extended; no commit or branch change made.
- Visualizer: retain the 110-bar workload cap, distribute bars across the
  whole canvas, mirror their height symmetrically, redraw the baseline on resize.
  Previously `i * 4` limited the rendered spectrum to the first 440px.
- Compact UI: search gets its own row; footer separates status/credit from
  the PIN / SERVICE / SLEEP / MINI action group. Native titlebar can wrap;
  SERVICE fits the viewport. Short windows can scroll the browse surface
  instead of collapsing the station list. Wide filters use one row.
- Volume: persisted zero now stays zero; invalid numeric values fall back to 80.
- New regressions cover 360×520, 430×660, 1280×720, mini 400×250, volume
  reload (0/35/100), and full-width centered baseline through 1920px resizing.
- Validation: `npm run test` **30/30 passed**, focused layout/volume/canvas
  checks **3/3 passed**, JavaScript syntax checks and `git diff --check` passed.
  Generated audio through a simulated proxy produced spectrum pixels in all
  three horizontal regions, centered at y=14 in the 28px canvas. Captured five
  themes plus compact, wide and mini layouts. Browser fixtures and simulated
  Tauri are not native WebView2/audio/tray proof.
- User authorized closing, rebuilding and reopening the desktop app. Previous
  executable backed up under `src-tauri/target/before-layout-update-20261023-164341/`.
  `npm run build` succeeded (optimized Windows executable and 2.92 MiB NSIS
  installer). Reopened the rebuilt executable in the normal desktop context;
  native screenshot verified the updated compact layout, six existing presets,
  and last station restored in STANDBY. Launching inside the restricted tool
  sandbox had failed with WebView2 HRESULT 0x800700AA; normal desktop launch
  succeeded without changing app code, profile or system configuration.
  Audible playback, native mini/tray behavior and user acceptance remain
  separate from this startup/layout check. Favorites/preset redesign, custom URLs,
  backup completion and similar-station suggestions remain later work.
  Committed 2026-10-24 as `655fffa` (own commit, user-approved).

### Round 8 — Phase 0: fixes + safety net (2026-10-24, targets v1.7.0)

First slice of the approved **Direction A** plan
(`docs/design/direction-a/`); scope was strictly the bug fixes — no layout
redesign, no preset changes, no Rust changes. User decisions applied: D9 =
PWR LED removed (NET stays); N1 fixed in Phase 0; docs regenerated.

- **B1/B2 contrast**: palettes repaired in `themes.js` per DESIGN-SPEC §5
  plus the extra pairs the new test forced (WALNUT faint/`text-dim`,
  BOOMBOX `text`/`title`/`text-dim`/`faint`/`playing-bg`, GAME KID
  `text-dim`/`faint`/`lcd-dim`/`primary-*`, FIELD/SUNSET/GAME KID `lcd-dim`).
  CRT values mirrored in `style.css :root`. New `tests/quality.spec.mjs`
  imports THEMES and asserts 16 text pairs ≥ 4.5:1 + 4 indicator pairs
  (`faint`, `active-bar`) ≥ 3:1 per skin; raising `faint` to 4.5 everywhere
  is deliberately left to the Phase 2 material pass.
- **B3 font floors**: 7 px → 8 px (tagline, `.p-num`, mini status row),
  `.p-x` VT323 14 → 15 px; quality spec walks every element's computed
  styles in full + mini windows (Press Start ≥ 8, VT323 ≥ 15).
- **B4/D9 PWR LED removed** (dead indicator): span out of `index.html`,
  `ledPower` out of `dom.js`, orphan `.led` rules out of `style.css`
  (`.power-led` stays — it styles the NET LED).
- **B5 emergency ids**: synthetic stable `stationuuid`
  (`emergency-soma-groove`, …) on all 10 EMERGENCY stations; favorites,
  history, active rows and backup import no longer collide. Test added.
- **B7 backup import**: now applies the backup's `theme` live (via
  `themes.js applyTheme`; service→themes edge added to the graph) and
  drives the volume slider's input event so `audio.js` applies volume
  live (service never touches audio directly).
- **B8 SCAN feedback**: `scan.js` dispatches `rr:status`
  (`SCANNING THE AIRWAVES...`) at start and `{restore:true}` in `finally`;
  `audio.js` owns the LCD status memo + the listener (module graph stays
  acyclic — scan still imports only api/state).
- **B10 hover**: `.btn:hover:not(:disabled) { filter: brightness(1.15) }`.
- **B11 favicon slot**: the 20 px `.row-logo` slot is always created;
  rows without a favicon keep the alignment.
- **N1 auto-play race fixed**: `proxy.js` keeps the init promise
  (`whenProxyReady()`); `audio.js` boot's AUTO-PLAY branch awaits it before
  tuning, so the first src is always the proxied URL with crossOrigin.
  tauri-sim test stubs a 400 ms-late `get_proxy_port` and asserts the
  first src is `127.0.0.1:<port>/stream?url=` + `crossOrigin=anonymous`.
- **B12 docs**: this section, ROADMAP reconciliation, `AGENTS.md` graph
  line, and `docs/*.png` regenerated via `gen/capture-themes.mjs`
  (2026-10-24, live API).
- Validation: `npm run test` **34/34**; `node --check` on every module.
  Native checks still owed by the user (N1 relaunch first — see
  IMPLEMENTATION-PLAN §3).

### Round 9 — Direction A Phase 1: faceplate, layout budget, stable presets (2026-10-24, targets v1.8.0)

Approved via PHASE-RULES §0.5 ("Phase 1 approved" = D2, D3, D4, D5, D6,
D7, D8, D14, D15 at their defaults). One commit; release exe rebuilt
afterwards on explicit user permission. No Rust changes.

- **Layout budget (D2, DESIGN-SPEC §2)**: one-row titlebar (compact SKIN
  button replaces the swatch row below 800 px; tagline wide-only), LCD with
  a permanent song line (#lcdSong) + 32/56 px bars, faceplate + P1–P8 strip
  stacked compact and side-by-side ≥800 px, filters folded behind a
  FILTER ▾ drawer (2×2 selects) with active-filter chips (compact only),
  inline 4-select header when wide, table-style wide rows
  (country/genre columns replace the sub line), SCAN + attribution + count
  in one list footer, one-row status bar. Measured: 430×660 list 261 px
  (6.1 rows of 44), 1280×720 list 315 px; drawer open ≈ 4.3 rows (spec).
- **Presets (D3/D4)**: `rr.presets` = exactly 8 slots (mini record or
  null), seeded once from the first 8 favorites (old array snapshotted in
  `rr.favbak`); favorites are APPEND-ONLY now (FAVES tab lists all 48);
  hearts never move slots. Store: right-click slot menu, 550 ms hold, or
  Shift+1–8; 1–8 tune slots; slots in backup v2.
- **Mini (D5)**: still 400×250; `◀ Pn · NAME ▶` seek row replaces the
  strip (←/→ and the ◀/▶ buttons step stored presets), 28 px mirrored bars
  now visible in mini.
- **Transport (D6)**: audio.js owns `#faceplate[data-state]`
  (standby/tuning/onair/nosignal) → CSS state lamp (fixed colors) + PLAY ⇄
  PAUSE icon swap + `RETRY` label at NO SIGNAL; MUTE latches with a red
  lamp. Pixel CSS icons (play/pause/stop/speaker-X) with labels that drop
  on narrow keys (D15).
- **Volume (D7, D14)**: segmented fader painted from `--vol` (set by
  audio.js) over the native range input; wheel on the fader adjusts; the
  readout uses text color (accent reserved for live/active).
- **Song line (D8)**: line 2 shows `♪ TITLE` permanently in compact/wide
  (VOL/MUTED transients ~1.5 s); mini keeps the 8 s title alternation.
- Tests: 34 → **36** (migration from old favorites; filter drawer + chip
  clear; budget/kb/service/visualizer tests updated for the new shell —
  layout changes were intentional per the approved spec).
- Validation: suite 36/36; headless probe of all three layouts against
  the DESIGN-SPEC §2 band table; screenshots eyeballed. Native pass still
  owed (see Phase 1 report).

### Round 10 — Direction A Phase 2: materials + skin refinement (2026-10-24, targets v1.9.0)

Approved via PHASE-RULES §0.5 ("Phase 2 approved" = D1, D10, D13 at
defaults). One commit; release exe rebuilt afterwards on explicit user
permission. No Rust changes.

- **D1 materials per skin**: `themes.js` entries gained `material`
  (mouldled|machined|piano) + 15 new palette keys (meter, pKey/pText,
  m*-machined metal, vfd*-VFD, lcd-err). `injectThemeStyles()` validates
  material + keys (throws); `applyTheme()` sets `body[data-material]`.
  - **Machined** (WALNUT, SUNSET): brushed-metal faceplate with corner
    screws, engraved flat keys, ROUND pilot lamps, thin slot fader with a
    light-pipe level, VFD glass LCD (WALNUT's cream LCD became a dark
    amber VFD — its display colors now live in lcd-*), vertical mesh,
    lit active tab, and an annunciator row (ON AIR · ♪ ICY · SLEEP ·
    PIN · LOW BW) lit from body classes (playing/has-song/sleep-on/
    pin-on/lowbw).
  - **Piano** (BOOMBOX, GAME KID): cassette-deck keys (ivory face, 3px
    black border, 3/3/9/9 radius, 7px hard shadow), PLAY LATCHES down
    while on air (D6), preset keys latch, VU-ladder fader (green→amber→
    red zones revealed up to the level), dot-matrix LCD with 4px accent
    outline + Press Start title (half size), speaker-grille dots in the
    titlebar. **D10**: piano costs +18px (keys 52px compact, 56 wide,
    30 mini) — accepted.
  - **Mouldled** (CRT, FIELD): the existing bevelled-plastic base look.
- **visualizer.js**: bar fill mode per material (solid / segmented 2-on-
  2-off / dotted narrower bars), re-read on `data-material` mutations.
- **Contrast raised to the full bar (§5)**: every `faint` pair now ≥4.5:1
  (retuned all six), new `lcd-err` key fixes the error-red-on-LCD word
  per skin (the old "SUNSET red ≈2.6:1" finding), machined/piano key
  label pairs added to the test. GG lcd-err darkened to pass 4.5 on its
  lighter LCD stop.
- Tests 36 → **38** (theme data validity + validation throws; six-skin
  parity: play/pause/stop/mute/Shift-store/1-tune per skin + piano key
  height). Screenshots of all three materials eyeballed against the
  designs/png/Skins.png intent.

### Round 11 — Direction A Phase 3: listening features (2026-10-24)

Approved via PHASE-RULES §0.5. The N2-conditional live-resume was SKIPPED
(no native confirmation reported — listed under Found, not fixed). Release
exe rebuilt afterwards on the user's explicit permission.

- **LOG tab**: `rr.songs` (state.js `addSong`, newest first, cap 50, records
  `{t, s, at}`) pushed from `audio.js applyTitle` on every arriving title;
  `renderLog()` lists ♪ title / station · HH:MM; clicking a row copies the
  bare title (clipboard) with a `COPIED ✓` status flash. No clear button
  (not in the phase scope — the 50-cap bounds it).
- **Media prev/next → presets**: `mediaSession` previoustrack/nexttrack
  handlers call `render.js stepPreset(±1)` (audio→render edge already
  existed), so keyboard/SMTC skip keys walk the stored slots.
- **Fixed a Phase 1 regression found here**: the Phase 1 stylesheet rewrite
  had accidentally dropped the `.tab` / `.tab.active` / `.tab-count` rules
  (tabs rendered as unstyled browser buttons since Phase 1). Restored per
  DESIGN-SPEC; compact FILTER toggle became the spec's bare ▾ (label
  removed at compact sizes) so four tabs + search fit at 430 px.
- Tests 38 → **40** (LOG tape + copy + 50-cap; media handlers registered and
  stepping presets; tauri-sim asserts the polled title lands on the tape).

### Round 12 — Direction A Phase 4: B2 wide layout (2026-10-24, final planned phase)

Approved via PHASE-RULES §0.5 (D11). CSS-only: at **≥900 px** the body
becomes a grid — full-width LCD on top, then a 360 px left column
(faceplate in COLUMN layout: PLAY/STOP/MUTE stacked + full-width fader;
presets as a 4×2 grid; **TAPE LOG** aside listing the newest six songs,
click to copy) beside the browse panel (tabs/search/selects/table) on the
right → ~9 visible rows at 1280×720 (spec target 8.2). 800–899 keeps the
Phase 1 row layout; compact and mini unchanged. Piano keys keep a taller
profile in the column (46 px). Tests 40 → **41** (B2 geometry + tape fill;
wide key-height assertion updated to the spec's 42 px column keys — the
Phase 1 test expected 44 px row keys). Visual check via 1280 screenshot:
columns clean, no overlaps. Phase 4 closes the Direction A plan.

### Round 13 — Post-release: D9 custom stations + RETRY relocation + native pass (2026-10-24, v2.0.0 line)

Triggered by the user wanting Monster RX 93.1 (its radio-browser entry is
an empty-URL husk; its real stream is deliberately unlisted). **D9 ADD
STATION**: SERVICE panel button opens a name+URL overlay (`#addPanel`);
validated records carry a synthetic `custom-…` uuid and ride the normal
favorites pipeline (FAVES, preset slots, backup/M3U, rr:play). Duplicate
URL / non-http rejected with an inline hint. **RETRY relocation**: the
filter-retry button (previously under the wide-mode dropdowns) moved into
the status bar beside `NET: OFFLINE` — label `RETRY`, hidden until the
database is unreachable. Tests 41 → **43**. Exe rebuilt twice on explicit
"build" (final: 2026-10-24 19:30, v2.0.0). **User native pass PASSED
2026-10-24 ("all clean")** — covers N1 auto-play relaunch, N2 long-pause
resume (clean → the skipped live-resume stays skipped), N3/N4 and the
per-phase checks, plus D9 (Monster RX added as a CUSTOM favorite) and B2.
Direction A and the v2.0.0 line are DONE; only the optional backlog
remains (§8).

## 4. Architecture map

```
Frontend (app/, ES modules — graph must stay acyclic)
  main      boot order + keyboard shortcuts
  dom       THE id→element map + NET LED + clock (with sleep override)
  api       radio-browser fetch: mirror failover + 8 s timeout + EMERGENCY
            (emergency entries carry synthetic stationuuids)
  state     localStorage (rr.*) + store/search state + uuidOf/isFav/mini
  audio     the single <audio>, transport state machine, LCD status/marquee
            (+ rr:status listener for transient statuses such as SCAN)
  proxy     proxiedUrl() + whenProxyReady() + tray tooltip + title polling
  visualizer  WebAudio spectrum bars (fail-safe, theme-reactive)
  render    rows/presets/history/tabs + right-click menu (textContent only!)
  search    query building, latest-query-wins, filter dropdowns
  scan      SCAN roulette (+ rr:status busy feedback)
  sleep     SLEEP timer
  sfx       interface blips + tuning static (own WebAudio graph, fail-silent)
  service   SERVICE panel (toggles, data estimate, backup; imports themes)
  themes    ALL palettes as data → generates CSS at boot
  bridge    Tauri IPC: 500 ms poll loop (tray actions, mini state)
  tz        countrycode → primary IANA zone (station local time)

Rust (src-tauri/src/)
  main.rs   tray (+animated EQ icon), close-to-tray, mini geometry
            (+maximize lock), single instance, opener plugin, polling
            commands, frameless window ops (min/max/close/always-on-top)
  proxy.rs  loopback stream relay: ICY parsing + CORS for WebAudio

Key event (DOM): 'rr:play' {detail: station} — render→audio playback requests;
'rr:status' {text,kind} | {restore:true} — transient LCD status (SCAN, Pn SET).
Key rule: Tauri events are best-effort; polls are authoritative.
```

Audio path under Tauri: `<audio>` → `http://127.0.0.1:<ephemeral>/stream?url=…`
→ proxy → station. The proxy's CORS header is what lets the AnalyserNode see
the audio; break that coupling (e.g. drop `crossOrigin`) and the visualizer
goes silent while playback continues.

## 5. Verification

- `npm run test` — browser specs: boot/render, paging, search, presets, transport
  state machine, history, themes, bitrate, visualizer visibility, right-click
  menu (real clipboard), sleep cycle + custom minutes, emergency fallback +
  stable emergency ids, EQ playing-glyph, SCAN + R, M/1–8 shortcuts,
  resume/forget on launch, dead-stream retry + give-up (stubbed `play()`),
  sleep fade, plus **quality.spec.mjs** (palette contrast pairs + font floors
  in full and mini windows) and **tauri-sim.spec.mjs** which runs the real
  frontend with a stubbed `__TAURI__` and a fake proxy serving a real WAV
  tone — asserts proxied src, crossOrigin, polled title on LCD, tooltip, lit
  canvas pixels, and the AUTO-PLAY boot path waiting for the proxy port.
- `cd src-tauri && cargo clippy` — must be clean.
- Rust proxy can be validated live: launch exe → `netstat -ano | findstr <pid>`
  → `curl -D - "http://127.0.0.1:<port>/stream?url=<encoded>"`.
- **Human-only checks** (no automation possible): audio output, tray menu,
  mini window feel, media keys. The user has verified: layout rounds, mini
  restore, bars working, single-instance, v1.4.0 sleep + right-click menu.
  Current local Round 7 work still needs native acceptance after rebuilding.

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
npm test          # Playwright suite (boots app/ via tests/server.mjs)
npm run build     # release exe + NSIS installer  (close the app first!)
node gen/capture-themes.mjs   # regenerate docs/theme-*.png (server must run)
```

Gotchas learned the hard way:
- `npm run build` can fail with `os error 5` if the exe is running. Let the
  user close their listening session before replacing its binary.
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
2. Accessible favorites beyond eight and stable/reorderable preset slots.
3. Custom station URLs, complete backup restore, similar-station recovery.
4. Optional larger ideas remain in ROADMAP.md. Resume and optional auto-play
   already exist; do not reimplement them from an outdated backlog.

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
67b898a v1.5.0: feel + native + service batches         ← tag v1.5.0
46e216e v1.6.0: wide-window redesign (B2)               ← tag v1.6.0
7e116f9 revert centered-chassis redesign; back to v1.5.0 source
655fffa Round 7: full-width visualizer + compact usability
9da6f61 Phase 0: contrast/legibility/ids/scan/hover/favicon-slot/
        auto-play-race fixes + PWR removal
cb449ef Phase 1: faceplate + layout budget + stable preset slots/FAVES
0098d78 Phase 2: materials per skin + full-bar contrast
8d7ea31 Phase 3: LOG tab + media preset keys (N2 live-resume skipped)
2f6eaf2 Phase 4: B2 wide layout — closes the Direction A plan
0b57c5a docs: Direction A design package + AGENTS notice + README
c026c5b docs: regenerate theme screenshots
7ad7381 v2.0.0: Direction A release commit               ← tag v2.0.0
b39c90e D9: ADD STATION — custom favorites by stream URL
3740823 RETRY FILTERS → status bar beside NET
(this)  docs: native pass passed — Direction A/v2.0.0 closed
```

## 2026-11-22 — Skin evolution (revision 3) implemented, uncommitted

All five device skins (DECK, PLATTER, RACK, FLIP, TIMBER) over a new engine
layer; CLASSIC (six themes) unchanged and default. Nothing committed. Start
at `docs/design/skin-evolution/README.md` → `STATUS.md` (log + handoff) →
`CURRENT-STATE.md`. Native acceptance pending: `milestones/M1-CHECKLIST.md`,
`milestones/M2-CHECKLIST.md`.
