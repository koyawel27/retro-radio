# Direction A — design spec

Selected direction: **A · Faceplate** (evolution of the current single-column
radio). B is an optional wide-only follow-up; C ("shortwave dial") stays
exploratory. Pictures: `designs/index.html`. Behavior changes listed here are
**proposals** until approved in [DECISIONS.md](DECISIONS.md).

All sizes are CSS px. "Compact" = full window below 800 px wide (default
window 430×660, minimum 360×520). "Wide" = 800 px and up (reference
1280×720). "Mini" = fixed 400×250 (set by Rust `apply_mini`; unchanged).

## 1. Non-negotiable user preferences

- The radio **fills the window**. No centered fixed-width chassis (built as
  v1.6.0 and reverted).
- The visualizer **spans the full LCD width** and bars **grow up and down from
  a center line** (mirrored).
- Compact and mini must stay useful. Reliability, legibility, lightweight.
- STOP keeps its current behavior initially (clears the station and forgets
  the resume station). Keyboard navigation stays contextual.

## 2. Layout and measured vertical budget

Every column sums exactly to the window height. "Now" was measured in the
running frontend (plain browser) on 2026-10-23. Rows: today 61 px, proposed 44 px.

### Compact 430×660 (board `T1Compact`, `T2Compact`)

| Band | y | Now | A |
|---|---|---|---|
| Titlebar (drag region) | 0 | 83 (wraps to 2 lines) | **40** |
| gap | 40 | 12 | 8 |
| LCD | 48 | 105 | **120** (station line, song line, 32 px bars, status) |
| gap | 168 | — | 6 |
| Transport → **faceplate** | 174 | 48 | **52** |
| gap | 226 | — | 6 |
| **Preset keys P1–P8** | 232 | — | **40** |
| gap | 272 | — | 8 |
| Browse panel border | 280 | 3 | 3 |
| Tabs + search (+ filter toggle) | 283 | 104 (two rows) | **40** |
| Filter dropdowns | — | 97 (2×2) | **0** (folded into ▾ toggle) |
| **Station list** | 323 | **95** | **268** |
| List footer (count, credit, SCAN, MORE) | 591 | 44 | **30** |
| border + gap | 621 | 15 | 11 |
| Status bar | 632 | 54 (two rows) | **28** |
| **Visible rows** | | **1.5** | **6.1** |

With filter chips showing (+24 px): 5.6 rows. With the filter drawer open
(2×2 selects, ~76 px): 4.3 rows, temporary.

### Wide 1280×720 (boards `T1Wide`, `T2Wide`)

| Band | Now | A |
|---|---|---|
| Titlebar (logo, tagline, 5 swatches, NET LED, window buttons) | 59 | 44 |
| gap | 12 | 10 |
| LCD (34–38 px title, 24 px song, ~56–62 px bars) | 105 | 164 |
| gap | — | 8 |
| Faceplate (588 w) **and** preset keys (664 w) side by side | 59 | 60 |
| gap + border | 3 | 11 |
| Header: tabs + search + 4 inline selects (168 w each) | 117 (tabs/search 60 + filters 57) | 44 |
| **Station list (table: name / country / genre / bitrate / heart)** | **271** | **308** |
| List footer | 44 | 32 |
| border + gap | 15 | 11 |
| Status | 35 | 28 |
| **Visible rows** | **4.4** | **7.0** |

### Mini 400×250 (boards `*Mini`)

| Band | Now | A |
|---|---|---|
| Titlebar strip | 27 | 28 |
| gap | 10 | 8 |
| LCD | 64 (no bars) | **86** (title 22, **28 px mirrored bars**, status 10) |
| gap | — | 8 |
| Transport → faceplate | 52 | 44 |
| gap | — | 8 |
| **Preset seek row** `◀ P3 · STATION NAME ▶` | — | **30** |
| gap | — | 8 |
| Status (PIN, SLEEP, RESTORE) | 35 | 30 |
| Unused | **62** | 0 |

Horizontal margins: 10 px compact/wide, 6 px mini. Piano deck treatment
(BOOMBOX/GAME KID) needs faceplate +12 and presets +6 (compact 64/46,
wide 72/72, mini faceplate 52 with LCD 78) → 5.6 rows at 430×660.

## 3. Components

### Titlebar
- Compact: 24 px pixel logo, `RADIO-TRON 3000` Press Start 11 px, flexible
  spacer, **SKIN** button (current swatch chip; click cycles like F2 or opens
  the swatches), NET LED, min/max/close. Tagline hidden.
- Wide: 28 px logo, title 13 px + tagline 8 px, 5 swatches (16 px), LED, window buttons.
- Mini: title 9 px, LED, window buttons (20×16). Whole bar remains the drag region.

### LCD
- Line 1: station name (VT323 30 px compact / 38 wide / 26 mini; Piano: Press
  Start at half that size). Marquee only when it overflows.
- Line 2 (compact/wide): `♪ song title` (VT323 20/24). It no longer
  alternates with the station name; mini keeps the alternation.
- Mirrored bars: full LCD width, height = what remains (32 compact, ~60
  wide, 28 mini). Same algorithm as today (`visualizer.js`, bars capped at
  110, pitch = width / n, bar width = floor(pitch/2) rounded to 2 px cells).
- Status row (Press Start 8 px): status word | meta (codec, bitrate,
  country, station local time) | clock or sleep countdown.
- Transient messages reuse line 2 for ~1.5 s: `VOL 62`, `MUTED · VOL 62`.

### Faceplate (one bezel)
Order: **PLAY/PAUSE · STOP · MUTE · volume fader · readout**.

| | Compact | Wide | Mini | Column (B) |
|---|---|---|---|---|
| Key height | 40 (Piano 44) | 44 (Piano 48) | 32 (Piano 30) | 42 |
| PLAY width | 80, icon + label | 116 | 52, icon only | 1/3 |
| STOP | 44, icon only | 86, icon + label | 36, icon only | 1/3 |
| MUTE | 58, label | 86, icon + label | 54, label | 1/3 |
| Fader | all remaining width (~154) | ~210 | ~180 | full row |
| Readout | 28 | 36 | 26 | 36 |

Key labels: Press Start 9 px (compact), 10 (wide), 8 (mini) — never below 8.
Icons are pixel glyphs (play triangle, pause bars, stop square, speaker+X),
not emoji. Hit targets ≥ 40 px tall in full windows, ≥ 30 in mini.

**Volume fader:** keep the native `<input type="range" id="vol">` for
keyboard/screen reader; paint it with CSS (segmented track + filled level via
a `--vol` CSS variable set by `audio.js`). Mouse wheel over fader (and
optionally LCD) changes volume. Rotary knob is deferred (skin option only).

### Preset keys
- 8 fixed slots, always visible (compact: one row of 47 px keys with `P1`
  label + 5-char abbreviation; wide: 76–80 px keys with full name; B: 4×2 grid).
- Active slot = lamp lit + key pressed in. Empty slot = dashed outline,
  `—` (compact) / `HOLD TO STORE` (wide).
- Concept issue to fix during implementation: at 1280 the wide keys truncate
  names (`RADIO …`, `HOLD T…`). Use ≥100 px keys or two-line names when wide.

### Browse panel
- Header: tabs **BROWSE · FAVES (count) · LOG**, search field, filter toggle
  (compact/B) or four inline selects (wide ≥ 800).
- Concept issue: in Piano mini (`T3Mini`) the MUTE lamp overlaps the label;
  give lamps their own 8 px gutter on keys under 60 px wide.
- Concept issue: the `▾` glyph is missing from Press Start 2P (renders as a
  dot in the export). Use a CSS/SVG triangle or VT323 for the toggle.
- Filter chips row (24 px) appears only while filters are active.
- Rows 44 px: rank (or EQ glyph when playing), 20 px favicon slot **always
  present** (initial on colored block when no favicon), name VT323 21, sub
  VT323 16 (country · genre), bitrate, heart. Wide: table columns instead of
  the sub line. Playing row: active background + 4 px left bar. Keyboard
  cursor: 2 px accent outline (Browse only).
- Footer: `30+ · RADIO-BROWSER.INFO` (wide: `STATION DATA: RADIO-BROWSER.INFO`),
  then **SCAN** and **MORE**. Attribution stays visible.

### Status bar
One row: NET LED + `ONLINE`, spacer, PIN · SERVICE · SLEEP · MINI (mini:
PIN · SLEEP · RESTORE). PWR handling awaits decision (DECISIONS.md).

## 4. Interaction states (boards `*States`)

| State | PLAY key | Lamp | LCD status | Bars |
|---|---|---|---|---|
| STANDBY (station loaded, not playing) | `▶ PLAY` | off | STANDBY | flat axis |
| TUNING | `▶ PLAY` | amber, blinking | TUNING... | flat |
| ON AIR | `❚❚ PAUSE` (Piano: `PLAY` key latched down) | green | ON AIR | moving |
| NO SIGNAL | `▶ RETRY` (Piano: key pops up) | red | NO SIGNAL | flat |
| MUTED | unchanged | MUTE latched + red lamp | line 2: `MUTED · VOL 62` | per real audio |

Other states: hover = one step lighter; `:focus-visible` = 2 px accent
outline (existing); press = 1–2 px travel (Piano 5 px); disabled STOP = flat,
dim, no lamp. Reduced motion: no blinking, no key travel animation, bars at
the existing calm 2 fps.

## 5. Treatments (materials) and skins

Three materials were explored (all visible in `designs/png/Skins.png`):

- **Moulded** — current bevelled plastic, rounded 6 px keys, 3 px black ring,
  inset LED-segment fader with accent cap, phosphor LCD with scanlines,
  solid bars.
- **Machined** — brushed metal faceplate (repeating 2/1 px stripes), engraved
  keys (2 px radius, text shadow), round pilot lamps, corner screws, thin slot
  fader with light-pipe level and ribbed cap, VFD display (dark glass,
  vertical mesh, annunciators `ON AIR · ♪ ICY · SLEEP · PIN · LOW BW` lit or
  ghosted), segmented bars, active tab drawn as a lit display window.
- **Piano deck** (bold) — cassette-deck piano keys (3 px black border,
  `3px 3px 9px 9px` radius, 7 px hard shadow), PLAY latches while on air,
  STOP releases, MUTE latches; VU-ladder fader (meter color, amber, red);
  dot-matrix LCD with 4 px accent outline and Press Start title; dotted bars;
  speaker-grille dot strip in the titlebar.

**Recommended mapping (awaiting approval):** CRT → Moulded, FIELD →
Moulded, WALNUT → Machined, SUNSET → Machined, BOOMBOX → Piano, GAME KID →
Piano. Alternative: one material for every skin.

### Palette adjustments used in the concepts (must pass the contrast test)

Source of truth for full values: `designs/source/Radio.dc.html`, method
`pal()`. Key fixes versus current `app/js/themes.js`:

| Skin | Change | Why |
|---|---|---|
| WALNUT | `active-bar` #4a2c14 → **#ffd98a**, `row-active-bg` #63452a → **#2e1c0f**; `text-dim` → #d6bd9a; `lcd-dim` → #74522f | playing row measured **1.45:1** |
| SUNSET | `panel` #8a4c22 → **#6e3a17**; `text-dim` → #f2cba0; `faint` → #d9a574; `row-active-bg` → #3a1e08 | subtitles 2.6:1, rank numbers 1.38:1 |
| FIELD | `text-dim` → #d3dca8; `faint` → #b8c38c; `row-active-bg` → #26300f | faint 1.89:1 |
| CRT | `text-dim` → #a3ac88; `faint` → #7f8a68; `lcd-dim` → #34b05a | LCD status line ~3.5:1 at 8 px |
| BOOMBOX | `primary`/`accent` #d8402a → #c0341f; `active-bar` → #a82410; `lcd-dim` → #6a6040 | red label ~4.0:1 |
| GAME KID | `primary-text` → #0f380f on `primary` #9ccc20 | PLAY label 2.79:1 |

New per-skin keys the concepts needed: `meter` (fader/VU color), `pKey`,
`pText` (piano keys), `mBase`, `mLine`, `mKey`, `mKeyHi`, `mText`, `mEdge`,
`mEngrave` (machined metal), `vfdA`, `vfdB`, `vfdFg`, `vfdDim` (VFD display).
Only the keys for the chosen material(s) are needed. Fixed lamp colors:
green #4dff7a, amber #ffb000, red #ff4b3e, off #3b3d36.

Every final palette must be checked numerically: text ≥ 4.5:1, large text and
non-text indicators ≥ 3:1.

## 6. Typography

- Press Start 2P: display/labels only, **never below 8 px** (titles 9–13,
  keys 8–10, status 8).
- VT323: content, **never below 15 px** (names 20–21, subs 16, footer 17,
  LCD title 26–40, song 20–26).
- Fonts are bundled in `app/fonts/` (do not load Google Fonts in the app).

## 7. Responsive rules

- `< 800 px` (compact): stacked layout above; filters behind the toggle;
  SKIN button instead of swatches; tagline hidden; list rows with sub line.
- `≥ 800 px` (wide): faceplate and presets share one row; inline selects;
  table rows; swatches and tagline shown.
- `≥ 900 px` **optional B2** (later phase): full-width LCD on top, then a
  360 px left column (faceplate in column layout, presets 4×2, TAPE LOG) and
  the browse table on the right → 8.2 rows at 1280×720. B1 (receiver column
  with the LCD in the left column) gives 12.4 rows but only 380 px bars;
  not recommended.
- Mini: fixed 400×250, seek row replaces the browse panel; ←/→ step presets
  (mini only, proposal).
- Minimum 360×520 must still fit: at 360 px the fader shrinks first, then
  STOP/MUTE drop their labels (already icon/label minimal).

## 8. Explicitly out of scope for Direction A

Centered chassis; rotary knob as the default control; Direction C dial UI;
recording; alarm; EQ knobs; new skins (DAYLIGHT, NIGHT DECK were only ideas).
