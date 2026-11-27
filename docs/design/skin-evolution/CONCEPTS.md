# Concepts

Five devices. Sizes are CSS pixels of the window's content. "Drawer" means the
window grows downward while a browse panel is open and shrinks back when it
closes. Every concept is a **concept simulation** (see README.md); the
previews are the visual reference, this file is the specification.

The existing full-width radio stays as the default skin, **CLASSIC**, with its
six colour themes, resizable window, wide layout and 400×250 mini — unchanged.

## 0. Rules every skin obeys

1. **Parity.** Each skin exposes: play/pause, stop, volume, mute, 8 presets
   (tune + store), favourite toggle, the four collections (browse, faves,
   history, log), search + filters, SCAN, sleep, transport status, station
   name, song title when available, mini mode, skin switch. A skin may dress
   a feature differently; it may not drop one silently.
2. **Honest furniture.** A control that suggests something a live stream
   cannot do is either remapped to a real function and labelled, or left out.
3. **No remote art as structure.** Station favicons are optional garnish at
   small sizes only; every label, sleeve and spine is generated from station
   name + country + a colour hashed from the station id.
4. **Same keys everywhere:** Space, M, R, 1–8, Shift+1–8, F2, ↑/↓ (list
   cursor when a list is visible, else volume), ←/→ (preset step in mini, and
   in skins whose main control is a dial/drum).
5. **Text floors:** Press Start 2P ≥ 8 px and VT323 ≥ 15 px (AGENTS.md);
   any other face ≥ 10 px, with ≥ 11 px for names and running text.
   **The previews now meet these floors** and the fit was measured:
   `previews/png/TEXT-AUDIT.md` (0 findings across all states, see §8).
6. **Song titles:** nothing is shown until a title arrives; once on air a
   skin may show **"No song title received"**. No skin claims a station
   never sends titles.
7. **Reduced motion:** platters, reels, needles and tickers stop; state is
   still readable from lamps and text.

## 1. Honest control map (all skins)

| Device furniture | A track player would use it for | On live radio it is |
|---|---|---|
| Big time digits | elapsed / remaining track time | **Time on air this session**, labelled; or the wall clock (FLIP) |
| Seek / position bar | scrubbing | **Preset rail P1–P8** (RACK); absent elsewhere |
| ⏮ / ⏭ | previous / next track | **Previous / next preset** (already what media keys do) |
| REW / FF keys | winding tape | **◀ TAPE / TAPE ▶ = preset step**; no winding |
| REC key | recording | **Absent** |
| Tape counter | tape position | **"ON AIR" session timer**; spools never change size |
| Platter | scratch / cue | **Not draggable**; click = play/pause |
| Tonearm | needle position | **Transport state** (rest / cueing / on record) |
| Pitch fader, 33/45 | speed | Fader = **volume**; no speed switch |
| Tuning dial + MHz scale | frequency | **Index into a station list**; no frequency numbers printed |
| Magic eye / signal meter | signal strength | **Transport state** (tuning vs locked), not signal quality |
| VU meters | L/R level | **Real analyser level under the proxy**, mono-summed until an L/R split is added; at rest in a plain browser |
| EQ sliders, balance | tone | **Absent** unless the tone-control improvement is approved |
| kHz / stereo lamps | stream format | **Absent**; codec, bitrate and country are shown instead |
| Cover art | album art | **Generated sleeve/label**; never implies album art |
| Alarm hand (clock radio) | alarm | **Absent** |

## 2. RACK — Winamp-inspired modular player

`previews/rack.html` · full 440×596 (main 440×214 + stations 440×380, list
module height resizable 200–700) · mini 440×28

- **Layout:** two stacked modules in one window, each with a grip title bar
  and a collapse button. Main: LED readout (state glyph, on-air timer,
  spectrum), scrolling ticker, bitrate/codec/country chips, status chip,
  volume slider, station-local-time chip, preset rail, key row.
- **Browsing:** the STATIONS module — tabs BROWSE / FAVES / HISTORY / LOG, a
  dense one-line list (12 rows per 246 px), search field, FILTER, MORE.
- **Favourites:** ♥ per row and a ♥ key for the current station.
- **Presets:** the rail; click tunes, right-click / Shift+n stores; |< >| step.
- **Volume:** horizontal slider + wheel anywhere on the main module.
- **Status:** state glyph (▶ lit / blinking amber / red block) + status chip.
- **Song:** in the ticker after the station name once a title is received.
- **Mini:** the "shade" strip — play, stop, ticker, 46-px spectrum, preset
  step, volume, restore. Always on top by default.
- **Text fit (measured):** all captions at 8 px Press Start 2P. The status
  chip shows the short state word (ON AIR / TUNING / STANDBY / NO SIGNAL);
  the long text ("NO SIGNAL — RETRY 2/3") goes in the ticker.
- **Cost:** low. It is the closest to the current DOM (lists + LCD).

## 3. PLATTER — turntable

`previews/platter.html` · full 720×470 fixed · drawer +300 · mini 250×250

- **Layout:** walnut plinth, dark deck, 356 px platter, tonearm, a rack of
  eight record spines (presets), START/STOP and CRATE buttons, a volume fader
  where a pitch control would sit, state lamp, and an amber display strip
  along the front edge.
- **Browsing:** the CRATE drawer — a grid of generated sleeves (7 per row)
  with the same tabs/search/filter, and a LIST toggle for dense rows.
- **Favourites:** ♥ on the sleeve corner; right-click menu as today.
- **Presets:** the eight spines; click = put that record on.
- **Volume:** vertical fader, wheel over the deck, MUTE under the fader.
- **Status:** tonearm position + lamp + status word on the strip. The platter
  spins at 33⅓ rpm on air, slowly while tuning, and is still otherwise.
- **Song:** second line of the strip; "No song title received" while on air
  with no title.
- **Mini:** "the 45" — a 250×250 record with a centre hub showing status;
  click = play/pause, wheel = volume (rim arc), ←/→ = preset. **Planned as a
  square window with dark corners**; a round outline needs optional
  transparency (FEASIBILITY §6b, decision X4, not in scope).
- **Text fit (measured):** spine and cap labels at 10 px; the record label
  carries the station name plus codec/bitrate only (country did not fit the
  curve at a readable size and stays on the strip).
- **Cost:** medium. Mostly CSS; the arm/platter are transforms; the crate
  needs the shared list in grid mode.

## 4. TIMBER — wooden analog receiver

`previews/timber.html` · full 900×400 fixed · drawer +280 · mini 400×120

- **Layout:** speaker cloth with a brass badge on the left; on the right a
  backlit dial glass with a plaque line (station · song · status), three
  bands of ticks, a red needle and a magic-eye valve; below it a VOLUME knob,
  six ivory keys, and a TUNING knob.
- **Browsing — the dial is the control.** Band keys choose what the scale
  holds: PRESETS (8 named ticks), FAVES (up to 48 ticks), WORLD (the current
  browse result page). Turning TUNING moves the needle one station at a time
  with a static burst (existing SFX); the radio tunes after the needle rests
  400 ms. The plaque always names the station under the needle.
- **Search and long lists:** the LOG CARD drawer — a ruled index card with
  tabs, search, filters and two columns of rows. Results become the WORLD band.
- **Favourites:** ♥ on the card rows; the FAVES band.
- **Presets:** the PRESETS band; keys 1–8; right-click a tick to store.
- **Volume:** rotary knob (vertical drag, wheel, arrows). Direction A deferred
  a rotary control (D7); this skin is its natural home.
- **Status:** magic eye (dark / flickering half / closed ring / sliver),
  dial backlight dims in standby, status word on the plaque.
- **Song:** its own italic line on the plaque; "No song title received" while
  on air with no title.
- **Mini:** a 400×120 dial strip: plaque (station and song alternate, as
  today's mini), the preset band with needle, volume knob. Ticks are
  **numbered 1–8**: names do not fit 35 px cells at a readable size.
- **Text fit (measured):** eight named ticks fit at 11 px bold serif with
  short names (≤ 8 characters; longer names are abbreviated on the scale and
  shown in full on the plaque). The plaque is two lines so a song title has
  the full dial width.
- **Cost:** medium-high. New interaction (dial stepping with debounce, knob
  drag), plus the drawer.

## 5. DECK — cassette boombox

`previews/deck.html` · full 880×420 fixed · drawer +260 · mini 400×110

- **Layout:** two speakers, a tuner strip (station, song, status, meta, two
  VU meters), a cassette door with a labelled tape and an ON AIR counter,
  seven piano keys, a volume knob on the right speaker panel.
- **Browsing:** ⏏ SHELF opens the tape shelf — cassette spines in two
  columns (a list in costume: 26 px rows), same tabs/search/filter.
- **Favourites:** ♥ on a spine; the FAVES tab is "your tapes".
- **Presets:** ◀ TAPE / TAPE ▶ walk P1–P8; the label shows the slot number.
- **Volume:** rotary knob, wheel, MUTE key.
- **Status:** PLAY key latches down while on air or tuning; reels turn only on
  air; status word in the tuner strip; VU needles move with real level.
- **Song:** second line of the tuner strip.
- **Mini:** a 400×110 pocket player — cassette window, two-line display, five
  keys.
- **Relation to today:** supersedes the BOOMBOX colour theme's small CSS
  reels; the colour theme itself stays in CLASSIC.
- **Text fit (measured):** key and label captions at 10 px; the tuner strip
  shows the short state word beside codec/bitrate/country.
- **Cost:** medium. Static art plus two animated parts; VU needs a level
  value from the engine (one number per frame).

## 6. FLIP — desk clock radio

`previews/flip.html` · 560×210, one size (it *is* the mini) · drawer +320

- **Layout:** four flip cards showing local time, an amber two-line window,
  an eight-detent preset drum, RADIO / MUTE / SLEEP / LIST keys, a ridged
  volume wheel.
- **Browsing:** LIST opens the standard dense list in a drawer.
- **Status / song:** in the amber window. Sleep minutes show under the clock.
- **No alarm**, by decision (Direction A put alarms out of scope).
- **Cost:** low. The cheapest skin and a good always-on-top companion.

## 7. Comparison

| | RACK | PLATTER | TIMBER | DECK | FLIP | CLASSIC (today) |
|---|---|---|---|---|---|---|
| Full size | 440×596 | 720×470 | 900×400 | 880×420 | 560×210 | 430×660, resizable |
| Resizable | list height | no | no | no | no | yes |
| Mini | 440×28 | 250×250 | 400×120 | 400×110 | — | 400×250 |
| Rows visible while browsing | 12 | ~14 sleeves / list toggle | 16 (card) | 16 (shelf) | drawer | ~6 (9 wide) |
| Main browse gesture | list | crate | **dial** | shelf | list | list |
| New interaction to build | none | none | dial + knob | knob | drum | — |
| Needs transparent window | no | no (round mini is optional) | no | no | no | no |
| Build cost | low | medium | medium-high | medium | low | — |
| Distinctiveness | medium | high | high | high | medium | — |

## 8. Text-fit verification

`previews/tools/export.mjs` measures every text element inside each device,
in all four transport states and in the no-title case, and fails on: a font
below its floor, clipped or ellipsis-truncated text, or text outside the
device outline. Result on 2026-11-16: **0 findings** (175 before the fixes).
Limits of this check: Chromium only, sample station names only, one display
scale. Real names are longer and more varied — the build must marquee or
ellipsis station and song text and keep the floors; the parity spec repeats
this audit against real markup.
