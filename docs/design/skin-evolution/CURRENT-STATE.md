# Current state — skin evolution (recorded 2026-11-22)

## Git
- Branch `main`, HEAD `38c5510` (v2.0.0 + follow-ups). **Nothing committed** —
  all skin-evolution work is in the working tree (modified tracked files +
  untracked new files), per the user's rule: no commits/pushes/tags/version
  bumps until explicitly authorised.
- Local checkpoints of every integrated step: `.checkpoints/` (git-excluded
  via `.git/info/exclude`): `T0.1 … P0-gate, T1.x, P1-gate, P2-int1,
  P2-gate, P3-gate, …, final`.

## What exists
- **Engine** (`app/js/engine/*`): no DOM; snapshot + events; player, analyser,
  search, presets, sleep, library, window (Tauri, profiles), keys, dial.
- **CLASSIC**: the original radio, markup unchanged, six themes, default.
  One intentional change: a DEVICE row at the bottom of SERVICE.
- **Device skins** (registered, selectable via SERVICE → DEVICE):
  DECK (cassette boombox), PLATTER (turntable), RACK (Winamp-inspired
  modular), FLIP (desk flip-clock), TIMBER (wooden receiver with a real
  tuning dial).
- **Rust**: window profiles per skin (`set_window_profile`,
  `get_window_geometry`, `set_window_height_delta`), remembered geometry,
  CLASSIC numbers unchanged; proxy unchanged (test-only module appended).
- **Fixed bugs**: 49th favourite silently lost; mid-stream stall stuck on
  TUNING (+ a stale watchdog after pause/resume); reduced-motion switch not
  applied during playback; mini poll race; several skin-review findings.

## Tests
`npm run test` — see STATUS.md "Final gate" for the last full numbers.
Rust: `cd src-tauri && cargo test --offline && cargo clippy --offline --all-targets`.

## Open for the user
1. **M1 / M2 native checklists** (`milestones/`) — never run in the real app yet.
2. **ADD STATION at 48 favourites** shows "ADDED ✓" without saving (CLASSIC-visible fix needs approval).
3. **Proxy X13** — browser reachability untested (`validation/PROXY.md`).
4. **Commit / version / tag / release build** — only on the user's word (X10).
5. Shift+1…8 preset storing may not work on a real keyboard (Shift+1 = "!") — check in M1.
