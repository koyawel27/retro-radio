# Direction A handoff — start here

This folder preserves a design exploration and implementation plan for
RADIO-TRON 3000 so a new agent (for example GLM in ZCode) can resume
**without the original Claude conversation**.

**Status: design selected (Direction A), implementation NOT authorized.**
Do not edit app code until the user explicitly approves a phase and the
open decisions in [DECISIONS.md](DECISIONS.md).

**Every phase must follow [PHASE-RULES.md](PHASE-RULES.md).**

## Read in this order

1. [CURRENT-STATE.md](CURRENT-STATE.md) — branch, HEAD, uncommitted work,
   what already exists, and how to re-check the repo before doing anything.
2. [DECISIONS.md](DECISIONS.md) — established user preferences, recommended
   defaults, and decisions still awaiting approval.
3. [DESIGN-SPEC.md](DESIGN-SPEC.md) — Direction A: layouts, measured space
   budget, dimensions, typography, colors, materials, controls, states,
   responsive rules, per-skin differences, compact/wide/mini.
4. [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md) — phased plan, affected
   files, migrations, acceptance criteria, tests, native checks; confirmed
   bugs vs unverified concerns vs optional features.
5. Repo rules: `../../../AGENTS.md` (hard invariants), `../../../HANDOFF.md`,
   `../../../ROADMAP.md`.

## Where the designs are

| Path | What |
|---|---|
| `designs/index.html` | Offline gallery of every board (open in a browser) |
| `designs/png/*.png` | Pixel renders of all 17 boards |
| `designs/html/*.html` | Static offline snapshots (inline styles, local fonts) |
| `designs/source/*.dc.html` + `canvas.json` | Editable source of the Claude Design canvas |
| `designs/tools/dc-lite.js`, `export.mjs` | Offline renderer + exporter used to make the PNG/HTML |
| `designs/fonts/` | Press Start 2P + VT323 (copied from `app/fonts`, SIL OFL) |

Board names: `Main` = vertical space budget; `T1*` Moulded (CRT); `T2*`
Machined (Walnut); `T3*` Piano deck (Boombox, bold); `*Compact` 430×660,
`*Wide` 1280×720, `*Mini` 400×250, `*States` transport states; `B1Receiver`
and `B2FullLcd` wide-layout comparison; `Skins` = 6 skins × 3 treatments;
`Radio` = shared parts kit that every board imports.

The original canvas also exists as a private Claude artifact
(`https://claude.ai/artifact/XzZ1uX9weQ3TeFxCXeRGaX`, owner-only). **Do not
depend on it** — everything it contained is in `designs/source/`.

## Regenerating previews

From the repo root (uses the existing `@playwright/test` dev dependency; no
install; falls back to system Microsoft Edge):

```bash
node docs/design/direction-a/designs/tools/export.mjs
```

`dc-lite.js` implements only the template subset the sources use
(`{{path}}`, `<sc-if>`, `<sc-for>`, `<dc-import>`, `renderVals()`). The
`Radio.dc.html` parts kit takes props `part` (titlebar|lcd|face|presets|seek|
browse|status), `skin`, `treat` (moulded|machined|piano), `size`
(compact|wide|mini|b1|b2), `state` (standby|tuning|onair|nosignal|muted),
`layout` (row|column|grid), `w`, `h`, `chips`, `cursor`.

## How to resume

1. Re-check the repo (CURRENT-STATE.md §5). Things may have changed.
2. Report back to the user: your understanding, what changed since this
   handoff, and the unresolved decisions in DECISIONS.md.
3. Wait for explicit authorization of a specific phase.
4. Implement one phase at a time; run `npm run test` after every frontend
   change (AGENTS.md); request the listed native checks from the user.

The mockups are concept renders, not code to copy. The real implementation
must follow AGENTS.md invariants (themes as data, textContent for user
content, `rr:play`, polling, ids contract, etc.).
