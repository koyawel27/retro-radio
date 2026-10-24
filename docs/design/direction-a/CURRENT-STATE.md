# Current state (recorded 2026-10-24, after Phase 3)

## 1. Git

- Branch: `main`; HEAD: the Phase 3 commit ("Phase 3: listening features")
  on top of `0098d78` (Phase 2), `cb449ef` (Phase 1), `9da6f61` (Phase 0)
  and `655fffa` (Round 7).
- No remote configured (local git only). Nothing pushed.
- Tags: v1.2.0–v1.6.0 unchanged. Package/tauri/Cargo version: **1.5.0** —
  bumps + tags happen only on the user's "bump and tag" (D12). The release
  exe was rebuilt after Phase 3 with the user's explicit permission.

## 2. Working tree

- `M AGENTS.md` — the USER's uncommitted pointer block (2026-10-24) plus
  the agent's Phase 1–3 doc updates layered on the same file.
- `?? docs/design/` — this folder, still untracked (user's call).
- Nothing else dirty.

## 3. What Phase 3 changed

- **LOG tab** (4th tab): `rr.songs` in `state.js LS` (`addSong`: newest
  first, cap 50, `{t, s, at}` records), pushed from `audio.js applyTitle`;
  `renderLog()` shows ♪ title / station · HH:MM; clicking copies the title
  (`COPIED ✓` status flash). No clear button (out of scope; cap bounds it).
- **Media prev/next → preset step**: mediaSession previoustrack/nexttrack
  call `stepPreset(±1)`.
- **N2 live-resume: SKIPPED** per the bundle rule (user never reported N2
  confirmed) — see Found, not fixed.
- **Fixed a Phase 1 regression** discovered here: the Phase 1 stylesheet
  rewrite had dropped the `.tab`/`.tab.active`/`.tab-count` rules (tabs
  were unstyled browser buttons since Phase 1). Restored per DESIGN-SPEC;
  the compact FILTER toggle is now the spec's bare ▾ (label dropped) so
  four tabs + the search box fit at 430 px (search ≥80px again).
- Tests 38 → **40** (LOG tape/copy/cap; media handlers registered +
  stepping; tauri-sim title→tape assert).

## 4. Open items

- Native checks owed by the user on the rebuilt exe: Phase 3 (LOG tab
  fills as songs arrive, click-to-copy, media prev/next keys skip
  presets), Phase 2 (six skins/materials), Phase 1 (faceplate/slots/mini
  seek), Phase 0 (N1 auto-play relaunch first, N2, N3, N4).
- **N2 remains unverified**: pause 2+ min → resume. If it plays stale
  audio, say "N2 confirmed" and the live-resume (re-tune when paused
  > ~30 s) can be added in a later phase.
- Phase 4 (optional B2 wide layout, D11) NOT approved. Phase 3's D-bundle
  is now fully applied (no D-numbers were attached to it).
- Found, not fixed: LOG tab has no clear button; `rr.songs` is not part of
  the SERVICE backup (v2 covers favorites/history/presets/volume/theme);
  docs/*.png still show the pre-Phase-1 layout; <select> popups are native
  WebView2 chrome.
- Stations without ICY metadata never show titles (station limitation).

## 5. Before implementing — re-check

```bash
git status --short
git log --oneline -5
git tag -n1
git diff --stat
npm run test
```

- Confirm HEAD is the expected phase commit and the working tree matches
  §2; if not, read the new diff and tell the user what changed.
- Re-read `AGENTS.md` and `PHASE-RULES.md`; re-check remaining bugs still
  exist (line numbers may have moved).
- Never build, restart the app, push, tag or bump versions without the
  user's explicit word.
