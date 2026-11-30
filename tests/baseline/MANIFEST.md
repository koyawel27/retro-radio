# CLASSIC pixel baselines — manifest (T0.1)

Deterministic screenshots of the current UI ("CLASSIC"), captured from the
**unmodified source at commit `38c5510`**. They exist to prove "CLASSIC did
not change" (PLAN.md §4). Comparison is **zero differing pixels**.

## The rule

**Regenerate only from untouched source at commit `38c5510`, never from a
modified working tree.** If the browser version or the machine changes,
export `38c5510` with `git archive` into a scratch folder, copy
`tests/baseline/` (without the PNGs) into it and regenerate there. A
difference is a regression to fix in the code — never raise a threshold, add
a mask, or re-capture to make it pass.

## Recorded environment

| Item | Value |
|---|---|
| Source commit | `38c5510` (working tree clean under `app/`, `src-tauri/`, `tests/*.mjs`) |
| Captured | 2026-11-16 |
| @playwright/test / playwright-core | 1.64.0 |
| Browser | Playwright bundled Chromium **156.0.8078.4** (revision 1248, `chromium-headless-shell`), headless |
| Launch flags | Playwright defaults + `--disable-partial-raster` (see below) |
| OS | Windows 11 Pro 10.0.22621, x64 (snapshot suffix `-win32`) |
| Node | v24.19.0 |
| Config | `tests/playwright.config.mjs` (unchanged; `testDir: '.'` picks this folder up, 1 worker) |
| Server | `tests/server.mjs` static server on `http://127.0.0.1:8931` |

The set is **not portable**: font rasterisation differs between machines and
browser builds. Compare only on this environment.

### Why `--disable-partial-raster`

With default flags, identical loads gave 1–31 pixels differing by 1–3 colour
levels on anti-aliased rounded corners in roughly 1 of 7 captures. Chromium's
partial raster repaints only the invalidated rectangle of a tile, so those
edge pixels depend on the invalidation history (frame timing during boot),
not only on the final DOM. Measured on `crt` at 430×660 and 1280×720:
default flags, `--disable-gpu`, `--disable-gpu-rasterization` and
`--disable-skia-runtime-opts` all produced 2–3 distinct images; with
`--disable-partial-raster` 40 of 40 loads were identical. The flag is set in
`helpers.mjs` (`LAUNCH`) and applies to this spec only.

## Viewports

| Name | Size | Notes |
|---|---|---|
| compact | 430×660 | |
| wide | 1280×720 | |
| mini | 400×250 | booted at 430×660, then `body.mini` added the way `quality.spec.mjs` does (plus the `RESTORE` label `bridge.js` would set), then resized to 400×250 |

All with `deviceScaleFactor: 1`, `colorScheme: 'dark'`, `timezoneId: 'UTC'`,
`locale: 'en-US'`, no reduced-motion emulation.

## Pinned inputs

| Source of variation | Pin |
|---|---|
| Wall clock | `page.clock.setFixedTime` **before navigation** at the fixed instant **`2026-03-14T09:26:53.000Z`** — `Date` is frozen (LCD clock `09:26:53`, station local time `18:26` for JP, log times), timers keep running so boot, the 1.5 s `VOL 62` transient, the warm-up and the retry backoff still complete |
| Station data | `page.route('**/*')`: radio-browser answered from `fixture.mjs` (30 stations, 6 countries, 4 tags); only `127.0.0.1:8931` reaches the network |
| Station logos | every image request answered with one fixed SVG; stations without `favicon` keep the empty slot |
| Stored state | `localStorage` seeded by init script: 7 favourites (one custom, one off-list), 8 presets with **P6 empty**, 5 history rows, 7 `rr.songs` with fixed `at`, `rr.volume` 62, `rr.theme` = theme under test, `rr.konami` true, `rr.sfx` false, `rr.autoplay`/`rr.datasaver` false, `rr.last` = browse row 02 |
| Randomness | `Math.random` replaced by mulberry32, seed `0x52543330` |
| Animations | `animations: 'disabled'` + `capture.css` (injected by the test, not part of `app/`): all animations/transitions off, CRT flicker parked at its 0 % keyframe (opacity 0.55), marquee parked at `translateX(0)`; `caret: 'hide'` |
| Visualizer | plain-browser path (no proxy): flat baseline; on air via the audio stub (silence) |
| Fonts / settle | `document.fonts.ready`; list rendered; no `static`/`warmup`/`trans` class; visible logos decoded; pointer parked at (1,1); two animation frames; Playwright then requires two identical consecutive frames |

## The set — 84 images (+ 12 since Phase 2, see below)

Per theme (`crt`, `walnut`, `field`, `sunset`, `boombox`, `gg`) — 14 images:

| Image | Viewport |
|---|---|
| `<theme>-main-430x660-standby`, `-onair` | compact |
| `<theme>-main-1280x720-standby`, `-onair` | wide |
| `<theme>-main-mini-400x250-standby`, `-onair` | mini |
| `<theme>-faves-430x660` | compact |
| `<theme>-history-430x660` | compact |
| `<theme>-log-430x660` | compact |
| `<theme>-filters-430x660` (drawer open) | compact |
| `<theme>-stationmenu-430x660` (right-click row 01) | compact |
| `<theme>-service-430x660` | compact |
| `<theme>-sleep-430x660` (right-click SLEEP) | compact |
| `<theme>-nosignal-430x660` (dead-stream stub, after 3 retries) | compact |

36 main-view images + 48 compact-view images = **84**, stored in
`classic.spec.mjs-snapshots/` as `<name>-win32.png`.

"standby" = the resumed station (`rr.last`) is loaded and the LCD reads
`STANDBY`; "on air" = PLAY pressed, audio stub playing, LCD reads `ON AIR`.

## How to run

```bash
# compare (must pass with zero diff)
npx playwright test --config tests/playwright.config.mjs tests/baseline

# regenerate — ONLY from untouched 38c5510 (see The rule)
npx playwright test --config tests/playwright.config.mjs tests/baseline --update-snapshots
```

`npm run test` also runs this spec (the config's `testDir` is `tests/`).
Accepted only after three consecutive compare runs with zero difference.

## Files

- `classic.spec.mjs` — the 24 tests (4 per theme)
- `helpers.mjs` — pinning: network mock, clock, seeded random, stubs, settle
- `fixture.mjs` — the one fixed data set (API answers + localStorage seed)
- `capture.css` — capture-only stylesheet
- `classic.spec.mjs-snapshots/` — the 84 PNGs


## Intentional change (Phase 2, T2.3) — DEVICE row in the SERVICE panel

The six `<theme>-service-430x660` images moved byte-identical to
`intentional/before/`. They are replaced by two assertions per theme:
`<theme>-service-430x660-above-device-row` (the panel region above the new
row, which must still match the original pixel for pixel) and
`service-panel-device-row-<theme>` (the full new panel). See
`intentional/CHANGE-RECORD.md`. The other 78 images are unchanged.
`service-panel-device-row-*` lists the registered skins, so it is
regenerated (only those six) each time a skin is registered.


## Intentional change (2026-11-27) — CLASSIC polish requested by the user

The user explicitly asked to polish CLASSIC (lighter 2 px outlines, spacing
system, per-size layout, plus 8 bug fixes; see docs/design/skin-evolution/
STATUS.md "Session 6"). All CLASSIC images were re-captured from the polished
source after orchestrator review. Before/after sheets for every theme × size:
.checkpoints/CLASSIC-POLISH/compare-<theme>-<size>.png. From now on the rule
"regenerate only from untouched source" means: from the reviewed, accepted
CLASSIC source — never to absorb an unreviewed difference.


## Intentional change (2026-11-28) — five new CLASSIC themes

User asked for more CLASSIC themes. Added AMBER (moulded), SILVER (piano),
MINT (piano), NEON (piano), SLATE (machined) to `themes.js` and to
`helpers.mjs THEMES` (now 11). New: 14 images + `service-panel-device-row-*`
per new theme. Changed: only the 12 `<old theme>-main-1280x720-*` images —
the wide header shows one swatch per theme (6 → 11); the diff of every one
was confined to the swatch row (checked). All other 72 + 6 images of the
original six themes matched with zero difference before regeneration.
Originals: .checkpoints/classic-themes-11/before-wide/. The header still
fits at 800 px (swatch row ends at x=772, no horizontal scroll).
