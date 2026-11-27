# Execution — Fable as orchestrator

Revision 3 (2026-11-16). How the scope in [PLAN.md](PLAN.md) §1 would be
carried out. **Proposed, not authorised.** Nothing in this file is running.

## 1. Roles

| Role | Does | Does not |
|---|---|---|
| **Orchestrator** (Fable, the main session) | Cuts tasks, hands them out, reviews every diff, re-runs every acceptance check itself, integrates, sends back or fixes, keeps checkpoints and the status log, decides when a gate is green, talks to the user | Hand out a task without owned files and acceptance criteria; accept a subagent's "done" as evidence; commit or push |
| **Subagents** (fresh agents, one bounded task each) | Implement or test exactly their task inside their owned files; report in the fixed format | Edit files they do not own; run git commands that change state; change scope; touch optional items; install anything; build or run the app |
| **Reviewer subagent** (independent, read-only) | At each phase gate, reviews the whole phase diff for correctness and invariant violations | Edit |
| **User** | Authorises the plan once; answers unresolved decisions when they become relevant; runs two native milestones; accepts the result; authorises any commit or push | Is not asked to approve each phase |

## 2. Task cards

Every task is a card with these fields; a card missing one is not handed out.

```
ID / title
Goal            the user-visible or structural outcome, one or two sentences
Owns (write)    exact files or folders — the only places it may edit
Reads           files to read first: AGENTS.md, the named sections of
                docs/design/skin-evolution/*.md, the relevant preview HTML/PNG
Must not touch  named neighbours it will be tempted to edit
Depends on      task ids that must be integrated first
Interface       exact exports / state fields / events to provide or use
Acceptance      commands and observable results the orchestrator can re-run
Tests to run    the targeted spec files it may run while working
Out of scope    explicit non-goals
Report          files changed · tests added · commands run with output tail ·
                deviations · found-not-fixed
```

A task that needs a change outside its owned files stops and reports the
need; the orchestrator makes that change or re-cuts the tasks.

## 3. Working without commits

Default E2: **no commits and no pushes until the user explicitly authorises
them.** Everything below follows from that.

### 3.1 One shared working tree; the design folder stays put

- All work happens in the repository's working tree. **No git worktrees**:
  a worktree is cut from a commit, so it would contain neither the
  uncommitted work of earlier tasks nor the untracked design folder.
- `docs/design/skin-evolution/` stays exactly where it is, untracked.
  Every subagent reads it directly (it is in the same tree); task cards cite
  the sections and previews to read. Nothing needs to be committed for it to
  be available.
- The folder is protected: subagents never own any path under it. Only the
  orchestrator writes there, and only `STATUS.md`, `validation/` and the
  closing updates.
- **Forbidden git commands** for everyone, because they can destroy
  uncommitted or untracked work: `git clean`, `git stash` (any form),
  `git reset --hard`, `git checkout -- <path>` / `git restore` on files
  outside the task being rolled back, `git switch`/`checkout` to another
  branch, `git commit`, `git push`, `git rebase`, `git merge`, `git tag`.
  Allowed: `git status`, `git diff`, `git log`, `git show`, `git archive`
  (read-only export of the original source for re-baselining).
- No branch is created. When the user later authorises commits, they choose
  the branch and the commit granularity; `STATUS.md` records the task
  boundaries so the work can be committed per task or per phase.

### 3.2 Checkpoints instead of commits (default E6)

- After each task is integrated and verified, the orchestrator writes a
  checkpoint to `.checkpoints/<task-id>/`: `git diff --binary HEAD` as a
  patch, a copy of every new untracked file outside the design folder, and
  the test summary.
- `.checkpoints/` is listed in `.git/info/exclude` — a local, untracked
  setting, so `.gitignore` and every tracked file stay unchanged.
- Rolling back a failed task = restoring its **owned files** from the
  previous checkpoint. Because ownership is exclusive, this cannot disturb
  another task's work.
- The checkpoints also give the user a per-task record to review before
  authorising any commit.

### 3.3 Parallel work in one tree

Parallel tasks share the tree, so isolation comes from rules, not from git:

1. **Disjoint ownership.** Two tasks run in parallel only if their "Owns"
   sets do not intersect and neither edits a file the other imports from
   during the task (interfaces are frozen first).
2. **Targeted tests only while parallel.** A subagent runs just the spec
   files on its card. It never runs the full suite or the baselines while
   another task is active, because another task's half-finished files would
   make the result meaningless.
3. **Quiet integration points.** When every task in a parallel group has
   reported, the orchestrator — with no subagent active — reviews each diff,
   runs the full suite and the baselines once, then writes the checkpoints.
4. **One writer per file, always.** Shared files (`index.html`, `state.js`,
   `main.js`, `style.css`, `package.json`) have a single named owner task;
   everyone else requests changes through the orchestrator.
5. **A failed task does not hold the group.** Its owned files are restored
   from the checkpoint and the task is re-run; the others integrate.

## 4. Task graph and file ownership

`∥` parallel (rules in §3.3) · `→` sequential.

### Phase 0 — baseline and validation

| Task | Owns | Acceptance |
|---|---|---|
| T0.1 Deterministic baselines | `tests/baseline/**` (spec, capture stylesheet, manifest, snapshots) | PLAN §4: every input pinned; captured from unmodified source; three consecutive runs with zero differing pixels; environment manifest written |
| T0.2 Content fixtures | `tests/fixtures/content/**` | PLAN §5.1 cases as mock-API payloads and seeded-storage sets |
| T0.3 R1 favourites cap | `app/js/state.js` (`toggleFavorite` only), `tests/fixes.spec.mjs` | A test that fails on the current code and passes after |
| T0.4 R2 stall watchdog | `app/js/audio.js` (watchdog only), `tests/fixes.spec.mjs` | Reproduced with stubbed media events, then fixed. **Not reproduced → no code change**, recorded |
| T0.5 Proxy validation V1 | `docs/…/validation/PROXY.md` (written by the orchestrator from the subagent's findings); test-only code under `src-tauri` if E4 | Each open question answered with evidence; **no change to proxy behaviour** |

T0.1 runs **first and alone** (the baseline must come from untouched
source). Then T0.2 ∥ T0.5 ∥ (T0.3 → T0.4).

### Phase 1 — engine split (CLASSIC only, no visible change)

| Task | Owns | Depends | Acceptance, beyond the Phase 1 gate |
|---|---|---|---|
| T1.1 Engine state foundation | `app/js/engine/state.js`, `tests/engine-state.spec.mjs`; additive hooks in `audio.js` | Phase 0 | Snapshot correct in all four states, on title arrival, volume, mute; DOM-held facts (ARCHITECTURE §2.2) exist as fields |
| T1.2 Transport | `audio.js` → `engine/player.js`, `skins/classic/lcd.js` | T1.1 | No `el.` or `dom.js` import in `engine/player.js`; `online` retry reads engine state |
| T1.3 Sleep + SFX | `sleep.js` → `engine/sleep.js` + `skins/classic/sleep.js`; `sfx.js` | T1.1 | `sleep.getState()`; SFX gate reads it; the three sleep tests pass unedited |
| T1.4 Service | `service.js` → `engine/library.js` + `ui/panels.js` | T1.1 | Import sets volume through the player, not a DOM event; backup v2 byte-identical |
| T1.5 Search | `search.js` → `engine/search.js` + `skins/classic/searchbar.js` | T1.2 | `hasMore`, `status`, `countries`, `tags`, `filtersFailed` in state; latest-query-wins and timeout tests pass unedited |
| T1.6 Lists and presets | `render.js` → `engine/presets.js`, `ui/stationlist.js`, `skins/classic/rows.js` | T1.5 | Preset step/store/clear callable with no DOM; one owner of the STATIONS counter |
| T1.7 Analyser | `visualizer.js` → `engine/analyser.js` + `skins/classic/bars.js` | T1.2 | Fail-safe unchanged; one animation-loop owner |
| T1.8 Window, keys, boot | `bridge.js`, `main.js`, `dom.js` → `engine/window.js`, `engine/keys.js`, `skins/classic/chrome.js` | T1.2–T1.7 | Arrow-key routing asks `keyContext()`; poll rates unchanged |

T1.1 → (T1.2 ∥ T1.3 ∥ T1.4) → T1.5 → T1.6 → T1.7 → T1.8.

### Phase 2 — host, geometry, DECK

| Task | Owns | Depends | Acceptance |
|---|---|---|---|
| T2.1 Window profile (Rust) | `src-tauri/src/main.rs`, `tauri.conf.json` (minimum size only), `capabilities/default.json` | Phase 1 | G1–G4, G7; profile kinds: resizable, fixed, height-only, single-size; CLASSIC's profile equals today's numbers |
| T2.2 Skin host | `app/js/skinhost.js`, `index.html` (wrapper + `#skinRoot` only), `state.js` (new `LS` keys only), `tests/skin-host.spec.mjs`, `tests/fixtures/skins/**` | Phase 1 | Every row of ARCHITECTURE §6.3 and every test in §6.4 |
| T2.3 Shared widgets | `app/js/ui/**`, `app/ui.css` | Phase 1 | List `rows` and `grid` modes; panels; rotary knob; DEVICE row in SERVICE (PLAN §4.4) |
| T2.4 Skin test kit | `tests/skin-kit/**` (parity, continuity, text/content, scaling, geometry, motion suites, parameterised by skin id) | T2.2 contract | Runs PLAN §1.3 for any registered skin from one list |
| — freeze the skin contract — | | | |
| T2.5 DECK | `app/js/skins/deck/**` | freeze | CONCEPTS §5; PLAN §1.3 |
| T2.6 Drawer geometry | `engine/window.js` (drawer part) | T2.1, T2.2 | G5, G6 against stubbed work areas (PLAN §5.3) |

(T2.1 ∥ T2.2 ∥ T2.3) → freeze → (T2.4 ∥ T2.5) → T2.6 → integrate.

### Phase 3 — PLATTER

T3.1 PLATTER (`app/js/skins/platter/**`) — CONCEPTS §3, PLAN §1.3, square
mini. Registering it in the skin list is the orchestrator's one-line edit.
→ **Milestone M1** (non-blocking for Phase 4, default X15).

### Phase 4 — RACK ∥ FLIP

| Task | Owns | Acceptance |
|---|---|---|
| T4.1 RACK | `app/js/skins/rack/**` | CONCEPTS §2; PLAN §1.3; 440×28 shade mini; height-only resize; collapsible modules |
| T4.2 FLIP | `app/js/skins/flip/**` | CONCEPTS §6; PLAN §1.3; single size; no alarm affordance |

T4.1 ∥ T4.2 — separate folders, frozen contract, no engine change. If either
needs an engine or widget change, it stops and reports.

### Phase 5 — TIMBER

| Task | Owns | Depends | Acceptance |
|---|---|---|---|
| T5.1 Dial tuning in the engine | `app/js/engine/dial.js`, `tests/dial.spec.mjs` | Phase 4 | Stepping through N stations opens **one** stream after the rest delay; bands map to presets / favourites / current results; additive — no existing snapshot field changes |
| T5.2 TIMBER | `app/js/skins/timber/**` | T5.1 | CONCEPTS §4; PLAN §1.3; no frequency numbers; log card; dial-strip mini |

T5.1 → T5.2 → closing documents → **Milestone M2**.

## 5. Review, verification, rework, progression

For every task, in order:

1. **Ownership check** — `git status` / `git diff --stat` against the card.
   A file outside "Owns" rejects the task.
2. **Diff review** by the orchestrator: AGENTS.md invariants; user content
   only via `textContent`; no new dependency; no storage key outside
   `state.js LS`; no engine → UI import; nothing from the optional list; no
   edited or weakened existing test; no changed baseline.
3. **Acceptance** — the orchestrator re-runs the card's commands itself.
4. **Integrate** — at a quiet point (§3.3): full suite + baselines, then a
   checkpoint and a `STATUS.md` entry.
5. **Rework** — findings go back to the same subagent with the failing
   evidence. After two failed rounds the orchestrator fixes it directly or
   re-cuts the task; a third failure on the same gate stops for the user.

At each phase gate an independent reviewer subagent reads the whole phase
diff; confirmed findings are fixed before the gate counts as green.

**Automatic progression:** when a phase's gate (PLAN §3) is green, the next
phase starts. The orchestrator posts a short status note and continues. It
does not ask for approval between phases.

`docs/design/skin-evolution/STATUS.md` is the running log: task, state,
checkpoint, evidence, open findings — enough for anyone to resume.

**Tests are never bent to pass.** No existing test file is edited, skipped
or loosened; no baseline is re-captured to hide a difference; no threshold
or mask is added. The single planned exception is the SERVICE-panel
baseline (PLAN §4.4), handled as a recorded intentional change.

## 6. When the user is needed

The work pauses and asks only for:

1. **Authorisation to start** (PLAN §1 with the defaults in §7a).
2. **Anything optional** (PLAN §1.4) — never started on inference.
3. **A change to what the user sees or relies on that the plan does not
   describe**: a layout that cannot meet the text floors at its specified
   size; a parity item a skin cannot honestly provide; any change to
   CLASSIC beyond the DEVICE row; an existing test that the DEVICE row
   makes false.
4. **A proxy change** — after V1, per X13.
5. **A gate that will not go green** after the rework limit, or a fix that
   needs an invariant changed beyond X7.
6. **Anything destructive or outward-facing:** commit, push, tag, version
   bump, `npm run build`, `npm run dev`, restarting the app, installing or
   upgrading a dependency, deleting or migrating user data, any forbidden
   git command (§3.1), touching files outside the repo.
7. **The native milestones** M1 (DECK + PLATTER) and M2 (all five) — a
   checklist for the user. M1 does not block Phase 4.

It does not ask for: phase-to-phase progress, task ordering, added tests,
refactor details inside the approved architecture, or rework.

## 7. How completion is judged

**Complete (automated)** — all of:

- Every task in §4 integrated, with a checkpoint and `STATUS.md` evidence.
- `npm run test` green, including: the 46 original tests **unedited**; every
  CLASSIC baseline pixel-identical except the recorded SERVICE-panel change;
  engine-state, host fault-injection, overlap and dial specs; and the skin
  kit (PLAN §1.3) for **each of DECK, PLATTER, RACK, TIMBER, FLIP** —
  parity, honest-control, continuity across all skin pairs, failure
  recovery, text and content fixtures at four display scales, geometry,
  reduced motion, per-skin baselines.
- `git diff --check` clean; `cargo clippy` clean (if E4).
- Grep gates: no `dom.js` or skin import under `app/js/engine/`; no
  `innerHTML` with user content; `package.json` and `Cargo.toml`
  dependencies unchanged.
- CLASSIC is the default with `rr.skin` absent; all six themes selectable;
  every failure path ends in CLASSIC.
- Nothing from the optional list is in the diff.
- No commit, push, tag or build was made.
- AGENTS.md, HANDOFF.md and this folder describe what was built; the final
  report lists deviations and found-not-fixed items, including the
  report-only CLASSIC content findings.

**Accepted** — the user has built or run it and passed the M2 checklist: a
station keeps playing through switches among CLASSIC and all five skins;
each skin's full, drawer and mini sizes at the user's display scale; a
long-named, a non-Latin and a no-metadata station in each; tray, mini,
close-to-tray; all six CLASSIC themes as before; hidden-window CPU. Only the
user can declare this.

Commits, version, tag, release build and push follow acceptance, each only
when the user says so.

## 8. Relationship to PHASE-RULES.md

`docs/design/direction-a/PHASE-RULES.md` says no phase starts without the
user naming it and every phase ends with a commit and STOP. For this plan
only, three points are replaced: phases advance on green gates (E1); there
is **no per-phase commit** (E2 — checkpoints instead); and there is no stop
between phases. Everything else still applies: scope lock, no redesign,
AGENTS invariants absolute, never weaken a test, no dependency changes, the
forbidden-without-permission list, and stop-and-ask when spec and reality
disagree. If E1 is not accepted, the same tasks run with a stop after each
phase.
