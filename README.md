# RADIO-TRON 3000 📻

A retro, pixelated desktop radio app for Windows. Browse and play **50,000+ live
radio stations worldwide**, powered by the free [radio-browser.info](https://www.radio-browser.info)
community database — no API key, no accounts, no tracking.

![screenshot](docs/screenshot.png)

## Skins

Press **F2** (or the SKIN button / header swatches) to restyle the whole
radio — every color lives in one CSS variable set per skin, and each skin
has its own **material** (Phase 2 of the redesign):

| Skin | Material | Look |
| --- | --- | --- |
| CRT GREEN *(default)* | moulded plastic | dark hardware, phosphor-green display |
| WALNUT | machined metal | brushed bronze faceplate, corner screws, amber VFD with annunciators |
| FIELD | moulded plastic | olive-drab field radio, amber LCD |
| SUNSET | machined metal | copper faceplate, dark teal VFD |
| BOOMBOX | piano deck | ivory cassette keys that latch, VU-ladder fader, dot-matrix display |
| ??? | piano deck | a secret sixth skin exists. Old gamers know the way. |

A few of them, captured from the live app:

![field](docs/theme-field.png)
![sunset](docs/theme-sunset.png)
![boombox](docs/theme-boombox.png)

## Features

- **Worldwide stations** — search by name, filter by country or genre, sort by
  popularity / votes / name, endless "MORE" paging
- **SCAN button** — one click (or press **R**) jumps to a random station,
  weighted toward the popular head of the dial; honors the current filters
- **Green phosphor LCD** with scrolling station name, status
  (`OFF / TUNING... / ON AIR / PAUSED / SIGNAL LOST / NO SIGNAL / STANDBY`),
  codec + bitrate readout and a live clock; a dead stream gets a pixel-static
  burst and up to three automatic retries before giving up
- **8 preset slots** — P1–P8 are fixed keys under the LCD: **right-click a
  slot** (or hold it, or press **Shift+1–8**) to store the current station;
  **1–8** tune them. The FAVES tab lists every favorite (up to 48) — hearts
  never move your slots.
- **Now-playing + LOG** — the LCD keeps the station on line 1 and the song
  title on line 2; every heard title lands on the LOG tape (last 50) —
  click an entry to copy it. Media prev/next keys step the preset slots.
- **History** of the last 12 stations, one click to tune back
- **Sleep timer** — the SLEEP button (status bar, beside MINI) cycles
  15/30/60 minutes; right-click it to set any duration. The LCD clock counts
  down, the volume fades over the final minute and playback pauses at zero.
- **SERVICE panel** — the status-bar SERVICE button flips open a hatch with
  settings (interface SFX, auto-play on start, LOW-BW data saver with a
  session data estimate) and backup: your presets export to the clipboard as
  M3U or JSON, and a saved JSON backup can be imported back. **ADD STATION**
  (in the same hatch) saves any stream URL — name + address — as a favorite,
  for stations the radio-browser database doesn't list.
- **Interface SFX** — soft button blips and a static burst when you dial a
  new station (toggle in SERVICE; silent while the sleep timer runs).
- **World clock** — the LCD shows the local time at the station's country,
  so you know if it's prime time over there.
- **Remembers your station** — reopening the app loads the last station in
  STANDBY; press PLAY (or Space) to pick it back up. Pressing STOP forgets it.
- **CRT skin** — scanlines, screen flicker, chunky pixel bevels, blinking LEDs
- **6 switchable skins** with per-skin materials (see the table above); press
  **F2** to cycle (your choice persists)
- **Offline fallback** — if the database is unreachable, an emergency list of
  curated stations is loaded so the radio always plays something
- **Segmented volume fader** — themed segments filled to your level, mouse
  wheel over it adjusts, double-purpose MUTE button with a latch lamp
- **System tray** — closing the window hides it to the notification tray and the
  music keeps playing; left-click the tray icon to bring it back, right-click for
  Show / Play-Pause / Mini size / Quit. The tray icon becomes a tiny animated
  equalizer while you're on air. Don't like that behavior? Uncheck
  *"Close button hides to tray"* in the tray menu and X quits for real.
- **Frameless pixel titlebar** — no native Windows chrome anywhere: the
  masthead is the drag region (double-click to maximize) with pixel
  minimize / maximize / close buttons beside the skin swatches.
- **PIN** — status-bar button keeps the radio floating above other windows.
- **Mini size** — the MINI button (status bar or tray menu) shrinks the very
  same window to a compact floating player: titlebar strip + LCD with mini
  spectrum bars + play/stop + volume + a `◀ Pn · NAME ▶` seek row (←/→ step
  presets); **RESTORE** puts the window back to exactly its old size.
- **Wide windows** — at 900 px and up the radio spreads into a two-column
  deck: full-width display on top, transport + presets + TAPE LOG on the
  left, the station table on the right.
- **CRT warm-up** — the LCD flickers on like a tube when playback starts.
- **Keyboard** — Space = play/pause · ↑/↓ = list navigation (volume when not
  on Browse) · Enter = tune selected · **1–8** = preset slots ·
  **Shift+1–8** = store current · **M** = mute · **R** = random station ·
  **←/→** = step presets in mini · F2 = cycle skins

## Run it

The built app lives in `src-tauri/target/release/`:

```
src-tauri\target\release\retro-radio.exe        ← portable exe, just run it
src-tauri\target\release\bundle\nsis\RADIO-TRON 3000_2.0.0_x64-setup.exe   ← installer
```

Development (requires [Rust](https://rustup.rs) + Node):

```bash
npm install
npm run dev      # tauri dev — debug window with live asset reload
npm run build    # tauri build — release exe + installer
npm run test     # Playwright smoke test (headless browser, API mocked)
```

## How it works

| Layer      | Choice                                                              |
| ---------- | ------------------------------------------------------------------- |
| Shell      | [Tauri 2](https://tauri.app) — system WebView2, ~2 MB installer      |
| UI         | Hand-written HTML/CSS/JS, no framework, no bundler                   |
| Audio      | Plain `<audio>` element (MP3/AAC streams handled by the webview)     |
| Data       | radio-browser.info JSON API with automatic mirror failover          |
| Fonts      | Press Start 2P + VT323, bundled locally (both SIL OFL)              |
| Icon       | Pixel-art radio generated by `gen/make-icon.js` (zero-dependency PNG writer) |

```
app/            frontend — index.html, style.css, js/ (ES modules, no bundler), fonts/
src-tauri/      Rust shell (main.rs, tauri.conf.json, icons)
gen/            icon generator + window-capture helper
tests/          Playwright smoke test
AGENTS.md       invariants for AI-assisted editing — read before changing app/
```

The five skin palettes live as data in `app/js/themes.js`; the generated
CSS variables are injected at boot (style.css only keeps the CRT default
for first paint).

## Credits

- Station data © the [radio-browser](https://www.radio-browser.info) community,
  database licensed CC-BY 4.0 — open the app to see "NET: ONLINE" when it's reachable
- Fonts: [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) and
  [VT323](https://fonts.google.com/specimen/VT323), both under the SIL Open Font License
