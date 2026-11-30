# STATUS — skin-evolution implementation log

Authorised 2026-11-16 (revision 3, defaults §7a incl. E4). No commits,
pushes, tags, builds, dev runs, dependency or proxy changes. Orchestrator:
Fable. Checkpoints: `.checkpoints/<task>/` (local, git-excluded).

## Starting state

- HEAD `38c5510`, tree clean apart from this untracked folder.
- `npm run test` on untouched source: **43 tests** (the plan documents said
  46 — that was a count of `test(` occurrences; the real number is 43).
  Result: 42 passed, 1 failed — `smoke.spec.mjs:266 sleep button cycles…`
  failed in `boot()` (list did not render within 5 s under load). Re-run
  alone: passes. **Pre-existing timing flake, not caused by this work.**
  Rule adopted: a failure counts against a gate only if it reproduces on a
  re-run of that test alone.

## Log

| Task | State | Evidence | Checkpoint |
|---|---|---|---|
| T0.1 Deterministic CLASSIC baselines | DONE | `tests/baseline/**`: 24 tests, 84 images (36 main + 48 panels/tabs/NO SIGNAL), zero-pixel tolerance. Subagent: 3 consecutive clean runs; orchestrator re-run: 24 passed. Baseline spec launches Chromium with `--disable-partial-raster` (edge anti-aliasing otherwise depended on frame timing); recorded in MANIFEST.md. Only `tests/baseline/` created. | `.checkpoints/T0.1` |

### Found, not fixed (CLASSIC, from T0.1 — out of scope, CLASSIC is frozen)
- GAME KID: preset names nearly invisible (`.p-name` vs `.pkey` background); P1–P8 tags, STANDBY and volume readout low contrast.
- BOOMBOX mini: MUTE label overlaps its icon/lamp; seek glyphs clipped.
- Wide footer shows a stray `·` after `STATION DATA:`.
- Compact browse: last visible row cut by the list footer at 430×660.
- Marquee is not re-measured on resize or on entering mini.
- LOG rows with an empty station name show only a time; no date.
| T0.2 Content fixtures | DONE | `tests/fixtures/content/**` (index.mjs, README.md, selfcheck.mjs). Orchestrator re-ran selfcheck: "23 named stations, 334 unique ids, 12 songs, 7 sets (+5 extreme variants)". Muted and sleep-480 are runtime states driven by tests, not data. `mini()` is copied from state.js (must track it). | with Phase 0 gate |
| T0.5 Proxy validation V1 | DONE (report only) | `validation/PROXY.md`. Test module appended to `proxy.rs` (one hunk, additions only, behaviour unchanged). Orchestrator re-run: `cargo test --offline` 7 passed; `cargo clippy --offline --tests` clean. Confirmed at code level: guard bypassable (`localhost.`, 127/8, redirects), private ranges open, all replies CORS-readable. **Browser reachability not tested** — X13 stays open; no fix applied. | with Phase 0 gate |
| T0.3 R1 49th favourite | DONE — reproduced, fixed | Pre-fix failure captured (`fixes.spec.mjs:122` expected false, received true). Fix inside `toggleFavorite` only: refuse at the cap, return false. Heart UI already honest (redraws from `isFav`). | P0-gate |
| T0.4 R2 stall stays TUNING | DONE — reproduced, fixed | Pre-fix failures captured (`fixes.spec.mjs:170`, `:184` stayed "TUNING..."). `onStall()` arms the 15 s watchdog on `waiting`/`stalled`; on expiry, no progress → existing retry path, progress → ON AIR. Retry counts/strings/STOP unchanged. Orchestrator reviewed diff. | P0-gate |

**Phase 0 gate — GREEN** (2026-11-17): `npm run test` **74 passed** (43 original, unedited · 24 CLASSIC baselines, zero diff · 7 new fix tests); `cargo test --offline` 7 passed; `cargo clippy --tests` clean; `git diff --check` clean. Checkpoint `.checkpoints/P0-gate`. → Phase 1 starts.

### Found, not fixed (from T0.3)
- `service.js` ADD STATION ignores `toggleFavorite`'s return value: at 48 favourites it still shows "ADDED ✓".
- Hearting at the cap is honest but silent (no "FAVES FULL" message).
| T1.1 Engine state snapshot | DONE | `app/js/engine/snapshot.js` (`getState`, `publish`, `subscribe`, `refreshPresets`, `stationOf`) + `tests/engine-state.spec.mjs` (12). Additive only: 0 removed lines in search/sleep/bridge/dom/service; no removed lines added to audio.js since P0. Subagent: full suite 86 passed. Orchestrator: engine-state + baseline 36 passed. `notice` clears when the transport sets a new status (matches what the LCD shows) — orchestrator's call. Stale-preset gap after store/clear noted for T1.6. | `.checkpoints/T1.1` |
| T1.2+T1.7 Transport + analyser | DONE | `engine/player.js`, `engine/analyser.js`, `skins/classic/lcd.js`, `skins/classic/bars.js`; `audio.js`/`visualizer.js` are shims with identical exports. `tests/engine-player.spec.mjs` (6). Deviations (accepted, edge cases): online-retry now follows the engine transport, not the LCD CSS class; analyser starts without requiring the canvas. | `.checkpoints/T1.2-T1.4` |
| T1.3 Sleep + SFX | DONE | `engine/sleep.js`, `skins/classic/sleep.js`; `sleep.js` shim; SFX gate reads engine sleep state; `[data-sfx]` opt-in for future skins. `tests/engine-sleep.spec.mjs` (3). Orchestrator changed its import from `../audio.js` to `./player.js` (engine → engine). | `.checkpoints/T1.2-T1.4` |
| T1.4 SERVICE | DONE | `engine/library.js`, `skins/classic/service.js`; `service.js` shim. Backup v2 byte-identical to a string recorded from the pre-split code. Import sets volume via `setVolume`, not a fake DOM event; presets import refreshes the snapshot. `tests/engine-library.spec.mjs` (7). | `.checkpoints/T1.2-T1.4` |

**Integration T1.2–T1.4 — GREEN**: `npm run test` **102 passed** (43 original unedited · 24 baselines zero diff · 35 new). Engine purity grep: comments only. Note: parallel Playwright runs share port 8931 and can kill each other's server — subagent runs in parallel now report `ERR_CONNECTION_REFUSED` as environmental; only quiet-point full runs count.
| T1.5+T1.6 Search, lists, presets | DONE | `engine/search.js`, `engine/presets.js`, `ui/stationlist.js` (shared widget, rows + grid), `skins/classic/rows.js`, `skins/classic/searchbar.js`; `render.js`/`search.js` shims with identical exports; temporary preset stepper retired. Snapshot presets now update immediately on store/clear. `tests/engine-search.spec.mjs` (8). Orchestrator full run: **110 passed**. Edge-case deviation (accepted): `hasMore` rule now mirrors the MORE button exactly (`!(len < 30)`). | `.checkpoints/T1.5-T1.6` |
| T1.8 Window, keys, boot | DONE | `engine/window.js` (Tauri IPC, polls, mini from return value), `engine/keys.js` (one keyboard map, context + actions injected), `skins/classic/chrome.js`; `bridge.js` shim; `main.js` same init order. `tests/engine-window.spec.mjs` (5), `tests/engine-graph.spec.mjs` (2 — the engine-purity gate, proven against 12 planted violations in a temp copy). Orchestrator full run: **117 passed**; `index.html`, `style.css`, original tests: no diff. | `.checkpoints/T1.8` |

### Found, not fixed (from T1.8)
- Keys 1–8 test `e.key >= '1'`; on a US layout Shift+1 yields `e.key === '!'`, so **Shift+n store may not fire natively** (Playwright sends '1'). Pre-existing; behaviour kept. Added to the M1 native checklist.

### Phase 1 gate review (independent, read-only reviewer)
- No blockers. Invariants 2, 3, 7, 9, 10, 11, 12 checked; no duplicate timers, rAF loops or observers; boot order unchanged.
- **Fixed:** a stall watchdog armed before a user pause could fire after resume and re-tune a still-rebuffering stream within ~1–3 s. Fix: `clearWatchdog()` in the user-pause paths (`togglePlay` pause branch, `pausePlayback`) — NOT in the `pause` event, which also fires on a station change. New test proven to fail without the fix (`SIGNAL LOST — RETRY 1/3` at 15.5 s) and pass with it.
- **Not fixed (needs the user — visible CLASSIC change):** ADD STATION at 48 favourites closes and shows "ADDED ✓" though nothing is stored (pre-existing; R1 made `toggleFavorite` honest but the panel ignores it). Proposed: show "FAVORITES FULL" instead.
- Accepted: online-retry follows the engine transport (harmless, arguably more correct).

**Phase 1 gate — GREEN** (2026-11-17): `npm run test` **118 passed** (43 original unedited · 24 CLASSIC baselines zero diff · 51 new); engine-graph gate test passes; `index.html`, `style.css`, original tests: no diff; `git diff --check` clean. Checkpoint `.checkpoints/P1-gate`. → Phase 2 starts.

Environment: a shared `tests/server.mjs` now runs in the background on 8931 so parallel Playwright runs reuse it instead of stopping each other's server.
| T2.1 Window profiles (Rust + JS) | DONE (native unverified) | `main.rs`: `set_window_profile`, `get_window_geometry`, `set_window_height_delta`; profile default = CLASSIC numbers; mini uses profile; width-only resize via min/max width pin. No serde dependency → JSON parsed/serialised by hand. `tauri.conf.json` min 360×520 → 200×28, CLASSIC min re-applied at startup. `engine/window.js` adds `applyProfile/getGeometry/growHeight/CLASSIC_PROFILE`. Orchestrator: `cargo test` 13 passed, `clippy --all-targets` clean, proxy.rs unchanged since P0. 8 items need the real window → M1 checklist. | at Phase 2 integration |
| T2.2 Skin host | DONE | `skinhost.js` (transaction, latest-wins, queueing, failure table, boot marker, rAF loop, `rr-still`, `window.__rrSkins`), `skins/registry.js`, `index.html` +1 element (`#skinRoot`), `state.js` +4 LS keys, `main.js` calls `initSkins()` last, `engine/keys.js` Ctrl+Shift+F2 → CLASSIC. `tests/skin-host.spec.mjs` 19 tests covering every ARCHITECTURE §6.3 row with fixture skins. Subagent: 82/82 incl. baselines. Choices accepted: boot marker also resets `rr.skin` to classic (prevents a crash loop). Tauri-sim continuity (no 2nd `/stream`) → T2.4 skin kit. | at Phase 2 integration |
| T2.3 Shared widgets + DEVICE row | DONE | `ui/panels.js` (openService/openSleep/openPicker/stationMenu/closePanels), `ui/knob.js` (role=slider, drag/wheel/keys), `ui/color.js` (16 sleeve colours, all ≥ 4.63:1), `app/ui.css` (scoped to device skins only). DEVICE row added as the last control row of SERVICE (25 px; panel grows 33 px upward). Baselines: the 6 SERVICE images moved byte-identical to `intentional/before/`; new assertions = region above the row still pixel-identical + full new panel; the other 78 images byte-identical (sha256). `tests/ui-widgets.spec.mjs` (6). Orchestrator: fixed a host race (wait for an already-injected `ui.css` to load); updated `tests/baseline/MANIFEST.md`. | `.checkpoints/P2-int1` |

**Phase 2 integration 1 (T2.1–T2.3) — GREEN**: `npm run test` 146 passed + 1 CRT baseline failure that did not reproduce (re-run of all six compact baselines: 6 passed) → 147. Contract amended before DECK: §7 role markers (`data-rr`).
| T2.5 DECK | BUILT, awaiting kit | `app/js/skins/deck/{skin.js,skin.css}`, `tests/deck.spec.mjs` (17). Subagent run: deck + skin-host + baseline + engine-graph 62/62. Finishes silver/black, all text ≥ 4.5:1 (worst 4.56 heart-off). Deviations accepted: no L/R or SIDE A labels (would suggest stereo / tape side); top strip holds SKIN/SERVICE/PIN/MINI + drag; mini restore key reads FULL; door-flip animation not built. Orchestrator reviewed 3 screenshots (`.checkpoints/T2.5/`). Not registered yet. | — |

### Found, not fixed (from T2.5)
- Snapshot has no favourites/history change signal; device skins detect list changes made elsewhere (SERVICE import, ADD STATION) on the next snapshot via a signature. Works; a dedicated signal would be cleaner.
- Filter-list arrival does not publish; DECK refills its selects when the drawer opens.
| T2.4 Skin kit | DONE | `tests/skin-kit/**`: parity, honest, continuity (real WAV via fake proxy, 1 `/stream` across 6 switches), recovery, content (5 sets × 4 scales), geometry, motion, baselines, selftest (each check proven against a planted defect). Fixture skin `kitfix` 37/37. ~35–40 s per skin. | P2-pre-review |
| T2.5 DECK (accepted into kit) | DONE | Kit found 1 defect (empty country chip rendered "··") → orchestrator fixed (empty chip). DECK registered in `skins/registry.js`. Kit + deck spec: 52 passed. DECK baselines accepted (5 images), 3 stable runs. CLASSIC `service-panel-device-row-*` (6) regenerated — sha256 shows only those 6 changed. | P2-pre-review |
| T2.6 Drawer geometry | COVERED | Host `setDrawer` → `growHeight(±h)`; kit geometry test passes for DECK; Rust clamp math unit-tested (T2.1). Real-screen placement → M1. | — |

Phase 2 full suite: **236 passed, 1 skipped** (DECK optional screenshot helper). Awaiting independent review.

### Phase 2 gate review (independent, read-only)
Verdict: acceptable, no blockers (clippy clean, cargo test 13, 45 targeted Playwright passed). Should-fix items sent to **T2.7** (must pass before the gate counts): (1) boot marker left behind when a later request wins; (2) remembered geometry G4 saved but unused — CLASSIC loses its window size/position after a DECK round trip; (3) entering mini with DECK's drawer open loses the drawer on restore; (4) Ctrl+Shift+F2 ignored while a text box has focus. Plus Rust nits (huge-delta overflow, min size during mini, off-screen after widening) and the redundant synthetic Escape.
Running in parallel (disjoint files): **T3.1 PLATTER** — built now, integrated only after the Phase 2 gate is green.
| T2.7 Phase 2 review fixes | DONE | All 4 should-fix + nits, each with a test that failed before and passes after: boot marker cleared when a later request wins; G4 remembered geometry (CLASSIC saved before leaving, `geom` to Rust, position clamped on-screen, size for both/height); mini with drawer open closes the drawer first (also via tray); Ctrl+Shift+F2 works in text fields; Rust overflow-safe height math, min/max cleared in mini; synthetic Escape only as fallback. Also fixed a pre-existing mini-poll race (`miniSeq`) — test was passing by timing; reviewed: Rust stays authoritative. `cargo test` 19, clippy clean. | P2-gate |
| Orchestrator fix — reduced motion | DONE | Kit self-test failed 4/6: `rr-still` not set when reduced motion is switched on during playback (the media-query `change` event is not always delivered). Host now re-checks when the animation loop stops. 8/8 after. Real user-facing bug (animations could keep running). | P2-gate |

**Phase 2 gate — GREEN** (2026-11-18): all specs except PLATTER's in-progress files: **210 passed, 1 skipped** (DECK optional screenshots) — incl. 43 original tests unedited, CLASSIC baselines (78 strict + 6 intentional SERVICE handling), DECK full kit. `cargo test` 19, `clippy --all-targets` clean. Checkpoint `.checkpoints/P2-gate`. → Phase 3 (PLATTER) integration.
| T3.1 PLATTER | REWORK | Built: platter.spec 18 passed; kit (platter) 36 passed. Orchestrator screenshot review found: crate sleeve names break mid-word ("SYNTHWAV/E"); contrast only hand-estimated; FLAC meta truncated without title. Sent back. Accepted deviations: label words upright (rotating text broke glyph checks); mini volume is a corner slider with the rim arc as decoration (rim box overlapped the play disc); mini has no MUTE (M key works); no "33⅓" text anywhere. | — |
| T3.2 Kit: measured contrast | RUNNING | Pixel-sampled WCAG audit for every skin, every finish (skins currently self-report contrast). | — |
| T4.1 RACK ∥ T4.2 FLIP | RUNNING | Started early on disjoint folders against the frozen contract; integrated only after the Phase 3 gate. | — |
| T3.2 Kit: measured contrast | DONE | `contrastAudit` in `tests/skin-kit/kit.mjs` + `contrast.spec.mjs`: glyph-hidden screenshot, per-line text boxes, 60-point sampling, 10th percentile, WCAG 4.5 (3 for large). Every finish × standby/on air/drawer/mini. Selftest: planted #777-on-#666 reported; clean fixture 0 findings. DECK: 0 findings (all finishes/states). PLATTER: 87 drawer findings mid-rework (overlapping sleeves), 0 on the final run. ~5–10 s per skin. | at Phase 3 gate |
| T4.1 RACK | BUILT, awaiting Phase 3 gate | `app/js/skins/rack/**`, `tests/rack.spec.mjs` (22). Kit (rack) 38 passed + baselines pending; measured contrast worst 4.84:1 (3 finishes). Height-resizable (6 rows at 420, 15 at 596, ~25 at 800). Deviations accepted: `listFocused` only while focus is in the list (kit keyboard rule); maximize present (resize 'height' allows it); filters visible by default (parity); no module collapse; shade not always-on-top by default (needs window work). Orchestrator reviewed shots. **To do at integration:** host fit check should use `minFull` for height-resizable skins (RACK refused at 1093×574 though 420 fits) — host + kit expectation change. | — |
| T3.1 PLATTER (accepted) | DONE | Rework: words wrap only between words (single over-long word gets an ellipsis), sleeve overlap in scrolling grid fixed, measured contrast test (3453 text boxes, worst 5.19:1), truncated meta has full title. Registered in `skins/registry.js`; 5 baselines accepted, 3 stable runs; only the 6 CLASSIC device-row images regenerated (sha256). | P3-gate |

### Phase 3 gate review (independent, read-only)
PLATTER acceptable, no blockers. **Fixed by orchestrator:** mini "45" play button hid station + status from screen readers → `aria-describedby`. **Carried over (next session, first task):** mixed RTL/LTR names show words in the wrong order because `setWords` wraps every word in its own inline-block (needs per-direction-run grouping + a mixed-direction fixture). Nits carried over: keyboard press after a drag can be swallowed once (mini), one direct `.uuid` read (use `uuidOf`), `getContext` per frame, duplicate title, touch long-press may store twice (also DECK), incomplete ARIA tabs (also DECK).

**Phase 3 gate — GREEN** (2026-11-18): CLASSIC + DECK + PLATTER scope: **307 passed, 2 skipped** (optional screenshot helpers) — 43 original tests unedited, CLASSIC baselines strict, DECK + PLATTER full kit incl. measured contrast; `cargo test` 19. After the a11y fix: PLATTER spec + kit 60 passed. Checkpoint `.checkpoints/P3-gate`.

## Handoff (stopped at the user's request after Phase 3, 2026-11-18)

- **Done:** Phases 0–3. CLASSIC (6 themes) unchanged and default; DECK and PLATTER registered and selectable via SERVICE → DEVICE.
- **Milestone M1:** ready for the user — `milestones/M1-CHECKLIST.md`. Not yet run.
- **Built but NOT integrated:** RACK (`app/js/skins/rack/**`, `tests/rack.spec.mjs`, 22 tests + kit green) and FLIP (`app/js/skins/flip/**`, `tests/flip.spec.mjs`, 16 tests). Not in the registry, so not visible in the app.
- **Known red if you run `npm run test` now:** the kit picks up RACK and FLIP because their files exist; `flip: switch continuity` fails (kit bug: CLASSIC booted in FLIP's 210 px viewport). Scope with `SKINKIT_ONLY=kitfix,deck,platter` and skip `rack.spec`/`flip.spec` until Phase 4.
- **Open decisions for the user:** ADD STATION at 48 favourites shows "ADDED ✓" without saving (CLASSIC-visible fix needs approval); proxy remedy X13 (browser reachability untested — see `validation/PROXY.md`).
- **Next:** `CONTINUE.md` has the prompt.

## Session 3 (2026-11-20) — Phases 4–5 and closing

| Task | State | Evidence | Checkpoint |
|---|---|---|---|
| T5.1 Engine dial (TIMBER prerequisite) | DONE (not yet used) | `app/js/engine/dial.js` + `tests/dial.spec.mjs` (12). Debounced: moving the needle never tunes; ONE `rr:play` 400 ms after the last move, only if it differs from the playing station; re-arms on each step; presets skip empty slots; no wrap; needle follows outside playback without tuning; outside play cancels a pending dial tune; world band follows search results. New snapshot field `dial` (additive); `rr:dialtick` event for the static burst. Orchestrator re-run: dial + engine-graph green. | at Phase 4 gate |
| T4.0 Kit short-skin fix + fit check | DONE | Kit viewport follows the active skin (CLASSIC 430×660, device skin its own size) — fixes FLIP continuity. Host fit check uses `minFull` for `resize:'height'` skins (RACK allowed at 1093×574, starts at the available height); new skin-host test. Subagent: kit (kitfix, deck, platter, rack, flip) 185 passed, 2 skipped; skin-host 20/20; baseline 24/24. | at Phase 4 gate |
| T4.3 RACK + FLIP integration | DONE | Registered in `skins/registry.js`. Only the 6 CLASSIC `service-panel-device-row-*` images regenerated (sha256). RACK 4 + FLIP 5 baselines accepted, 3 stable runs each. | at Phase 4 gate |
| C1 Phase 3 carry-overs (DECK, PLATTER) | DONE | 7 fixes, each with a test failing before (swapped-in P3-gate copies) and passing after: mixed RTL/LTR word order (per-direction runs + 2 new fixtures `mixedDir`, `mixedDirLtr`), keyboard toggle after drag, `uuidOf` for label colour, cached 2D context, single tooltip, long-press no double store (both), full ARIA tabs (both). Orchestrator: selected tab now also LIT from `aria-selected` at mount (was only after a click) — intentional visual change: `deck-drawer` + `platter-drawer` baselines updated (sha256: only those 2), stable ×3; contrast + specs 48 passed. | at Phase 4 gate |
| T5.2 TIMBER | BUILT | `app/js/skins/timber/**`, `tests/timber.spec.mjs` (17). Kit (timber) 38 passed, baselines pending; measured contrast worst 5.83:1. TUNING knob drives `engine/dial.js`; ←/→ step the dial in full layout via a skin keydown listener (knobs/tablist stop propagation). Skin imports `engine/dial.js` directly (ctx has no dial accessor — contract gap, same pattern as state.js reads). Not registered yet. | — |

### Phase 4 gate review (independent, read-only)
Verdict: acceptable, no blockers. Should-fix → task **T4.4**: (1) RACK marquee restarts on every snapshot paint (frozen while the sleep timer runs); (2) RACK + FLIP lack the long-press double-store guard and the full ARIA tab pattern that DECK/PLATTER now have. Nits also in T4.4: FLIP fallback timer not on ctx.signal, FLIP loadFilters guard, FLIP live region inside role=img, RACK restore resets list scroll. Host nit (orchestrator): height-skin fit check should use `full.w` × `minFull.h`. Noted, not fixed: remembered geometry for a height skin is not capped at the work area (Rust) — M2 checklist item; shared list cursor has no `aria-activedescendant` (shared component, all skins).
| Orchestrator fixes (Phase 4) | DONE | Full Phase 4 run: **439 passed, 1 failed, 4 skipped**, `cargo test` 19. The failure: `ui-widgets` DEVICE-row test (written in Phase 2) hard-coded `['CLASSIC','DECK','PLATTER']`; the registry now intentionally includes RACK and FLIP → expected list updated; 6/6 pass. Host fit check for height skins now uses `full.w × minFull.h` (reviewer nit); skin-host 20/20. | — |

### Phase 5 review (TIMBER + dial, independent, read-only)
Acceptable, no blockers. Should-fix → **T5.3**: a pending dial tune survives (1) re-choosing the playing station, (2) OFF/pause, (3) a list change under the needle (search results, un-hearted favourite, re-stored preset) — each can open a stream against the user's latest action. Also: missing test that a pending tune does not fire after switching skin away (code correct), audible static per tick (CONCEPTS §4) not wired, keyboard-click swallowed after a long press ended by pointerleave (TIMBER, DECK, PLATTER — RACK/FLIP via T4.4), one dial test flake, TIMBER nits.
| T4.4 RACK + FLIP review fixes | DONE | RACK marquee no longer restarts on each paint (sleep-timer case: currentTime 99 → >1500); long-press double-store guard + keyboard click after long-press (both); full ARIA tabs (both); FLIP fallback timers cleared on unmount, loadFilters guard, sleep caption out of role=img; RACK keeps list scroll across shade. 11 new tests, all failing on the pre-fix code. Intentional baseline change: `flip-drawer` (BROWSE lit at open, same as DECK/PLATTER) — orchestrator re-accepted only that image (sha256), rack/flip baselines stable ×3. | at Phase 4/5 gate |
| T5.3 Dial + TIMBER review fixes | DONE | All 3 should-fix dial bugs fixed (re-choosing the playing station, OFF/pause, list change under the needle each cancel a pending tune), audible static per dial tick (sfx.js additive, gated, throttled), keyboard click after long-press (TIMBER, DECK, PLATTER), TIMBER nits, dial test flake made deterministic (`freezeClock`). Subagent: dial ×5 21/21, timber 23, deck+platter 48, kit (timber, deck, platter) 112. | pre-final |
| T5.4 TIMBER integration | DONE | Registered; only the 6 CLASSIC device-row images regenerated (sha256); 5 TIMBER baselines accepted, stable ×3; DEVICE-row widget test list updated to include TIMBER. | pre-final |
| Closing docs | DONE | AGENTS.md (banner, Engine + skins section, invariants 5/7 revised per X7), `CURRENT-STATE.md`, HANDOFF.md entry, `milestones/M2-CHECKLIST.md`. | pre-final |

## Handoff 2 (stopped at the user's request, 2026-11-22)

- **All planned work is built and integrated:** engine split, CLASSIC unchanged + six themes, DECK, PLATTER, RACK, FLIP, TIMBER registered and selectable. Checkpoint `.checkpoints/pre-final`.
- **Not yet confirmed:** the FINAL full gate (`npm run test` with all five skins + `cargo test` + `cargo clippy --all-targets`) was started but its result was not recorded before stopping. Last confirmed full run (Phase 4 scope, before T4.4/T5.3/TIMBER registration): 439 passed + 1 fixed test.
- **Remaining to close:** run the final gate; fix anything red (re-run single failures alone first — known boot flake); optional final independent review of the whole diff; write the final report; give the user the M2 checklist.
- **User-owned:** M1 + M2 native checklists, ADD STATION-at-48 decision, proxy X13, any commit/version/tag/build.

**Final gate — GREEN** (2026-11-22, recorded after Handoff 2): `npm run test` with all five skins registered: **522 passed, 5 skipped** (optional screenshot helpers), 0 failed — includes the 43 original tests unedited, CLASSIC baselines, every skin's spec, the full skin kit (parity, honest, continuity, recovery, content × 4 scales, geometry, motion, measured contrast, baselines) for DECK, PLATTER, RACK, FLIP, TIMBER. `cargo test` 19 passed; `cargo clippy --all-targets` 0 warnings. Remaining: one independent review of the whole diff, then the final report.

## Session 4 (2026-11-26) — final review

- Tree verified byte-identical to `.checkpoints/final-gate`. **Gate re-run: 522 passed, 5 skipped; cargo test 19; clippy 0** — identical, no flakes.
- **Final whole-change review** (independent, read-only): *Release candidate acceptable, no blockers.* Verified CLASSIC daily-use paths unchanged, data safety, no leaks across switches, Rust lock/IPC safety, no innerHTML with user content, shims/exports, acyclic graph.
  - Should-fix → **T6.1**: S1 CLASSIC bars keep drawing at 60 fps on the hidden canvas under a device skin (battery); S2 `loadFilters` has no dedupe/latest-wins — concurrent loads can leave filters showing OFFLINE.
  - Nits → T6.1: N1 return to a maximized CLASSIC; N2 boot into a device skin overwrites CLASSIC's remembered geometry; N3 corrupted `rr.finish` breaks F2; N4 a host load error would stop CLASSIC booting (make the host load dynamic); N5 Rust profile apply while minimized.
  - N6 (docs) fixed by orchestrator: AGENTS.md wording for F2 (six CLASSIC themes) vs device skins (SERVICE → DEVICE).
| T6.1 Final review fixes | DONE | S1 CLASSIC bars idle under a device skin (3996 draw calls/600 ms → 0); S2 `loadFilters` dedupe + latest-wins (`retryFilters` for a fresh load); N1 CLASSIC returns maximized; N2 boot into a device skin keeps CLASSIC's remembered geometry; N3 corrupted `rr.finish`/`rr.geom` read as {}; N4 skin host loaded dynamically after CLASSIC boot (host failure can't stop CLASSIC); N5 Rust defers profile apply while minimized. `tests/final-fixes.spec.mjs` 8 tests (8 failed before, 8 pass after); Rust +3 tests. One additive edit outside the card: `engine/window.js` passes `geom.maximized` to Rust (accepted). | final |

**Final gate (2026-11-26, after T6.1)** — orchestrator run: `npm run test` **529 passed, 1 failed, 5 skipped**; the failure (`skin-host.spec.mjs:272`) was a Playwright teardown race (`route.fetch: Test ended`), not an assertion — passed 3/3 alone. Fixed in the test file with `afterEach(unrouteAll({behavior:'ignoreErrors'}))` (no assertion changed); `skin-host.spec` then 20/20 twice. Effective result: **530 passed, 5 skipped** (optional screenshot helpers). `cargo test` **22 passed**; `cargo clippy --all-targets` **0 warnings**. All CLASSIC and skin baselines pixel-identical. Checkpoint `.checkpoints/final`.

## Final state — awaiting the user's M2 native run
Nothing committed. Next: the user runs `milestones/M2-CHECKLIST.md` (28 items; includes M1). Acceptance only on the user's confirmation. Open decisions: ADD STATION at 48 favourites; proxy X13; commit/version/tag/build (X10).

## Session 5 (2026-11-27) — pixel-art redraw

User feedback after running the built exe: skins work but "look like a digital drawing" next to CLASSIC. Diagnosis: CLASSIC is pixel art (hard bevels, flat tones, pixel fonts, scanlines); device skins used smooth gradients, blur shadows, anti-aliased round shapes and system fonts. User approved a pixel-art DECK preview ("DECK-PX") as is and the direction for all five.

| Task | State | Evidence |
|---|---|---|
| DECK pixel-art (promoted) | DONE | DECK-PX moved into `app/js/skins/deck/` (2 px art grid, clip-path stepped corners, flat tones + dither, PNG sprites from a no-dependency generator, pixel fonts only, stepped reels/VU/cones/knob). `tests/deck.spec.mjs` 24 passed (+5 pixel-rule tests; 2 selector lines changed for icon-only TAPE keys). Kit (deck) all green except baselines → orchestrator re-accepted the 5 DECK images (sha256: only those), stable ×3. |
| PLATTER / RACK / FLIP / TIMBER pixel-art | RUNNING | Same art rules; RACK also gets segmented LED digits + cleaner title bar; TIMBER fills empty speaker/dial space. |
| FLIP pixel-art | DONE | Pixel cards (Press Start 2P 32 px ×2 vertical), 4-frame stepped flip, pixel drum/keys/thumbwheel/icons, dithered case, no sprites needed. flip.spec 29 passed (no existing line changed). Kit green except baselines → orchestrator re-accepted the 5 FLIP images (sha256: only those), stable ×3. Polish noted: subpixel colour fringes on the stretched digits (same as other text on Windows). |
| RACK pixel-art | DONE | All-CSS pixel redraw (no round parts): 7-segment pixel digits with unlit segments always visible (paused readout no longer empty), half-res pixel spectrum with a permanent LED grid, stepped marquee, icon-only title keys, preset-rail status LEDs, LED volume bar. rack.spec 32 passed (6 selector lines changed for pixel icons, none weakened). Kit green except baselines → orchestrator re-accepted the 4 RACK images (sha256: only those), stable ×3. Pre-existing: filter select truncates "ALL COUNTRIES". |
| TIMBER pixel-art | DONE | Pixel wood tiles (3 finishes), speaker sprite filling the former empty area (cloth weave, cone shadow, brass badge), stepped dial backlight + tighter bands, 16-frame knob sprites, 5-frame magic eye, hard needle with even-pixel glide, pixel fonts only. timber+dial 48 passed. Test change: "preset names bold serif" → VT323 ≥ 15 px + new "every filled name shows uncut" (bold weight check removed — pixel fonts have one weight; consequence of the approved redesign). Kit green except baselines → orchestrator re-accepted the 5 TIMBER images (sha256: only those), stable ×3. |
| PLATTER pixel-art | DONE | Sprite platter/record (16-frame steps rotation), 3-frame tonearm, pixel 45 with segmented volume rim, pixel spectrum, wood grain tiles (3 finishes), pixel fonts only. platter.spec 33 passed (2 lines changed: arc reads backgroundPosition). Kit green except baselines → orchestrator re-accepted the 5 PLATTER images (sha256: only those), stable ×3. Trade-off: sleeve meta truncates (full text in title). |

**Pixel-art gate (2026-11-27)**: `npm run test` **553 passed, 1 failed, 8 skipped**; the failure (`skin-kit/recovery` for platter) timed out in `boot()` waiting for the first search under load — passed 2/2 alone (known boot-under-load flake). Effective **554 passed**. `cargo test` 22; clippy 0. All five skins pixel-art; CLASSIC baselines unchanged; skin baselines re-accepted per skin (sha256-scoped). Checkpoint `.checkpoints/pixel-art`. The installed exe predates this redraw — rebuild needed to see it in the app.

## Session 6 (2026-11-27) — CLASSIC polish (user request: lighter outlines)

User reviewed the pixel-art build ("looks way better") and asked to polish CLASSIC (spacing, button placement, sizes). Audit of 6 themes × compact/wide/mini found bugs + inconsistent 3 px vs 1–2 px outlines and uneven spacing. User chose **lighter outlines (2 px everywhere)**. CLASSIC's "unchanged" guarantee is lifted by the user for this work; CLASSIC baselines will be re-captured as a recorded intentional change.

| Task | State | Evidence |
|---|---|---|
| T8.1 CLASSIC bugs | DONE | 8 fixes, `tests/classic-fixes.spec.mjs` (9, all failing before): PLAY icon follows `.playing` (was LCD state → "‖ PLAY" after a stream ended); contrast of preset names/tags, LCD status/meta, volume readout ≥ 4.5:1 in all six themes (GAME KID names were 1.01:1); mini piano MUTE/seek overlap; compact list ends on a whole row (clip-path + padding, list box size unchanged); wide piano preset names not clipped; wide footer "STATIONS · RADIO-BROWSER.INFO"; wide columns aligned; pixel scrollbar. No existing test edited. Acceptance set 126 passed. |
| Stream-ended engine fix | DONE (orchestrator) | A live stream that ENDS (server closed it) now enters the retry path instead of sitting on ON AIR in silence (`player.js`: `ended` → `handleStreamDeath`). New test in `fixes.spec.mjs` failed before ("ON AIR"), passes after; fixes + engine-player + engine-graph 17 passed. |
| T8.2 Outlines, spacing, per-size layout | RUNNING | 2 px outline system, 4 px spacing scale, one empty-slot style, machined annunciators active-only, compact 2-line presets, wide shorter LCD + transport row, mini proportions. |
| T8.2 Outlines, spacing, layout | DONE | 2 px outline system, 4 px spacing scale (`--s1..--s4`, `--gut`, `--gap`), one empty-slot style, machined annunciators active-only, compact 2-line presets, wide shorter LCD + transport row, mini proportions, all CLASSIC text ≥ 4.5:1 measured. `tests/classic-polish.spec.mjs` new; no existing line changed. Orchestrator changed one T8.1 assertion: after a stream ENDS the key now reads RETRY (engine retry), not PLAY — agreement check kept. CLASSIC baselines re-captured (intentional, recorded in tests/baseline/MANIFEST.md), stable ×3. |

**Gate after CLASSIC polish (2026-11-27): 570 passed, 6 failed, 8 skipped; cargo test 22; clippy 0.** The 6 failures are the device-skin `skin-kit/baselines` tests (kitfix, deck, platter, rack, timber, flip). DECK: only `deck-drawer` differs (3916 px) — most likely the CLASSIC polish's new global `::-webkit-scrollbar` rules now also style the device skins' drawer lists (a CLASSIC-CSS leak into device skins). **NEXT:** scope the scrollbar rules to CLASSIC (e.g. exclude `#skinRoot`) so device-skin baselines pass unchanged; do NOT re-capture device baselines to hide it. Then re-run the gate, offer an exe rebuild. Open user choices: compact preset names break mid-word ("NORTHE/RN…") vs whole-word ellipsis; red-heart contrast (1.6–3.4:1 in 5 themes).
| CLASSIC-CSS leak fix | DONE (orchestrator) | Cause: the polish restyled the GLOBAL text-input/select rule (and scrollbar), which device skins' drawer filters/search inherit (DECK drawer diff = the 4 selects). Fix: original v2.0.0 global input/select + scrollbar rules restored for device skins; polished rules scoped to CLASSIC with zero-specificity `:where(:not(#skinRoot):not(#skinRoot *))` (no comma, so the classic-fixes style probe still parses it). Device-skin baselines pass UNCHANGED (none re-captured); CLASSIC baselines + polish + fixes still green. |

**Gate (2026-11-27, after leak fix): 576 passed, 0 failed, 8 skipped (optional screenshot helpers); cargo test 22; clippy 0.** Checkpoint `.checkpoints/classic-polish-final`. Exe not yet rebuilt with the CLASSIC polish. Open user choices (unanswered, left as is): compact preset names mid-word vs whole-word "…"; red-heart contrast.

## Session 7 (2026-11-28) — five new CLASSIC themes

Base: commit `dc693bf` (rev 3 checkpoint, committed by the user). User asked
for more CLASSIC themes; all five proposed were approved.

| Theme | Finish | Look |
|---|---|---|
| AMBER | moulded | amber-phosphor terminal |
| SILVER | piano | aluminium 80s cassette deck, pale-blue backlit LCD (machined darkens the glass, so a light LCD needs piano) |
| MINT | piano | 50s mint/cream kitchen radio, cherry accent |
| NEON | piano | synthwave purple/magenta, cyan display |
| SLATE | machined | low-glare graphite night mode |

- Data only: five `THEMES` entries in `app/js/themes.js` (before GAME KID,
  which stays Konami-locked). No CSS or engine change.
- Tests: `tests/baseline/helpers.mjs THEMES` → 11, so classic-polish /
  classic-fixes contrast + fit + outline checks cover the new themes;
  `quality.spec.mjs` palette pairs + parity list; smoke Konami count 5→10 / 6→11.
  SILVER and SLATE were retuned until every measured text ≥ 4.5:1.
- Baselines: +75 new images; the 12 wide images of the old six themes
  changed only in the header swatch row (6 → 11 swatches; diffs checked);
  originals in `.checkpoints/classic-themes-11/before-wide/`. Header fits at
  800 px. MANIFEST.md records it. Three consecutive compare runs: 44/44.
- Gate: full suite 594 passed + 2 failed → Konami count (expected, fixed,
  passes) and TIMBER stepped-motion (load timing; passes 3/3 alone).
  No Rust change (cargo not re-run). Nothing committed.
