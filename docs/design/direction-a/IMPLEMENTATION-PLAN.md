# Direction A — implementation plan

**Not authorized yet.** Each phase needs explicit user approval (see
[DECISIONS.md](DECISIONS.md)). Follow `AGENTS.md` invariants throughout.
Run `npm run test` after every frontend change; run `cd src-tauri && cargo
clippy && cargo build` only if Rust changes (none planned) and only when the
user allows builds. Never build while the user's app is running.

## 1. Findings, separated

### 1.1 Confirmed bugs (observed in the running frontend or proven by code)

| # | Bug | Evidence |
|---|---|---|
| B1 | WALNUT playing row unreadable: `active-bar` on `row-active-bg` = **1.45:1** | measured + screenshot |
| B2 | Contrast failures: SUNSET `text-dim`/`panel` 2.6:1, `faint`/`panel` 1.38:1; FIELD `faint` 1.89:1; LCD status line (`lcd-dim` on LCD) 2.7–3.5:1 in all skins; GAME KID PLAY label 2.79:1 | computed from `themes.js` |
| B3 | 8 px font-floor violations: `.logo-text p` 7 px, `body.mini .lcd-statusrow` 7 px, `.preset .p-num` 7 px | `style.css` |
| B4 | PWR LED (`#ledPower`) is never lit by any code | grep: only referenced in `dom.js` |
| B5 | Emergency stations (`api.js EMERGENCY`) have no `stationuuid` → `uuidOf` = '' → favorites/history/active-row collisions; import drops them | code |
| B6 | Presets: `toggleFavorite` uses `unshift`, so P1–P8 and keys 1–8 shift when a favorite is added; favorites 9–48 unreachable in the UI | `state.js`, `render.js renderPresets` |
| B7 | Backup import ignores `theme` and does not apply `volume` live | `service.js importBackup` |
| B8 | SCAN gives no busy/working feedback (fetch can take 8 s+) | `scan.js` |
| B9 | Mini has no way to change station (except 1–8 keys) and 62 px unused | measured |
| B10 | No hover state on chassis `.btn` keys | `style.css` |
| B11 | Rows without a favicon have no logo slot → names misalign | `render.js stationRow` |
| B12 | Docs stale: `docs/*.png` (Oct 13) predate v1.5.0; HANDOFF §4 module map lacks sfx/service/tz/scan; ROADMAP checkboxes inconsistent; tag `v1.6.0` points to the reverted chassis build while package version is 1.5.0 | repo |

### 1.2 Unverified concerns (need native checks)

| # | Concern | How to check |
|---|---|---|
| N1 | **AUTO-PLAY race**: `main.js` calls async `initProxy()` without awaiting, then `initAudio()` → `playStation(last)` while `proxyPort` is 0 → direct URL, no `crossOrigin`. Likely: no song titles, no bars, and possibly **silent audio** once the visualizer wraps the element (CORS-tainted MediaElementSource). No test covers it. | Enable AUTO-PLAY in SERVICE, quit, relaunch the real app: is it audible? do bars and titles appear? |
| N2 | Live-stream resume after a long pause plays stale buffered audio or stalls | Pause 2+ minutes, press PLAY |
| N3 | Visualizer `requestAnimationFrame` loop keeps running while hidden (mini/tray) | Task Manager CPU while minimized/mini |
| N4 | Press Start 2P at 8 px in WebView2 legibility | visual check |
| N5 | Mini/restore, tray menu, PIN, close-to-tray, media keys after the layout change | manual pass (AGENTS.md) |

### 1.3 Optional features / design preferences (need approval)

Faceplate redesign; preset strip + FAVES + slots; LOG tab; materials per
skin; B2 wide layout; mini seek row and mini bars; PWR LED meaning; piano
latching; new skins; rotary knob option.

## 2. Phases

Versions: tags v1.2.0–v1.6.0 exist and must be preserved. Proposed next
unused version **v1.7.0** (v1.6.0 remains the record of the reverted chassis).

### Phase 0 — Fixes and safety net → v1.7.0 (≈1.5 days)

Scope: B1–B5, B7, B8, B10, B11 (B6/B9 are solved by Phase 1), fix N1 if
confirmed (await `initProxy()` before the auto-play branch, or make
`playStation` re-tune once the port arrives), docs B12.

Files: `app/js/themes.js` + mirror CRT values in `app/style.css :root`;
`app/style.css`; `app/js/api.js` (synthetic stable ids like `emergency-soma-groove`);
`app/js/main.js` (boot order); `app/js/service.js`; `app/js/scan.js` (LCD
"SCANNING..." via an exported status helper from audio.js or a DOM event —
keep the module graph acyclic: scan → {api,state} today, so dispatch a DOM
event `rr:status` that audio.js listens to); `app/js/render.js` (favicon slot
always present); `HANDOFF.md`, `ROADMAP.md`, `docs/*.png` via
`gen/capture-themes.mjs`.

Tests to add (tests/smoke.spec.mjs, tauri-sim.spec.mjs):
- contrast test: import `THEMES`, assert listed text pairs ≥ 4.5:1 (and
  indicator pairs ≥ 3:1) for every skin;
- font-floor test: no visible Press Start text < 8 px, no VT323 < 15 px;
- tauri-sim: with `rr.autoplay=true` and `rr.last` set, first `src` is the
  proxied URL and `crossOrigin` is `anonymous`;
- emergency fallback: favoriting two emergency stations keeps both.

Acceptance: all tests pass; N1 checked natively; no layout change yet.

### Phase 1 — Faceplate + layout budget + stable presets → v1.8.0 (≈3–4 days)

Do transport and layout together; the budget only works as a whole.

Changes:
- `app/index.html`: one-row titlebar (SKIN button at compact), faceplate
  section, preset strip container, browse header with filter toggle, filter
  drawer, list footer with SCAN/MORE/credit, one-row status bar, mini seek row.
  **Keep existing ids** (`btnPlay`, `btnStop`, `btnMute`, `vol`, `volPct`,
  `list`, `hits`, `btnMore`, `btnScan`, `searchInput`, `sel*`, `btnSleep`,
  `btnMini`, `btnPin`, `btnService`, …). New ids go into `dom.js el{}` in
  the same commit (AGENTS invariant 5).
- `app/style.css`: budgets from DESIGN-SPEC §2; breakpoints 800 (wide);
  mini rules; fader painted from `--vol`; lamps from `data-state`.
- `app/js/audio.js`: single owner of a `data-state` attribute on the
  faceplate (standby|tuning|onair|nosignal) set inside `setStatus`/
  `syncTransport`; `--vol` CSS var in `setVolume`; LCD line-2 transient
  messages (`VOL 62`, `MUTED`); song line no longer alternates except in mini;
  wheel handler on the fader.
- `app/js/state.js`: new LS key **`rr.presets`** (array of 8: mini record or
  null). Migration on first load when the key is absent: first 8 of
  `rr.favorites` in their current order. Favorites become an append-only
  list (new favorites at the end) — confirm with user (DECISIONS D4).
- `app/js/render.js`: render preset strip (and mini seek label); FAVES tab
  lists all favorites; storing a slot: right-click/long-press on a preset key
  and Shift+1–8 (if approved). Keep `textContent` for all user content.
- `app/js/main.js`: 1–8 tune slots; Shift+1–8 store (if approved); ←/→ step
  presets **only when `body.mini`**; existing ↑/↓ contextual behavior
  unchanged.
- `app/js/search.js`: filter toggle + chip row (active filters with ✕).
- `app/js/service.js`: backup includes `presets` (version 2); import accepts v1 and v2.
- Rust: none. Mini stays 400×250.

Acceptance:
- 430×660: list height ≥ 260 px (≥ 5.9 rows of 44); 1280×720: ≥ 300 px;
  400×250 mini: every control inside the window, seek row visible.
- Keys ≥ 40 px tall (mini ≥ 30); fader ≥ 150 px wide at 430.
- Adding/removing a favorite never changes P1–P8.
- Screenshot all 6 skins at 430×660, 1280×720 and mini; compare with
  `designs/png/T1*`.
- Existing Round 7 layout tests updated (they assert today's footer order and
  positions); `npm run test` green.
- Native pass: play/pause/stop, mute, volume wheel, mini + RESTORE, tray,
  close-to-tray, PIN, F2 skins.

Risks: test churn; id contract; Press Start metrics at 8 px; favorites
migration (back up `rr.favorites` before migrating — keep the old array).

### Phase 2 — Materials and skin refinement → v1.9.0 (≈3–5 days)

- `themes.js`: each THEMES entry gains `material` (`moulded|machined|piano`)
  plus the new palette keys for that material; `injectThemeStyles()` also
  sets `body[data-material]` and validates material + keys (throw on missing,
  like today). AGENTS invariant 4 must be updated: "add a skin = one entry
  (palette + material)".
- `style.css`: one rule block per material (not per skin).
- `visualizer.js`: bar fill mode per material (solid / segmented rows /
  dotted), read from `body.dataset.material` on the existing theme
  MutationObserver; keep fail-safe and full-width mirrored geometry.
- Order: WALNUT → SUNSET → CRT → FIELD → BOOMBOX → GAME KID.
- Piano deck height delta handled with CSS variables (faceplate/presets heights).

Acceptance: contrast test passes for every skin; theme validation throws
for a missing key; per-skin parity checklist (play, pause, stop, mute,
volume, presets, sleep, shortcuts, mini) passes; screenshot grid matches
`designs/png/Skins.png` intent.

### Phase 3 — Listening features (later, medium)

LOG tab (`rr.songs`, last 50 titles with station + time, click to copy;
pushed from audio.js `applyTitle`); media session `previoustrack/nexttrack`
→ preset seek; reconnect live if paused > ~30 s (only if N2 confirms).

### Phase 4 — Optional B2 wide layout (2–3 days)

CSS grid at ≥ 900 px per DESIGN-SPEC §7; faceplate `column` layout; presets
4×2; TAPE LOG slot. Visualizer already re-measures on resize.

## 3. Native check list (user runs these)

N1–N5 above, plus after each phase: audible playback, tray Play/Pause
(≤500 ms poll), mini ↔ restore geometry, single instance, media keys.

## 4. Do not

Introduce frameworks/bundlers/npm runtime deps; use `innerHTML` for user
content; import audio.js from render.js; add must-work behavior on Tauri
events alone; write ad-hoc localStorage keys (add to `state.js LS`); move or
retag existing release tags; commit/push without being asked.
