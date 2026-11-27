# Feasibility

## 1. What exists today (read from source at `38c5510`)

Direction A is fully implemented; its plan documents describe the past.

- **One layout, six colour skins.** `themes.js` holds six palettes
  (CRT, WALNUT, FIELD, SUNSET, BOOMBOX, hidden GAME KID), each tagged with one
  of three materials (moulded / machined / piano). A skin is ~75 CSS variables
  plus a `body[data-material]` block in `style.css` (55 material selectors).
  Skins change colour, bevels, key shape, bar fill and a few ornaments
  (VFD annunciators, cassette reels). **They cannot move anything**: every
  skin shares the DOM in `index.html`.
- **The DOM is the contract.** `dom.js` maps ~45 fixed ids; `audio.js` writes
  straight into them (`el.lcdText`, `el.lcdStatus`, `el.faceplate.dataset.state`,
  `el.btnPlayLabel`, `el.volPct`…). Playback logic and LCD painting live in
  the same 398-line module. This is the main obstacle to device skins.
- **Engine pieces that are already skin-neutral:** `state.js` (store,
  presets, favourites, history, songs), `api.js`, `search.js` query building,
  `scan.js`, `proxy.js`, `tz.js`, `sfx.js`, the Rust proxy and tray.
- **Window:** one frameless window, 430×660 default, min 360×520, resizable,
  wide layout ≥ 900 px. Mini is hard-coded in Rust (`main.rs:70`,
  `set_size(400, 250)`) and restores a saved geometry.
- **Capabilities the app really has:** play / pause / stop of a live stream,
  volume + mute, 8 preset slots, 48 favourites, 12-entry history, 50-entry
  song log, ICY song titles (only via the Tauri proxy, only when the station
  sends them), a spectrum analyser (only via the proxy), sleep timer, SCAN,
  search + country/genre/sort/bitrate filters, media keys, tray.
- **Capabilities it does not have:** seeking, track duration, track position,
  rewind/fast-forward, recording, pitch/speed, EQ, stereo L/R levels, kHz /
  channel info, reliable artwork (only the radio-browser `favicon`, often
  missing).
- **Tests:** 46 Playwright tests across three specs, all bound to the
  current ids.

## 2. Spotifast — what it is and what transfers

Source: the project README (fetched 2026-11-16).

- A native Spotify client in **Rust + egui** ("no browser engine"), MIT.
- Its "Winamp mini player" loads real **Winamp 2 `.wsz`** and **Windows
  Media Player `.wmz`** skin files, with equalizer, playlist, spectrum
  analyser and oscilloscope; the visualisers also run in the collapsed title
  bar. MilkDrop visuals are a separate download.
- The README does not describe how skins are rendered or loaded, and says
  nothing about skin licensing.

What transfers to RADIO-TRON: the **idea** — the same playback engine behind
radically different player bodies, and a tiny "shade" strip that still shows
a visualiser. What does not: any code (different UI stack), and the reliance
on real legacy skin files, which fits a track player better than a radio
(see §5).

## 3. Custom RADIO-TRON skins — feasible, recommended

Device skins drawn in HTML/CSS/canvas, each with its own DOM, geometry and
controls, over one shared engine.

- **Dependencies:** none. Everything in the previews is CSS gradients, masks
  and transforms plus the two bundled fonts and system fonts.
- **Prerequisite:** separate the engine from the current DOM
  (ARCHITECTURE.md). This is the real cost; it is behaviour-neutral and can
  be proven by the existing 46 tests.
- **Per skin:** one JS module + one CSS file + a parity checklist.
- **Native:** the window-geometry work in §6a. Transparency (§6b) is not needed.
- **Risk:** feature drift between skins. Mitigated by a shared station-list
  component and a parity test that runs against every skin.

## 4. Winamp-inspired design — feasible, same cost as any custom skin

RACK (previews/rack.html) is original art in the genre: stacked modules,
bevelled gunmetal, pixel LED readout, shade strip. It uses no Winamp bitmap,
name or logo, and its layout is its own.

- Keep it that way: do not name the skin "Winamp", do not copy the classic
  main-window layout pixel-for-pixel, do not ship third-party skin art. The
  Webamp README notes the Winamp name and interface belong to their owner.
- A track player's furniture has to be remapped honestly: the big digits are
  session time on air, the "seek bar" slot is a preset rail, there is no
  EQ/balance/kHz/stereo. See CONCEPTS.md.

## 5. Real legacy-skin import (`.wsz`) — possible, not recommended now

Kept strictly separate from §4.

**How it would work** (format details from memory — verify first): a `.wsz`
is a ZIP of BMP sprite sheets and text files for a fixed 275×116 main window
(`main.bmp`, `cbuttons.bmp`, `titlebar.bmp`, `numbers.bmp`, `text.bmp`,
`posbar.bmp`, `volume.bmp`, `pledit.bmp`, `viscolor.txt`, …). An importer
needs: a small ZIP reader (`DecompressionStream('deflate-raw')` exists in
WebView2, so no library), BMP decoding (`createImageBitmap`), a fixed-layout
renderer that blits sprites with `image-rendering: pixelated` at 2× or 3×,
and a CSP change (`img-src` would need `blob:`).

**Why not now:**

- **The layout is not ours to change.** A classic skin dictates where the
  seek bar, time display, EQ and balance sit. On live radio most of that is
  dead furniture; the player would look right and behave wrong, which is
  exactly what the brief asks to avoid.
- **Text.** `text.bmp` is a small fixed glyph set. Station names from a
  worldwide database (accents, Cyrillic, CJK) will not render.
- **Licensing.** Skins are third-party works with mixed or unstated terms.
  None can be bundled; it could only ever be "load your own file".
- **Size.** 275×116 needs integer scaling to be usable, and the station list
  would be the 275-px-wide playlist window.
- **Embedding Webamp instead** is not an option: it brings its own
  application framework and its own audio pipeline, against AGENTS.md
  (no frameworks, one `<audio>`).
- **`.wmz`** (WMP skins: XML + script + art) is far heavier. Rejected.

**If wanted later:** a time-boxed spike after two device skins ship —
"load a user-supplied `.wsz` as a *finish* for RACK's main module only",
with the non-applicable controls visibly inert and a fallback font for
non-Latin names. Decision X5 in PLAN.md.

## 6. Native-window work — essential geometry vs optional transparency

These are two separate tracks. **Geometry is required** for any device skin
and is an extension of calls the app already makes. **Transparency is
optional polish**, unproven on this machine, and nothing in the plan depends
on it.

### 6a. Essential: window geometry (in scope with the first device skin)

| # | Work | Why | Basis in today's code | Risk |
|---|---|---|---|---|
| G1 | `set_window_profile({ full, mini })` Rust command; `apply_mini` uses the active profile instead of the literals 400×250 and 430×660 | every skin has its own size | `main.rs:47-93` already calls `set_size`, `set_resizable`, `set_maximizable`, `set_position` for mini | Low |
| G2 | Minimum size set per profile at runtime; `tauri.conf.json` `minWidth/minHeight` (360×520) relaxed | a 440×28 or 400×110 mini is below today's minimum | `set_min_size` is the same window API family | Low |
| G3 | Fixed-size skins: `resizable: false`, maximize disabled, double-click-to-maximize ignored | devices are drawn at one size | mini already does exactly this | Low |
| G4 | Geometry remembered per skin (position shared, size per skin), persisted through `state.js LS` | today it lives in memory and is lost on restart | `SavedGeom` in `main.rs` | Low |
| G5 | Drawers: window grows by the drawer height, clamped to the monitor work area; moves up if there is no room | browsing in fixed-size skins | new, but only `set_size` + `set_position` | Medium — needs a native look |
| G6 | Fit check: a skin whose full size exceeds the work area cannot be selected (message instead) | 880–900 px skins on small or scaled displays | new, JS + one monitor-size query | Low |
| G7 | State applied from command return values and re-checked by the existing 500 ms poll | invariant 12: events are lossy | `toggle_mini_mode` already returns its state | Low |

CLASSIC's profile is today's values (430×660 default, 360×520 minimum,
resizable, mini 400×250), so its window behaviour does not change.

Rounded corners need no work: per the Tauri docs an undecorated window with
`shadow: true` (the default, and what the app runs with) gets rounded corners
on Windows 11.

### 6b. Optional: transparency and shaped windows (not in scope)

Only ever needed for PLATTER's round "45" mini and for soft shadows outside
a device body. Every concept is specified with a rectangular window.

| Fact | Source |
|---|---|
| `transparent` is a window-creation setting in `tauri.conf.json`, not a runtime toggle | Tauri config reference |
| Docs warn of a white flash on Windows; `noRedirectionBitmap` "can help" | Tauri config reference |
| `shadow: true` draws a 1 px border on undecorated windows, so a shaped window needs shadow off — and then every skin, CLASSIC included, loses the current corner/shadow treatment | Tauri config reference + inference |
| Transparent pixels still receive clicks unless cursor-ignore is toggled | general WebView behaviour — **not verified here** |
| Behaviour in WebView2 on this PC (flash, drag, resize, performance) | **not verified** |

Because the setting is window-wide and creation-time, turning it on changes
CLASSIC's window too. That is why it is a separate decision (X4) and is
**not approved by approving the plan**. If wanted later: a throwaway spike
build first, judged by the user, before any design relies on it.

### 6c. Rejected

Separate snapping windows per module (as classic Winamp did): multiple
webviews, a shared engine across windows, lossy events. RACK is one window
with stacked modules.

## 7. Summary

| Kind of work | Feasible | Recommended | Gate |
|---|---|---|---|
| Custom device skins | Yes | Yes | Engine split first |
| Winamp-inspired original skin | Yes | Yes, as a later skin | Stay original |
| Real `.wsz` import | Technically | Not now | Spike only, after two skins |
| Per-skin window geometry (§6a) | Yes | Yes — essential | Small Rust change, same calls mini uses today |
| Transparent/shaped windows (§6b) | Unverified | No — optional, separate decision | Not in scope; rectangular everywhere |
| Multi-window modules | Yes, costly | No | — |

## Sources

- Spotifast README: https://github.com/crmne/spotifast
- Tauri 2 window configuration (`transparent`, `shadow`, `decorations`): https://v2.tauri.app/reference/config/
- Tauri 2 window customization (drag regions, permissions): https://v2.tauri.app/learn/window-customization/
- Webamp README (licence, ownership note): https://github.com/captbaritone/webamp
