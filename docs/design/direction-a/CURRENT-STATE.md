# Current state (recorded 2026-10-24, after Phase 4 — Direction A complete)

## 1. Git

- Branch: `main`; HEAD: the **v2.0.0 release commit** on top of:
  `2f6eaf2` (Phase 4 B2) ← `0b57c5a` (design package + docs) ←
  `c026c5b` (screenshots) ← `8d7ea31` (Phase 3) ← `0098d78` (Phase 2) ←
  `cb449ef` (Phase 1) ← `9da6f61` (Phase 0) ← `655fffa` (Round 7) ←
  `7e116f9` (v1.6.0 revert).
- Tag **`v2.0.0`** points at the release commit (Phases 0–4 in one
  milestone; D12's per-phase numbering was superseded).
- No remote configured (local git only). Nothing pushed.
- Package/tauri/Cargo version: **2.0.0**. Working tree clean.

## 2. What shipped in v2.0.0 (Direction A, all phases)

- **Phase 0**: contrast/legibility fixes (full 4.5:1 palette audit
  enforced by test), stable emergency ids, SCAN feedback, key hover,
  favicon slots, N1 auto-play proxy race fixed, PWR LED removed.
- **Phase 1**: faceplate shell (one-row titlebar + SKIN button, LCD song
  line, FILTER ▾ drawer + chips, wide table rows, list footer, one-row
  status bar), stable P1–P8 preset slots (`rr.presets`, right-click/hold/
  Shift+n to store), FAVES tab, mini seek row + mini bars, segmented
  `--vol` fader with wheel, data-state transport lamps.
- **Phase 2**: materials per skin — moulded (CRT/FIELD), machined
  (WALNUT/SUNSET: brushed metal, VFD + annunciators), piano
  (BOOMBOX/GAME KID: latch keys, VU ladder, dot-matrix LCD); visualizer
  fill modes; `lcd-err`; every pair at the full numeric bar.
- **Phase 3**: LOG tab (`rr.songs`, last 50, click to copy), media
  prev/next → preset step. N2 live-resume SKIPPED (never confirmed).
- **Phase 4**: B2 wide layout ≥900 px — full-width LCD, 360 px left
  column (column faceplate, presets 4×2, TAPE LOG), browse table right
  (~9 rows at 1280×720).
- Tests: **41/41**. Release exe + NSIS installer rebuilt at 2.0.0.
- All Direction A decisions D1–D15 are recorded APPROVED in DECISIONS.md.

## 3. Open items

- **The whole Direction A plan is implemented.** Remaining roadmap work
  lives in ROADMAP.md (F1 GitHub + CI is the headline backlog item —
  needs the user's account/public-private decision).
- Native checks: **PASSED by the user on the final exe, 2026-10-24** (one
  combined pass over N1 AUTO-PLAY relaunch, N2 long-pause resume — result
  clean, so the skipped live-resume stays skipped — N3 hidden CPU, N4 8px
  legibility, plus per-phase passes: P1 faceplate/slots/mini seek, P2 six
  materials, P3 LOG/media keys, P4 B2 columns at ≥900). Direction A is
  fully closed.
- Post-v2.0.0 additions: D9 ADD STATION (custom favorites by stream URL,
  SERVICE panel) and the RETRY button moved into the status bar; both
  native-approved.
- Known deferred: LOG clear button; `rr.songs` excluded from backup v2;
  `<select>` popups native WebView2 chrome.
- Stations without ICY metadata never show titles (station limitation).

## 4. Before implementing anything new — re-check

```bash
git status --short
git log --oneline -5
git tag -n1
git diff --stat
npm run test
```

- Re-read `AGENTS.md` and (for any Direction-A follow-up) PHASE-RULES.md.
- Never build, restart the app, push or retag without the user's word.
