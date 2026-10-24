# Phase rules — mandatory for every agent, every phase

These rules exist so Direction A is implemented exactly as planned without
the original designer reviewing each step. The user decides whether to
accept each phase's output. When a rule conflicts with convenience, the rule wins.

## 0. Sources of truth (in priority order)

1. The user's explicit message for the current phase.
2. `AGENTS.md` hard invariants (repo root).
3. `docs/design/direction-a/DECISIONS.md` — only decisions marked approved by the user.
4. `IMPLEMENTATION-PLAN.md` (scope, files, tests) and `DESIGN-SPEC.md`
   (dimensions, states, colors).
5. The PNG boards in `designs/png/` — visual intent only, never copied code.

If two sources disagree, stop and ask. Do not pick one yourself.

## 0.5 Phase → decision bundles

When the user writes **"Phase N approved"**, that approves the decisions
bundled with Phase N below, **at their recommended defaults in
DECISIONS.md**, unless the user's message overrides one ("Phase 1 approved,
but D9 = …"). An override always wins. Decisions from other phases stay
unapproved.

| Phase | Bundled decisions and choices |
|---|---|
| 0 – fixes (v1.7.0) | D9 = remove the PWR LED, keep NET. First run `npm run test` and commit the existing Round 7 work as its own commit ("Round 7: full-width visualizer + compact usability"). Fix N1 in this phase. Regenerate `docs/*.png` at the end. Palette changes are the minimum needed to pass the contrast test. |
| 1 – faceplate, layout, presets (v1.8.0) | D2, D3, D4, D5, D6, D7, D8, D14, D15 |
| 2 – materials and skins (v1.9.0) | D1, D10, D13 |
| 3 – listening features | LOG tab; media next/previous step presets; live-resume after a long pause **only if** the user reported N2 confirmed (otherwise skip it and list it under "Found, not fixed") |
| 4 – B2 wide layout (optional) | D11 |

D12 (version numbers) is applied only when the user says "bump and tag".
Record each approved decision as "APPROVED (Phase N, <date>)" in
DECISIONS.md as part of that phase.

## 1. Before starting a phase

- The user must name the phase explicitly ("Phase 0 approved"). No phase
  starts on inference, and finishing one phase never authorizes the next.
- Run `git status --short`, `git log --oneline -3`, `npm run test`.
  Report any difference from the previous phase's end state.
- List the decisions bundled with this phase (§0.5) and any overrides from
  the user's message. If the phase needs a decision that isn't bundled with
  it and the user hasn't approved it, stop and ask.
- Write a short checklist of the phase's scope items, copied from
  IMPLEMENTATION-PLAN.md, and work only from that list.

## 2. While working

- **Scope lock:** implement only the items listed for the approved phase.
  If you discover another bug or improvement, write it under "Found, not
  fixed" in your report; do not fix it.
- **No redesign:** don't change dimensions, colors, fonts, labels or
  behavior beyond what DESIGN-SPEC.md specifies for this phase. If the spec
  is impossible or wrong, stop and ask.
- **Preserve user preferences** (DECISIONS.md "Established"): the radio
  fills the window; the visualizer is full-width and mirrored; mini stays
  400×250 and useful; STOP behavior is unchanged; keyboard navigation stays contextual.
- **AGENTS.md invariants are absolute:** no frameworks or bundlers, user
  content via `textContent`, playback only via `rr:play`, ids defined in
  `dom.js` and `index.html` together, themes as data, new localStorage keys
  only in `state.js LS`, polling over Tauri events, acyclic module graph.
- Small steps: after each scope item, run `npm run test`. Never leave the
  suite red. Never delete or weaken an existing test to make it pass; you
  may only update a test whose asserted layout the approved phase
  intentionally changes, and you must say so in the report.
- Do not touch Rust (`src-tauri/`) unless the phase lists it.
- Do not install or upgrade dependencies.
- **Forbidden without explicit user permission:** `npm run build`,
  `npm run dev`, restarting the user's app, `git push`, creating, moving
  or deleting tags, bumping versions, rewriting history, or touching files
  outside the repo.

## 3. Finishing a phase

- `npm run test` must pass completely, and `git diff --check` must be clean.
- Check every acceptance criterion of the phase in IMPLEMENTATION-PLAN.md
  and mark each one PASS, FAIL or NEEDS NATIVE CHECK, with evidence (test
  name, measured px, file:line).
- Commit once for the phase only if all tests pass; message
  `Phase N: <summary>`. No push, no tag. A version bump happens only if the
  user asked for it.
- Update `docs/design/direction-a/CURRENT-STATE.md` (HEAD, what changed,
  what's next) and append a dated entry to `HANDOFF.md`.
- Then STOP. Do not begin the next phase.

## 4. Phase report (required format)

```
PHASE N REPORT
Scope items: [each item -> DONE / NOT DONE (why)]
Acceptance criteria: [each -> PASS / FAIL / NEEDS NATIVE CHECK + evidence]
Tests: <count passed>/<total>; tests added; tests changed (and why)
Files changed: <list>
Deviations from spec: none | <each, with reason>  (should be none)
Found, not fixed: <list>
Native checks for the user: <numbered, with exact steps>
Decisions needed before the next phase: <D-numbers>
Commit: <hash> (not pushed)
```

## 5. When to stop and ask instead of continuing

- A needed decision isn't approved.
- The spec and the code reality disagree, or a measurement can't be met.
- A fix would require changing Rust, dependencies or an AGENTS.md invariant.
- Tests fail for reasons outside the phase scope.
- Anything would delete or overwrite the user's uncommitted work.
