# Decisions

**Implementation is NOT approved.** The user said they like Direction A;
that selects the direction only. It does not approve any individual behavior
change below. Ask before implementing each phase. Approval flows through
`PHASE-RULES.md` §0.5: "Phase N approved" approves that phase's bundled
defaults.

## Established user preferences (binding)

1. The radio fills the available window; no centered fixed-width chassis
   (v1.6.0 chassis was built and reverted on 2026-10-17).
2. The visualizer spans the full LCD width; bars grow above and below a
   center line (mirrored).
3. Compact and mini modes must remain useful.
4. Reliability, legibility and a lightweight footprint matter.
5. Keep the retro personality; no React/Vue/Tailwind/bundlers (AGENTS.md).
6. **Direction A (Faceplate)** is the selected direction. B is optional and
   later; C stays exploratory.
7. Preserve current **STOP** behavior initially (clears station, forgets resume).
8. Keyboard navigation stays **contextual** (↑/↓ = Browse list cursor on
   Browse, volume elsewhere; Enter tunes; Space play/pause; M; R; F2; 1–8).
9. Preserve all existing release tags (v1.2.0–v1.6.0). Use an unused future
   version.
10. No build/restart/commit/push unless the user explicitly asks.

## Recommended defaults (proposed, not approved)

Approving a phase ("Phase N approved") approves that phase's bundle of
these defaults. See PHASE-RULES.md §0.5 for which decisions belong to which
phase. An explicit override in the user's message wins.

| ID | Decision | Recommended default |
|---|---|---|
| D1 | Material strategy | Material per skin: CRT/FIELD Moulded, WALNUT/SUNSET Machined, BOOMBOX/GAME KID Piano deck. Alternative: one material everywhere. **APPROVED (Phase 2, 2026-10-24): material per skin.** |
| D2 | 430 px budget | Accept DESIGN-SPEC §2: SKIN button replaces swatches below 800 px, tagline hidden, filters behind a ▾ toggle, SCAN + attribution move to the list footer, one-row status bar. **APPROVED (Phase 1, 2026-10-24)** |
| D3 | Presets | Rename PRESETS tab to FAVES (all favorites); add 8 fixed slots (`rr.presets`), always visible as a key strip. **APPROVED (Phase 1, 2026-10-24)** |
| D4 | Slot storage + migration | Store via right-click / long-press on a slot and Shift+1–8; migrate from the first 8 current favorites; new favorites append instead of `unshift`. **APPROVED (Phase 1, 2026-10-24)** |
| D5 | Mini | Keep 400×250; add `◀ P3 · NAME ▶` seek row and 28 px mirrored bars; ←/→ step presets only in mini. **APPROVED (Phase 1, 2026-10-24)** |
| D6 | PLAY labels | Moulded/Machined: PLAY ↔ PAUSE label swap + lamp; Piano: PLAY latches down while on air. **APPROVED (Phase 1, 2026-10-24)** (Piano latch = Phase 2) |
| D7 | Volume | Segmented fader on top of the native range input; wheel adjusts; rotary knob deferred. **APPROVED (Phase 1, 2026-10-24)** |
| D8 | Song line | LCD line 2 shows the song permanently (no 8 s alternation) in compact/wide; mini keeps alternation. **APPROVED (Phase 1, 2026-10-24)** |
| D9 | PWR LED | Merge into NET (remove dead PWR) — or give PWR a meaning ("audio engine OK"). **APPROVED (Phase 0, 2026-10-24): remove the PWR LED, keep NET.** |
| D10 | Piano height cost | Accept +18 px for Piano skins (5.6 rows at 430×660). **APPROVED (Phase 2, 2026-10-24)** |
| D11 | Wide layout | B2 (full-width LCD above panes) as the later Phase 4; not B1. **APPROVED (Phase 4, 2026-10-24)** |
| D12 | Versioning | Phase 0 → v1.7.0, Phase 1 → v1.8.0, Phase 2 → v1.9.0. |
| D13 | Skin refinement order | WALNUT → SUNSET → CRT → FIELD → BOOMBOX → GAME KID. **APPROVED (Phase 2, 2026-10-24)** |
| D14 | One-accent rule | Accent reserved for live/active elements (active tab, keyboard cursor, latched keys); volume readout uses text color. **APPROVED (Phase 1, 2026-10-24)** |
| D15 | Key icons | Pixel icons plus text labels (labels may drop on narrow keys). **APPROVED (Phase 1, 2026-10-24)** |

## Awaiting approval (ask the user)

- Phase 3: LOG tab, preset-step media keys, N2-conditional live-resume.
  Phase 4: D11 (B2 wide layout).
- Phases 1–2 executed 2026-10-24 (D2–D8, D14, D15; D1, D10, D13 recorded
  above). Phase 0 bookkeeping resolved 2026-10-24 (Round 7 = `655fffa`,
  Phase 0 = `9da6f61`).
- Whether to bump to v1.7.0/v1.8.0/v1.9.0 and tag (D12 — only on the
  user's "bump and tag").
- Whether `docs/design/**` should be committed (currently untracked), and
  whether the user's uncommitted AGENTS.md pointer block (2026-10-24) is
  committed as-is.

## Rejected / out of scope

Centered chassis; Direction C as the main UI; rotary knob as the default;
recording, alarm, EQ, accounts, cloud sync (ROADMAP §9).
