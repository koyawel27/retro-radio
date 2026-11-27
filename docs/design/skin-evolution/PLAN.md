# Plan — scope, phases, verification, decisions

Revision 3 (2026-11-16). **Implementation is not authorised.** Planning
requests do not approve implementation or any optional feature. How the work
would be run is in [EXECUTION.md](EXECUTION.md).

Labels: **PROPOSED DEFAULT** — what happens if the user authorises the plan
without overriding it. **UNRESOLVED** — needs the user's answer; none of
them blocks the start. **OPTIONAL** — not in scope unless the user names it.

## 1. Scope

### 1.1 In scope (PROPOSED — one authorisation covers all of it)

The completion scope is **all five device skins** — DECK, PLATTER, RACK,
TIMBER, FLIP (working names, kept) — over one shared engine, with the
current radio and all six of its themes kept available, unchanged and
default, as **CLASSIC**.

| Phase | Content | Visible change |
|---|---|---|
| 0 — Baseline and validation | Deterministic CLASSIC baselines (§4); content fixtures (§5); failing-test-first check of R1 (49th favourite) and R2 (stall on TUNING), fixed only if reproduced; proxy validation V1, report only | None, apart from confirmed bug fixes |
| 1 — Engine split | ARCHITECTURE §10: DOM-held state becomes engine state; logic moves to `engine/*`; CLASSIC becomes a painter; shared list and panels | **None** |
| 2 — Skin host, geometry, DECK | Host with failure recovery and switch queue (ARCHITECTURE §6); essential window geometry G1–G7 (FEASIBILITY §6a); the skin picker (§4.4); DECK | A DEVICE row in the SERVICE panel; DECK selectable |
| 3 — PLATTER | Turntable, crate (grid mode + list toggle), square mini | PLATTER selectable |
| **Milestone M1** | **DECK + PLATTER** — first native check by the user | |
| 4 — RACK and FLIP | RACK: modules, dense list, shade-strip mini. FLIP: flip clock, preset drum, single size | RACK, FLIP selectable |
| 5 — TIMBER | Dial stepping, band keys, log card, dial-strip mini | TIMBER selectable |
| Closing | AGENTS.md / HANDOFF / CURRENT-STATE updates, final report | — |
| **Milestone M2** | **All five skins + CLASSIC** — final native check; acceptance | |

Also in scope because the skins need them, and nowhere else: the neutral
"No song title received" text **in the device skins**; one engine animation
loop; a mono level value for DECK's VU needles; a shared rotary-knob control
(DECK, TIMBER); a debounced "tune after the needle rests" engine call
(TIMBER); a height-only-resizable window profile (RACK) and a
single-size profile (FLIP).

### 1.2 Sequencing after the first milestone — by dependency

| Skin | Needs beyond what M1 proves | Therefore |
|---|---|---|
| RACK | list in `rows` mode (exists after Phase 2); a 28 px-high mini (runtime minimum size, G2); height-only resize | Phase 4 — nothing new in the engine |
| FLIP | a drum control (local to the skin); one window size that is also its mini | Phase 4 — parallel with RACK (separate folders) |
| TIMBER | the rotary knob built for DECK; **a new engine interface** (debounced dial tuning, band = collection mapping); the most new interaction | Phase 5 — last, after the engine addition is integrated and tested on its own |

RACK and FLIP run in parallel. TIMBER follows because it is the only skin
that adds to the engine contract; adding it last means the contract is
frozen while four skins are built against it.

### 1.3 Same requirements for every skin

Each of the five passes the same list before its phase gate is green — no
skin gets a lighter bar:

1. **Parity checklist** (CONCEPTS §0.1): play/pause, stop, volume, mute,
   eight presets (tune + store + clear), favourite toggle, the four
   collections, search + all four filters, MORE, SCAN, sleep (cycle + custom
   minutes + countdown shown), all four transport states, station name, song
   title / "No song title received", mini and restore, pin, SERVICE panel,
   skin picker, window controls and drag region, the full keyboard map.
2. **Honest control map** (CONCEPTS §1): no control implies seeking, track
   time, tape position, scratching, pitch, frequency, signal strength, album
   art or an alarm. Asserted by tests where a gesture could mislead (platter
   drag, rail click, dial).
3. **Switch continuity**: same `<audio>` element, still playing, no second
   stream request, when switching to and from every other skin.
4. **Failure recovery**: the fault-injection suite (ARCHITECTURE §6.4) with
   this skin as the outgoing skin.
5. **Text and content** (§5): floors, fit, long names, missing metadata,
   Unicode, display scales.
6. **Geometry**: full, drawer and mini sizes equal the profile; fit check
   refuses the skin on a too-small work area; drawer clamps.
7. **Reduced motion** and **hidden-window idle**: no animation frames
   requested while hidden or under reduced motion beyond the allowed rate.
8. **Its own baseline screenshots**, captured under the §4 conditions once
   the skin is accepted at its gate, so later phases cannot regress it.
9. **CLASSIC unchanged** (§4) after the skin is added.

### 1.4 Not in scope unless the user names it (OPTIONAL)

| Item | Reference |
|---|---|
| Transparent / shaped window; round PLATTER mini | FEASIBILITY §6b, X4 |
| Real `.wsz` / legacy-skin import | FEASIBILITY §5, X5 |
| Proxy changes of any kind | IMPROVEMENTS Security — decided after V1, X13 |
| Listening improvements: slow retry stage (R3), tune fade (A2), loudness levelling (A1), history 50 (U1), log actions (U2), "No song title received" **in CLASSIC** (U5), poll back-off (P1), "more like this" (D1), click reporting (D5), auto-backup (R4) | IMPROVEMENTS — each its own opt-in |
| Tone control, true L/R meters, same-PC streams | X6, A3, U7 |
| Tray "reset to CLASSIC" item | ARCHITECTURE §6.3 |
| Commits, push, tag, version bump, release build, installer | only on the user's explicit word (§7, E2) |

Nothing in this list is started, stubbed, or prepared in a way that changes
behaviour.

## 2. CLASSIC stays

- The current radio is CLASSIC: same markup and ids, same `style.css`, the
  six themes (CRT, WALNUT, FIELD, SUNSET, BOOMBOX, locked GAME KID), three
  materials, F2 cycling, Konami unlock, resizable window, ≥ 900 px wide
  layout, 400×250 mini, same storage keys.
- It is the default (`rr.skin` absent → `classic`), statically present
  (hidden, never destroyed), and the fallback for every failure.
- The only intended change to anything CLASSIC shows is one new row in the
  SERVICE panel (§4.4).

## 3. Phase gates

When a phase's automated gate is green the next phase starts without asking
(EXECUTION §4).

| Phase | Automated gate — all must hold |
|---|---|
| 0 | `npm run test` green; CLASSIC baseline set captured from **unmodified** `38c5510` source and stable (§4.3); fixtures exist; V1 report written; R1 and R2 each either reproduced by a failing test and fixed, or recorded as not reproduced |
| 1 | The 46 existing tests pass with **no edits to their files**; CLASSIC baselines pixel-identical; engine-state spec green; no `engine/*` file imports `dom.js` or a skin; `index.html` ids and `style.css` rules unchanged apart from one wrapper element |
| 2 | Phase 1's gate; host fault-injection and overlap specs; continuity spec; §1.3 for DECK; the SERVICE-panel intentional change recorded (§4.4) and nothing else differing; `cargo clippy` clean (if E4) |
| 3 | Phase 2's gate; §1.3 for PLATTER; continuity across all pairs of CLASSIC, DECK, PLATTER |
| 4 | Phase 3's gate; §1.3 for RACK and for FLIP; DECK and PLATTER baselines unchanged |
| 5 | Phase 4's gate; engine-contract addition covered by its own spec **before** TIMBER uses it; §1.3 for TIMBER; all earlier skin baselines unchanged |

Native milestones (the user builds or runs the app): **M1** after Phase 3,
**M2** after Phase 5. PROPOSED DEFAULT: Phase 4 starts while M1 is pending;
M1 findings are fixed before Phase 5's gate can be green.

## 4. Deterministic CLASSIC baselines

The baselines exist to prove "CLASSIC did not change". They are only useful
if two runs of unchanged code give identical pixels, so every source of
variation is pinned.

### 4.1 Controlled inputs

| Source of variation | How it is pinned |
|---|---|
| Station data | The suite's existing mock API (`tests/server.mjs`), with one fixed fixture file; no live network |
| Stored state | `localStorage` seeded before load: favourites, 8 presets (one empty), history, song log, volume 62, theme under test, `rr.konami` true (so GAME KID is included), SFX off |
| Wall clock, station local time, sleep countdown, "ON AIR" timers | Playwright clock installed and **frozen** at a fixed instant (installed version 1.64 supports `page.clock`); context `timezoneId` and `locale` fixed |
| Randomness (SCAN weighting) | `Math.random` replaced by a seeded generator in an init script |
| CSS animation and transitions (marquee, CRT flicker, sheen, lamp blink, reels, warm-up) | `animations: 'disabled'` for the capture, plus a capture-only stylesheet that parks marquee text at its start; caret hidden |
| Visualizer canvas | Plain-browser path: no proxy, so the bars are the flat baseline by design (invariant 10). On-air shots use the existing audio stub; no analyser data |
| Fonts | Wait for `document.fonts.ready`; only the two bundled woff2 fonts and the generic `monospace` fallback are used by CLASSIC |
| Async settle | Capture only after the list has rendered and two consecutive frames are identical |
| Network-dependent paint (station favicons) | Served by the mock or blocked, so every row has the same icon state |

### 4.2 Matching browser conditions

One recorded environment; baselines are compared only against it:

- Playwright's bundled Chromium at the version pinned by `package-lock.json`,
  headless, same launch flags; version written into a manifest beside the
  snapshots.
- Viewports exactly 430×660, 1280×720, and 400×250 with `body.mini`;
  `deviceScaleFactor: 1`; dark colour scheme; no reduced-motion emulation
  (it changes CLASSIC's behaviour).
- Same machine and OS — font rasterisation differs across systems, so the
  set is not portable. If the browser version or machine changes, the
  baseline is **regenerated only from the untouched `38c5510` source**
  (exported with `git archive` into a scratch folder), never from the
  working tree.
- Comparison threshold: zero differing pixels.

### 4.3 The set

6 themes × 3 viewports × 2 states (standby, on air) = 36 main-view images,
plus per theme: FAVES, HISTORY and LOG tabs, the filter drawer open, the
station context menu, the SERVICE panel, the sleep panel, NO SIGNAL — each
at 430×660. Captured in Phase 0 before any production edit, and accepted
only after three consecutive runs with zero difference.

### 4.4 The intentional addition, kept apart from regressions

- The skin picker is added in **one** place in CLASSIC: a `DEVICE` row
  inside the SERVICE panel. CLASSIC's main view, tabs, drawer, menus and
  mini get **no** new control, so all of their baselines must stay
  pixel-identical through every phase.
- The SERVICE-panel images are the only baselines allowed to change. In
  Phase 2 they move to a separate `intentional/` set with a written change
  record: what was added, where, and before/after images. The comparison
  for that panel then asserts that **everything outside the new row's
  rectangle is still identical** to the Phase 0 image (shifted by the row
  height where the panel grows).
- A regression is never accommodated by raising a threshold, adding a mask,
  re-capturing a main baseline, or editing an existing behavioural test.
  An existing test may be changed only if the DEVICE row itself makes its
  assertion false — and that requires stopping to ask the user (EXECUTION §5).
- Any other difference is a regression and is fixed in the code.

## 5. Content and display-scale verification

Applied to every device skin as a gate (§1.3 item 5). Run against CLASSIC
too, **report-only**: findings there are listed, not fixed, because fixing
them would change CLASSIC.

### 5.1 Fixtures

| Case | Examples in the fixture set |
|---|---|
| Long station name | 60 and 120 characters with spaces; 60 characters with no spaces |
| Long song title | 200 characters; long artist with short title and the reverse |
| Missing metadata | no codec; bitrate 0; no country code; no tags; no favicon; no homepage; no song title (and never one); a custom station (`country: 'CUSTOM'`) |
| Empty collections | no favourites; all eight presets empty; empty history; empty log; zero search results; database offline (emergency list) |
| Unicode | accented Latin; Cyrillic; Greek; CJK; Arabic and Hebrew (right-to-left); emoji; combining marks; a name containing `<b>&amp;` to confirm `textContent` |
| Extremes | volume 0 and 100; muted; sleep with 480 min; 48 favourites; 30 and 300 browse rows |

### 5.2 Assertions

- Fonts never fall below the floors (measured in CSS px).
- No text leaves its device or overlaps a neighbouring control; controls
  stay clickable (hit-tested at their centres).
- Only designated dynamic fields (station, song, list rows, labels on
  spines/sleeves/ticks) may shorten, and only by ellipsis or marquee, with
  the full text reachable (marquee, tooltip or the main display).
- Glyphs the two pixel fonts lack render through a fallback face, not as
  empty boxes (checked by comparing rendered width against the missing-glyph
  width), and stay at or above the 10 px floor.
- Right-to-left names display in the correct order and do not flip the
  layout.
- Missing fields leave no stray separators ("· ·"), "undefined", "0K" or
  empty chips.
- "No song title received" appears only while on air with no title.

### 5.3 Display scaling

| Windows scale | Emulated as | Why |
|---|---|---|
| 100 % | `deviceScaleFactor` 1 | baseline |
| 125 % | 1.25 | most common laptop setting; fractional scaling exposes hairline and pixel-font blur problems |
| 150 % | 1.5 | common on high-DPI laptops |
| 200 % | 2 | 4K |

At each scale: the text audit, the layout assertions above, and a check
that 1 px details (ticks, needles, bevels) still render. Work-area fit is
tested at two representative sizes in CSS px: **1536×824** (1920×1080 at
125 %, taskbar removed) and **1093×574** (1366×768 at 125 %). At the
smaller one TIMBER (900×400) fits but its drawer (+280) does not — the
drawer-clamp path must handle it; any skin wider than the work area must be
refused by the fit check with a message.

Limits, stated plainly: emulated scale in headless Chromium is not WebView2
on the user's monitor. The M1 and M2 native checklists therefore include
the user's real scale setting, one long-named station, one non-Latin
station and one station with no metadata.

## 6. Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| Engine split regresses daily listening | Medium | CLASSIC DOM untouched; unedited tests + deterministic baselines as the gate; the installed app is unaffected until the user builds |
| A regression only audible natively | Medium | Tauri-sim covers proxied playback, titles, bars; the rest at M1 |
| Five skins is a large surface | High | One contract; shared list, panels, knob; the same parity suite generates the checks for each skin; contract frozen before parallel skin work |
| Long uncommitted working tree (E2) | Medium | Per-task checkpoints and a status log (EXECUTION §3); destructive git commands forbidden; the user may authorise commits at any time |
| Parallel subagents in one working tree collide | Medium | Strict file ownership; targeted tests only while parallel; full suite at integration points (EXECUTION §3) |
| Skin fails to load, or switches overlap | Medium | ARCHITECTURE §6; fault-injection specs per skin |
| Window profiles misbehave in WebView2 | Low-medium | Same calls mini uses today; return-value + poll; rollback; M1 |
| Baselines flake | Medium | §4 pinning; three-run stability rule before they count |
| TIMBER's dial feels wrong or opens too many streams | Medium | Debounce in the engine with its own spec; last in sequence; M2 |
| Animated skins raise idle CPU | Medium | One loop, transform-only, paused when hidden or reduced motion; gate item 7 |
| Scope creep into optional items | Medium | §1.4; anything not listed needs the user |

## 7. Decisions

### 7a. PROPOSED DEFAULTS — accepted by authorising the plan; override any by id

| ID | Decision | Proposed default |
|---|---|---|
| X1 | Device skins as a second kind of skin; CLASSIC stays and stays default | Yes |
| X2 | Scope and order | DECK → PLATTER (M1) → RACK ∥ FLIP → TIMBER (M2) |
| X3 | Device skins are fixed-size with their own mini (RACK: height-resizable list; FLIP: single size). CLASSIC keeps resizable + 400×250 | Yes |
| X7 | Revise AGENTS.md invariants 5 and 7 as in ARCHITECTURE §9 | Yes, when the code that needs it lands |
| X8 | R1 and R2 fixed in Phase 0 only if reproduced by a failing test | Yes |
| X9 | Rotary volume knob in DECK and TIMBER | Yes, those two skins only |
| X12 | Skin names | Keep the working names: DECK, PLATTER, RACK, TIMBER, FLIP |
| X14 | Force-CLASSIC shortcut `Ctrl+Shift+F2` | Yes |
| X15 | Phase 4 may start while M1 is pending | Yes |
| X17 | The skin picker appears in CLASSIC only as a DEVICE row in the SERVICE panel | Yes |
| E1 | Phases advance automatically on a green gate (replaces PHASE-RULES "no phase starts on inference" and "then STOP", this plan only) | Yes |
| E2 | **No commits and no pushes** until the user explicitly authorises them; all work stays in the working tree | Yes |
| E3 | Subagents work in the one shared working tree under file ownership — no git worktrees (they cannot see uncommitted work or the untracked design folder) | Yes |
| E4 | The orchestrator may run `cargo clippy` and `cargo test` (debug target; does not replace the release exe). Never `npm run build`, `npm run dev`, `tauri build`, or restarting the app | Yes |
| E5 | New test files, fixtures and snapshots may be added under `tests/` | Yes |
| E6 | Local, uncommitted checkpoints in `.checkpoints/` (ignored through `.git/info/exclude`, so no tracked file changes) | Yes |

### 7b. UNRESOLVED — none blocks the start

| ID | Question | Affects |
|---|---|---|
| X4 | Transparent/shaped window at all? (It changes CLASSIC's window too.) | Optional round PLATTER mini only |
| X5 | A legacy-skin (`.wsz`) import spike later? | Nothing in scope |
| X6 | Reverse "EQ rejected" for a two-knob tone control? | Nothing in scope |
| X10 | Version numbers; when to commit, tag and build a release | After M2, on the user's word |
| X13 | Proxy: which remedy if V1 confirms exposure; allow same-PC streams? | Any proxy change |
| X16 | Which optional listening improvements, if any | Nothing in scope |

X11 (committing the design folder) is **no longer a blocker**: the folder
stays where it is, untracked, readable by every subagent in the shared
working tree, and protected by the workflow (EXECUTION §3.1). Committing it
is part of X10.

## 8. Completion

Defined in EXECUTION §6. **Complete (automated)**: every gate through Phase
5 green and the closing documents written. **Accepted**: the user has run
the M2 native checklist and said so. Commits, tag, release build and push
come after, only when asked.

## 9. Authorisation statement (for the user to review — not yet given)

> I authorise implementation of the skin-evolution plan, revision 3, as
> scoped in PLAN §1.1: the engine split and the five device skins DECK,
> PLATTER, RACK, TIMBER and FLIP, with CLASSIC and its six themes kept
> available, unchanged and default. Fable orchestrates with subagents under
> EXECUTION.md, advances between internal phases automatically on green
> gates, and verifies all subagent work. The proposed defaults in PLAN §7a
> apply unless I override them by id. This does not authorise: any commit,
> push, tag, version bump, release build, dev run or app restart; dependency
> changes; transparency or shaped windows; legacy-skin import; any proxy
> change; or any other item in PLAN §1.4. I will run native milestones M1
> (DECK + PLATTER) and M2 (all five), and only my confirmation after M2
> counts as acceptance.
