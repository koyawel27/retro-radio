# RADIO-TRON 3000 — Feature & Design Roadmap

Source: an external feature review (2026-10-14), reworded and reconciled
against the shipped **v1.4.0** codebase — items already implemented are
checked off with the version that shipped them, partial items carry an
"Already:" note describing what exists. IDs are stable and can be referenced
in conversation ("do C5", "finish A3"). Work through items in ID order within
each §6 batch. For project history and current state see [HANDOFF.md](HANDOFF.md);
for editing rules see [AGENTS.md](AGENTS.md).

**Legend:** `P0` do first → `P3` nice-to-have · effort `S` ≤ a day, `M` a few
days, `L` a week or more (rough, for one developer with an agent).

---

## 0. Context

**What the app is:** a lightweight pixel-art desktop internet radio for
Windows. It replaces a broken physical radio; browser alternatives felt too
heavy, so the product identity is **retro hardware feel + tiny resource
footprint**.

**Stack (actual):** Tauri 2 — Rust shell (tray, mini geometry, single
instance, local stream proxy in `src-tauri/src/proxy.rs`) + no-framework
ES-module frontend in WebView2 (`app/js/`). Audio is an HTML5 `<audio>`
element fed through the local proxy; the spectrum visualizer uses WebAudio's
`AnalyserNode`; OS media integration uses `navigator.mediaSession`. No
`rodio`/`rustfft`/`souvlaki` is needed — the web layer already provides these
capabilities, and the proxy already parses ICY metadata in plain HTTP.

**Current state (working as of v1.4.0):**

- Two window layouts: **full** (resizable main window) and **mini** (compact
  desk widget). Maximize is disabled while mini; RESTORE returns the exact
  previous geometry.
- Five color **themes** (CRT, walnut, field, sunset, boombox) defined as data
  in `app/js/themes.js`, switched via header swatches or F2; persisted.
- LCD panel: station name with overflow marquee, status (OFF / TUNING… /
  ON AIR / PAUSED / NO SIGNAL), codec+bitrate readout, live clock (doubles as
  the sleep countdown), and a mirrored 93-bar spectrum visualizer driven by
  real FFT data, restyled per theme.
- Now-playing: ICY `StreamTitle` parsed by the proxy; LCD alternates station
  name ↔ `♪ song`; tray tooltip follows; Windows media overlay metadata set.
- Transport: PLAY/PAUSE, STOP, MUTE, volume slider with numeric readout;
  hardware media keys wired via mediaSession.
- Tabs: BROWSE / PRESETS (with count) / HISTORY; search box with clear
  button; filters: country, genre, sort (clicks / votes / name ±), minimum
  bitrate.
- Station rows: favicon, rank number, name, country·genre subtitle, bitrate
  badge, heart. Right-click menu: copy stream URL / open homepage.
- Favorites capped at 48, first 8 shown as presets; history of 12.
- Sleep timer (OFF/15/30/60) with LCD countdown; pauses at zero.
- Status bar: PWR LED, NET ONLINE/OFFLINE, SLEEP, MINI/RESTORE (right-most),
  radio-browser.info credit.
- Single-instance guard; mirror failover with 8 s timeouts; offline
  emergency station list.

**Data source:** the radio-browser.info community API. Keep the attribution
visible, send a proper User-Agent, and remain a well-behaved API client.

**Ground rules for all changes:**

1. **Lightweight is the brand.** Target: low tens of MB RAM while playing,
   fast startup, small installer (currently 2.90 MiB). Any feature that
   threatens this gets redesigned or cut.
2. **Presentation is separate from engine.** Audio path, network, and storage
   must never depend on the active theme or skin (§5).
3. **All new UI speaks the retro voice:** uppercase pixel type,
   hardware-flavored labels (ON AIR, TUNING, SIGNAL LOST, STANDBY). No modern
   SaaS wording.
4. **Every feature must work in both window sizes** (full and mini) unless
   explicitly marked full-only (the settings service panel may be).
5. Keep the visual language: chunky pixel borders, 2 px+ outlines, hard
   shadows.
6. Respect the invariants in AGENTS.md — notably: user content only via
   `textContent`, themes are data, playback crosses modules via `rr:play`,
   and **must-work behavior polls instead of trusting Tauri events**.

---

## 1. Playback state & feedback ("is it alive?")

- [x] **A1 · ON AIR state on display** `P0 · S` — *shipped v1.2.0*
  Status line shows ON AIR with a blinking glow while playing (plus TUNING…,
  PAUSED, NO SIGNAL states). Remaining nicety: a dimmed STANDBY state after
  STOP instead of plain OFF.

- [ ] **A2 · Playing-row indicator** `P0 · S`
  *Already:* the playing row is highlighted and auto-scrolled into view.
  *Todo:* replace its rank number with an animated pixel equalizer (or a red
  LED dot) — visible in both layouts.

- [ ] **A3 · Button states** `P0 · S`
  *Already:* PLAY flips to PAUSE with a lit "playing" style; MUTE shows a
  pressed/LED state.
  *Todo:* render STOP disabled when nothing is loaded; make the disabled
  states visually consistent.

- [ ] **A4 · Display transient states & recovery** `P0 · M`
  *Already:* TUNING… (buffering), NO SIGNAL (error/timeout), SCANNING THE
  AIRWAVES (list fetch) all render in the LCD with scanline treatment.
  *Todo:* when a stream dies mid-play — brief pixel static, auto-retry with
  backoff, then offer a similar alive station (see D4).

- [ ] **A5 · Emphasis inversion** `P0 · S`
  *Already:* active hearts glow red; rows have hover states; the playing row
  carries the theme accent.
  *Todo:* make bitrate badges quiet (unboxed or dim); adopt a rule of ONE
  "alive" accent per theme reserved for interactive/active elements — gold is
  currently used broadly, so nothing stands out.

---

## 2. Layout, chrome & hardware details

- [ ] **B1 · Frameless custom titlebar** `P0 · M`
  Replace the native Windows title bar (its system font breaks the illusion)
  with a custom thin drag region housing the pixel logo, title, theme
  swatches, and pixel minimize/maximize/close buttons — consistent across
  full and mini.

- [ ] **B2 · Full-window layout at wide sizes** `P1 · L`
  The wide window currently reads as a stretched portrait (large empty row
  middles, over-wide dropdowns, dead space). Two options — pick one:
  - **Option A — centered chassis:** cap the UI at ~900–960 px, center it,
    and give the window background a subtle desk texture/vignette so the
    radio reads as an object.
  - **Option B — two-pane:** station list left; "now playing" detail right
    (large display, spectrum, presets, record button). The visualizer's full
    mode lives here.
  Either way: cap dropdown widths; consider a station-card grid instead of
  full-width rows.

- [ ] **B3 · Mini mode polish** `P1 · S`
  *Already:* system tray icon with menu (Show / Play-Pause / Mini /
  close-to-tray / Quit); the truncated status-bar credit was fixed.
  *Todo:*
  - **Always-on-top pin toggle** — the core promise of a desk widget.
  - Animate the tray icon as a tiny equalizer while playing.

- [ ] **B4 · Hardware details pass** `P1 · M`
  *Already:* keyboard shortcuts (Space = play/pause, ↑/↓ = list navigation
  on Browse, else volume, Enter = tune, F2 = cycle skins); swatches show a
  clear selected state.
  *Todo:*
  - Volume slider: tick marks at 0/25/50/75/100 and a chunkier handle (it
    currently reads as a progress bar).
  - PWR square: make it a latching power button with an LED, or remove it.
  - Favicons: 2 px pixel border + slight desaturation so photo logos
    harmonize with the pixel aesthetic.
  - Labels: "HITS: 30+" → "STATIONS: 30"; "TOP CLICKS" → "POPULAR"; presets
    count as a small badge chip.
  - More shortcuts: 1–8 = presets, M = mute, R = random (pairs with C5).
  - Document all shortcuts in the service panel (B5).

- [ ] **B5 · Settings as a flip-open "service panel"** `P1 · M`
  Styled like the back hatch of a radio. Contents: SFX toggle (C4), sleep
  defaults (D1), recording folder (D5), data saver (D7), auto-play on start
  (D8), backup/export (D10), keyboard shortcut reference, About +
  radio-browser attribution. Reached from a small pixel button in the status
  bar. May be full-mode-only.

---

## 3. Fun layer (the screenshot features)

- [x] **C1 · Spectrum visualizer on the LCD** `P1 · M` — *shipped v1.3.0*
  Mirrored pixel EQ (~93 bars) driven by real WebAudio FFT through the local
  proxy, with bass-weighted mapping, attack/release envelopes, falling peak
  caps; colors follow every theme. Doubles as an "audio is flowing"
  diagnostic.

- [ ] **C2 · Cassette reels animation** `P2 · S`
  Boombox theme: reels spin while playing, stop on pause, blink red while
  recording (D5). Two frames of pixel art suffice.

- [x] **C3 · Now-playing ticker (ICY metadata)** `P1 · M` — *shipped v1.3.0`
  The Rust proxy parses ICY `StreamTitle`; the LCD marquee alternates
  station ↔ `♪ song`, and the tray tooltip follows. Remaining niceties: fall
  back to a station tagline when no metadata exists; in mini mode cycle
  station → song → wall clock → station-local time (C7).

- [ ] **C4 · Static burst + interface SFX** `P2 · S`
  A short pixel-static/noise burst when switching stations; soft blips on
  button press. "SFX ON/OFF" lives in the service panel; keep volume low and
  stay silent while the sleep timer runs. Implement with WebAudio on the
  existing audio graph.

- [ ] **C5 · SCAN (roulette) button** `P1 · S`
  Jump to a random station, weighted toward popular ones. Roughly twenty
  lines; disproportionate discovery value.

- [ ] **C6 · Car-radio preset buttons** `P2 · M`
  Replace or augment the PRESETS tab with a row of physical P1–P8 buttons.
  Drag a station onto a slot; number keys jump. More tactile than a list.

- [ ] **C7 · Station world clock** `P2 · S`
  A small readout of local time at the station's country — answers "is this
  broadcast live?".

- [ ] **C8 · Listener passport & statistics** `P2 · M`
  A pixel passport page with a stamp per country heard, plus counters:
  countries, genres, hours on air, rare finds (stations with <10 listeners);
  a periodic "radio log" summary screen. Highly shareable.

- [ ] **C9 · Power-on animation + LCD contrast** `P2 · S`
  CRT warm-up flicker when playback starts. A real contrast control in the
  service panel that adjusts display contrast, plus an optional idle dim
  after N minutes. Cheap and very much on-brand.

- [ ] **C10 · Easter egg** `P3 · S`
  Konami code unlocks a secret sixth theme. Optional.

---

## 4. Useful layer (the reasons to install)

- [x] **D1 · Sleep timer** `P1 · S` — *shipped v1.4.0*
  SLEEP button cycles OFF/15/30/60 with an LCD countdown; pauses at zero.
  Remaining nicety: gradual volume fade-out in the final minute.

- [ ] **D2 · Wake-to-radio alarm** `P1 · M`
  Time + station + gradual fade-in, with a WAKE indicator. Honest limitation:
  only fires while the app is running (recommend tray mode). Completes the
  bedside-radio story.

- [ ] **D3 · Media keys & Windows SMTC** `P1 · S`
  *Already:* play/pause/stop media keys and the Windows media overlay work
  via `navigator.mediaSession` (station + song metadata, no extra crates).
  *Todo:* set artwork (station favicon) on the metadata; consider volume
  up/down handlers.

- [ ] **D4 · Dead-station handling** `P1 · M`
  Use radio-browser's `lastcheckok` to mark dead stations with a pixel "✗".
  On failure: auto-retry → suggest the nearest alive station sharing
  country/genre. Dead links are every directory's biggest weakness; handling
  them gracefully is a genuine advantage.

- [ ] **D5 · Stream recording + schedules** `P2 · L`
  Most streams are already MP3/AAC: write the proxy's relayed bytes straight
  to disk, no transcoding. Filename from station + timestamp + current song.
  REC indicator (cassette blink, C2). Scheduled recordings: daily at HH:MM,
  station, duration — "record the morning show unattended" is a feature few
  native players do well.

- [ ] **D6 · Bass / treble knobs** `P2 · M`
  Two chunky knobs (or a "BASS BOOST" toggle in the boombox theme) instead of
  a full EQ — simple low/high shelf filters via WebAudio `BiquadFilterNode`
  on the existing analyser chain. Talk radio gets clearer; music gets weight.

- [ ] **D7 · Data saver** `P2 · S`
  "LOW BW" toggle: filters to ≤64K streams and prefers lower-bitrate
  variants; a session MB counter in the service panel. Valuable on tethered
  connections.

- [ ] **D8 · Resume on launch** `P1 · S`
  Reopen with the last station loaded (paused); optional "auto-play on
  start" setting. Matches the existing project backlog item.

- [ ] **D9 · Custom stations** `P2 · S`
  Add any stream URL manually; accept a dragged URL or .m3u file. Custom
  stations live alongside favorites — radio-browser misses local and obscure
  streams.

- [ ] **D10 · Export & backup** `P2 · S`
  Favorites + presets to M3U/JSON; settings backup; portable mode (settings
  stored beside the exe). Straightforward since persistence is already
  JSON in localStorage.

- [x] **D11 · Single-instance guard** `P1 · S` — *shipped v1.2.0*
  A second launch focuses and restores the running instance.

- [ ] **D12 · Network-loss handling** `P2 · S`
  *Already:* NET LED with ONLINE/OFFLINE, mirror failover, and the offline
  emergency list.
  *Todo:* a RETRYING state with a retry affordance when the connection drops
  mid-session.

- [ ] **D13 · Auto-update** `P3 · M`
  If distributing outside the Store (winget/itch/GitHub), add an updater so
  installations don't stall on old versions.

---

## 5. Skins: from color themes to whole radios

**Current:** five color themes — palette swaps over one layout.

**Open question:** should a skin change the radio's whole layout and shape —
e.g., a wooden flip-clock radio with an analog tuning dial — rather than just
recolor it?

**Answer: yes, and it stays affordable — provided skins remain
presentation-only.** Rendering a few dozen sprites costs nothing at runtime
(flip cards animate once a minute) and the audio engine is untouched. The
real costs are art + layout code and the risk of feature divergence between
skins; the ladder below manages both.

- [x] **E1 · Level 1 — color themes** `P0` — *shipped v1.2.0 (data-driven)*
  Themes are palettes only, defined in one table. Seasonal packs remain
  cheap to add.

- [ ] **E2 · Level 2 — semantic UI model** `P1 · M`
  Split the UI into a skin-agnostic model: Display, Transport, Presets,
  Browse/List, Status. Color themes and skins become renderers over this
  model; a skin may override layout and sprite art. Do this when adding the
  **next** color theme, so the architecture pays for itself immediately.

- [ ] **E3 · Level 3 — one flagship layout skin: "FLIP-CLK"** `P2 · L`
  Wooden chassis, horizontal flip-digit cards for clock / now-playing, and —
  the signature idea — an **analog tuning scale with a red needle as the
  browse control**: stations mapped along the dial (by popularity or
  country); dragging the needle scrubs through them with static bursts
  between "frequencies"; a large tuning knob on the right. The dial itself
  becomes the discovery UI.

- **Per-skin parity checklist** (must pass before a skin ships): power,
  play/pause/stop, volume, station selection, presets, display info cycle
  (station/song/clock), sleep indicator, recording indicator, keyboard
  shortcuts. A skin may present browsing differently (FLIP-CLK uses the
  dial) but must not silently drop a capability.
- **Skin performance rules:** pre-rasterized pixel art; a sprite-count
  budget per skin; repaint dirty regions only; consolidate animation timers.
  Lightweight is the brand (§0 rule 1).
- **Sequencing:** finish §1 (state fixes) first. Do E2 together with the
  next color theme. Build E3 only after D1 (sleep) and D5 (recording) are
  stable, so the flagship skin inherits the full feature set.

---

## 6 · Project infrastructure

- [ ] **F1 · GitHub repository + CI** `P1 · S`
  Push the project to GitHub (account + public/private is the owner's
  decision), with a CI workflow running `npm run test` (Playwright suite)
  and `cargo clippy` on every push. All must-work behavior in PRs should be
  test-verified, not event-driven — same principle as the app itself.

---

## 7. Suggested build order

1. **Feel** — finish A2–A5; B4 labels and shortcuts. Highest
   visual-payoff-per-effort remaining.
2. **Native** — B1 titlebar; B3 mini polish (pin-on-top, tray animation);
   D3 artwork; D8 resume.
3. **Fun** — C4 SFX; C5 SCAN; C9 power-on; C2 cassette reels.
4. **Bedside** — D2 alarm; D7 data saver; D1 volume fade.
5. **Power** — D4 dead stations; D5 recording; D6 tone knobs; D9 custom
   stations; D10 export.
6. **Identity** — C8 passport; B2 wide-window redesign; E2 → E3 skins.
   F1 (GitHub + CI) can land at any point, earlier is better.

---

## 8. Quality bar (definition of done)

- RAM while playing stays in the low tens of MB; no growth over a multi-hour
  session.
- Startup to interactive in roughly two seconds on modest hardware.
- No jank with visualizer + ticker + animations running together.
- Contrast verified per theme (red-on-gold subtitles are the known weak
  spot); keyboard navigation complete; pixel fonts stay legible at mini
  size.
- radio-browser attribution intact in every build.
- New must-work behaviors are polled or test-covered — never dependent on
  Tauri event delivery (see AGENTS.md invariant #12).

---

## 9. Out of scope (guard against scope creep)

Podcasts · Spotify/DRM services · accounts or cloud sync · AI features ·
station schedules/EPG · multi-language UI · macOS/Linux builds. Revisit only
after the §7 batches 1–4 land.
