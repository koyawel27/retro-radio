# Skin evolution — start here

Exploration and plan for the next major version of RADIO-TRON 3000: skins
that are **different devices**, not recolours of one layout. First written
2026-11-16 against `main` @ `38c5510` (v2.0.0 + two small follow-ups, tree
clean); revision 2 after review; **revision 3** adds the five-skin scope,
the no-commit workflow, deterministic baselines and the content/scaling
verification plan (PLAN.md, EXECUTION.md).

**Status: planning only. Nothing is approved. No production file was
changed** — `app/`, `src-tauri/`, `tests/`, `package.json` are untouched, and
nothing was built, installed, committed or pushed. This folder is new and
untracked.

## Read in this order

1. [FEASIBILITY.md](FEASIBILITY.md) — what exists, what Spotifast is, and the
   kinds of work kept separate: custom skins, Winamp-inspired design, real
   legacy-skin import, **essential window geometry (§6a) vs optional
   transparency (§6b)**.
2. [CONCEPTS.md](CONCEPTS.md) — five device concepts, the honest control
   map, and the measured text fit.
3. [ARCHITECTURE.md](ARCHITECTURE.md) — one engine, many presentations; the
   **interface dependency map** (§2); the **CLASSIC guarantee** (§4);
   **failure recovery and overlapping switches** (§6).
4. [IMPROVEMENTS.md](IMPROVEMENTS.md) — other findings. The proxy section
   lists what the code shows, what still needs a test, and prescribes no fix.
5. [PLAN.md](PLAN.md) — proposed scope (all five skins; DECK + PLATTER as
   the first milestone), gates, deterministic CLASSIC baselines (§4),
   content and display-scale verification (§5), decisions, and the
   authorisation statement (§9).
6. [EXECUTION.md](EXECUTION.md) — how the work would run with Fable as
   orchestrator: task cards, file ownership, one shared working tree with
   **no commits** and local checkpoints, parallel vs sequential, review and
   rework, automatic progression, when the user is needed, how completion
   is judged.

## What changed in revision 2

| Review finding | Where it is addressed |
|---|---|
| Tiny labels in the previews | All five previews raised to the floors; an automated audit measures floors, clipping and overflow: `previews/png/TEXT-AUDIT.md` — 175 findings before, **0 after**. Layout changes this forced are listed in CONCEPTS (short state word in chips, two-line plaque on TIMBER, numbered ticks in TIMBER's mini, shorter record label on PLATTER). |
| Separate geometry from transparency | FEASIBILITY §6a / §6b; transparency removed from scope and from every phase; PLATTER's mini is square |
| Recovery for failed skin loading and overlapping switches | ARCHITECTURE §6 (transaction, latest-wins queue, failure table, boot marker, fault-injection tests) |
| "No song title received" | Previews, sim, CONCEPTS §0 rule 6, ARCHITECTURE §3 (`song: null` carries no claim), IMPROVEMENTS U5 |
| Validate proxy concerns first; custom streams | IMPROVEMENTS Security: read-established vs not established, legitimate uses to keep, remedies ranked by harm, validation task V1, no change without X13 |
| Map all interface dependencies incl. search and sleep | ARCHITECTURE §2 (per module, DOM-held state, events, what every skin must supply) |
| Keep CLASSIC and its six themes | ARCHITECTURE §4; PLAN gates (unmodified tests + pixel baselines) |
| Fable as orchestrator, auto-advance | EXECUTION.md; PLAN §3 gates and §6 decisions |

## Previews

Open `previews/index.html` in any browser (offline, no server needed).

| Path | What |
|---|---|
| `previews/index.html` | Gallery |
| `previews/rack.html` | RACK — Winamp-inspired modular player |
| `previews/platter.html` | PLATTER — turntable |
| `previews/timber.html` | TIMBER — wooden analog receiver |
| `previews/deck.html` | DECK — cassette boombox |
| `previews/flip.html` | FLIP — desk flip-clock radio |
| `previews/sim.css`, `sim.js` | Shared page chrome and the fake player state |
| `previews/png/*.png` | Renders: `<name>.png` (on air), `-standby/-tuning/-nosignal`, `-notitle`, `-browse`, `-mini`, `-page` |
| `previews/png/TEXT-AUDIT.md` | Result of the text floor / fit audit |
| `previews/tools/export.mjs` | Regenerates the PNGs and the audit (exit code 1 on any finding) |

Each page has a bar at the top: transport state and "song title received:
yes/no". The HTML files are the editable source — plain HTML and CSS, one
file per concept, no build step.

```bash
node docs/design/skin-evolution/previews/tools/export.mjs
```

(Uses the existing `@playwright/test` dev dependency; nothing is installed.)

## What is simulated and what is verified

| Claim | Status |
|---|---|
| The previews render with no page errors in Chromium at 1280 px | **Verified** (export.mjs, 2026-11-16) |
| Every preview label meets the font floors and fits, in all four states and the no-title case | **Verified in Chromium** for the sample data (TEXT-AUDIT.md, 0 findings). Not verified for real station names, other display scales, or WebView2 |
| The previews look the same in the Tauri WebView2 window | **Not verified** |
| Anything in a preview plays audio or talks to the app | **Simulated** |
| Statements about current app behaviour (file:line references), including the dependency map | **Read from source** at `38c5510`; not re-tested by running the app |
| R1 (49th favourite lost), R2 (stall stays on TUNING) | **Read / concern** — to be reproduced by a failing test before any fix |
| Proxy exposure to web pages | **Not validated** — code facts only; see IMPROVEMENTS |
| `npm run test` still passes | **Not run** — no production file changed |
| Window profile and transparency behaviour on this machine | **Not verified** — geometry reuses calls mini makes today; transparency is out of scope |
| A skin switch does not interrupt audio | **Design claim** — proven or disproven by the continuity spec in Phase 2 |
| Winamp `.wsz` format details | **From memory**; verify before any import work |

## Relationship to Direction A

Direction A is complete and closed (v2.0.0, native pass 2026-10-24). Its
planning text is history. CLASSIC — the full-width radio with its six
themes — stays the default and keeps its behaviour. Earlier constraints
reopened here, each a labelled decision in PLAN §6:

- "The radio fills the window" and "mini stays 400×250" remain true for
  CLASSIC; device skins have fixed geometry and their own mini size (X3).
- "DOM ids are the JS↔HTML contract" remains true for CLASSIC; engine code
  stops importing `dom.js` (X7).
- PHASE-RULES "approval per phase, commit, stop after each phase" would be
  replaced for this plan only by automated gates (E1) and no commits until
  authorised (E2). Every other phase rule stays.
