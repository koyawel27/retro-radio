# Architecture — one engine, many presentations

Revision 2 (2026-11-16). Adds the full interface dependency map (§2), skin
load failure recovery and overlapping-switch rules (§6), the CLASSIC
guarantee (§4), and the neutral song-title wording (§3).

## 1. The problem in the current code

`audio.js` is both the transport state machine and the LCD painter;
`search.js` is both the query engine and the search bar; `sleep.js` is both
the timer and its button and panel; `render.js` is lists, preset logic and
menus together. `dom.js` freezes ~45 element ids at import time. A skin with
a different DOM has nowhere to plug in.

What already survives a skin change: the `Audio()` object is created in JS
and appended to `<body>` (`audio.js:14`, `:303`), the WebAudio graph hangs
off that element, and collections live in `state.js`.

## 2. Interface dependency map (read from source at `38c5510`)

Every place where logic that must become engine code touches the interface
today. This is the work list for the engine split; nothing here is changed
yet.

### 2.1 Per module

| Module | Engine logic inside it | Interface it touches directly | Other modules it calls for UI |
|---|---|---|---|
| `audio.js` | the `<audio>`, tune/retry/backoff, buffer watchdog, volume + fade, mute, ICY title intake, mediaSession, tray tooltip/EQ, resume-on-launch, data estimate | `lcd`, `lcdTitle`, `lcdText`, `lcdSong`, `lcdStatus`, `lcdMeta`, `faceplate[data-state]`, `btnPlay`, `btnPlayLabel`, `btnStop`, `btnMute`, `vol`, `volSlider` (`--vol`), `volPct`; body classes `playing`, `has-song`; reads `body.mini` | `render.refreshActiveRows / renderHistory / renderLog / stepPreset`, `visualizer.initVisualizer` |
| `search.js` | query building, latest-query-wins sequence, paging, emergency fallback, filter list loading | `searchInput`, `btnGo`, `btnClearSearch`, `btnFilters`, `filterDrawer`, `filterChips`, `selCountry/Tag/Sort/Bitrate` (it fills the `<option>`s itself), `list` (writes hint HTML), `btnMore`, `btnRetryFilters`; `dom.setNet` | `render.renderList` |
| `sleep.js` | countdown, step cycle 0/15/30/60, custom minutes, final-minute fade, pause at zero | `btnSleep` (pressed class, title, click, context menu), body class `sleep-on`, borrows the LCD clock via `dom.setClockDisplay`, builds and positions `#sleepPanel` | `audio.pausePlayback / setVolumeFade` (engine calls — fine) |
| `sfx.js` | blip + static synthesis, gating | global click listener keyed on CLASSIC class names (`.btn, .tab, .preset, .skin`); reads `btnSleep.pressed` to know a timer is running | — |
| `render.js` | preset step/store/clear, favourite toggle, list cursor index, copy-to-clipboard, open homepage | every list (`list`, `faveList`, `historyList`, `logList`, `tapeList`), `presetStrip`, `seekLabel`, `tabs`, `hits`, `presetCount`, `btnClearHist`, `#stationMenu`; reads which view is hidden | dispatches `rr:play`, `rr:status` |
| `scan.js` | weighted random pick honouring filters | none | dispatches `rr:play`, `rr:status` |
| `service.js` | settings toggles, M3U/JSON backup, import, ADD STATION validation | `btnService`, builds the panel; body class `lowbw`; reads `body.dataset.theme`; **sets volume by firing an `input` event on `#vol`** (`service.js:93-94`) | `render.renderStrip / renderFaves`, `themes` |
| `visualizer.js` | AudioContext + analyser creation, bin mapping, envelopes | `viz` canvas; reads `body.dataset.material`; MutationObserver on `body[data-theme]` | — |
| `bridge.js` | 500 ms poll of tray play/pause + mini flag, window commands, pin state | `btnMini`, `btnPin`, `btnWinMin/Max/Close`, `masthead` (double-click); body classes `tauri`, `mini`, `pin-on` | `audio.togglePlay` |
| `main.js` | keyboard map, Konami, boot order | reads `view-browse` hidden and `body.mini` to route arrow keys; `btnScan`, `seekPrev/Next`, `skinBtn` | everything |
| `dom.js` | NET online/offline, 1 s clock tick, clock override | `netLed`, `netStatus`, `clock` | — |
| `themes.js` | none (pure presentation) | `skins`, `skinChip`, `.skin`, `body[data-theme]`, `body[data-material]`, `<style id="theme-vars">` | — |
| `state.js`, `api.js`, `proxy.js`, `tz.js` | all engine | none | — |

### 2.2 State that currently lives in the DOM

These are read back from elements today, so they must become engine state
**before** any painter is moved, or behaviour changes silently.

| DOM fact read as state | Read by | Becomes |
|---|---|---|
| `lcdStatus` has class `st-err` | `audio.js:361` (retry when back online) | `player.transport === 'nosignal'` |
| `btnMore` is hidden | `render.updateHits` (the `+` suffix), `search.js` | `search.hasMore` |
| `btnSleep` has class `pressed` | `sfx.js:25` (mute blips while a timer runs) | `sleep.getState().active` |
| `view-browse` is hidden | `main.js` arrow-key routing | `skin.keyContext().listFocused` (asked of the active skin) |
| `body.mini` | `audio.js`, `main.js` | `window.mini` (Rust stays authoritative, invariant 7/12) |
| `btnMute.pressed`, `audio.muted` | paint only | `player.muted` |
| `filterDrawer.open` | `search.js` | presentation-only; stays in the skin |
| `<select>` options for country/genre | filled by `search.js` | `search.countries`, `search.tags`, `search.filtersFailed` |
| list hint HTML (`SCANNING…`, `DATABASE OFFLINE…`) | written by `search.js` | `search.status: 'loading' \| 'ok' \| 'emergency'`; the skin words it |
| clock override closure | `sleep.js` → `dom.js` | `sleep.getState().remaining`; each skin decides where to show it |
| volume slider value | `service.js` import path | `player.setVolume()` |

### 2.3 Cross-module events

| Event | Sent by | Handled by | After the split |
|---|---|---|---|
| `rr:play` | `render`, `scan`, `main`, presets | `audio` (tune), `sfx` (static) | unchanged (invariant 3) |
| `rr:status` | `scan`, `render`, `service` (transient LCD text, then `{restore:true}`) | `audio` paints `lcdStatus` | engine `notice` in the snapshot (`{text, kind, until}`), painted by the skin; the event name stays as the way to raise one |
| `rr:meta` | `proxy.js` | `audio` | unchanged |
| `rr:state` (new) | engine | active skin | the only engine → skin channel |

### 2.4 Things every skin must provide (they are in CLASSIC's markup today)

Window drag region and minimise / maximise / close (the window is
frameless); MINI/RESTORE and PIN; SERVICE (settings, backup, add station);
SLEEP entry point; skin picker; NET state; a place for transient notices.
The shared panels (§5) cover SERVICE, sleep minutes, the station context
menu and the skin picker so a skin only supplies the buttons.

## 3. Target shape

```
┌────────────── ENGINE (imports nothing from dom.js or any skin) ──────────────┐
│ state.js          store, presets, favourites, history, songs                │
│ engine/player.js  the one <audio>, retries, volume/fade, title intake,      │
│                   mediaSession, tray                                         │
│ engine/analyser.js AudioContext + analyser, fail-safe (invariant 11)         │
│ engine/search.js  query, sequence, paging, filter lists, status              │
│ engine/sleep.js   countdown, steps, fade                                     │
│ engine/presets.js step / tune / store / clear, favourite toggle              │
│ engine/library.js settings, backup/import, add station                       │
│ engine/window.js  polls, mini, pin, window profile commands                  │
│ engine/keys.js    one keyboard map; asks the skin for context                │
│ api.js scan.js sfx.js proxy.js tz.js                                         │
└──────────────┬───────────────────────────────────▲───────────────────────────┘
        snapshot + rr:state                    commands
┌──────────────▼───────────────────────────────────┴───────────────────────────┐
│ SKIN HOST (skinhost.js)  one active skin, switch queue, failure recovery     │
│ skins/classic   today's markup, style.css, themes.js — static, always there  │
│ skins/deck  skins/platter  …   loaded on demand                              │
│ ui/stationlist.js  ui/panels.js   shared widgets any skin can mount          │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Engine → skin: one snapshot

`engine.getState()` returns a plain object; `rr:state` fires on change.

```js
{
  transport: 'standby' | 'tuning' | 'onair' | 'nosignal',   // today's FACEPLATE_STATE
  statusText: 'ON AIR',                 // exactly today's LCD strings
  station: { uuid, name, countrycode, codec, bitrate, favicon } | null,
  song: 'Artist — Title' | null,        // null = no title received so far
  meta: 'AAC 128K · PT', localTime: '06:12',
  onAirSince: 1731700000000 | null,
  volume: 62, muted: false,
  presets: [/* 8 × record | null */], activePreset: 1,       // -1 if none
  sleep: { active: false, remaining: 0, minutes: 0 },
  search: { status, hasMore, count, countries, tags, filtersFailed, query, filters },
  notice: null | { text, kind },
  net: true, mini: false, pinned: false, lowBw: false,
}
```

**Song titles.** `song` is `null` until a title arrives and the engine makes
no claim about why. A skin shows nothing at first and, once on air, may show
the neutral text **"No song title received"**. No skin says a station
"sends no titles": a title can arrive late, and in a plain browser (no
proxy) titles never arrive from any station.

### Skin → engine: commands

`play(station)`, `toggle()`, `stop()`, `setVolume(n)`, `toggleMute()`,
`stepPreset(±1)`, `tunePreset(i)`, `storePreset(i)`, `clearPreset(i)`,
`toggleFavorite(st)`, `scan()`, `search.set({query, country, tag, sort,
bitrate})`, `search.more()`, `search.retryFilters()`, `sleep.cycle()`,
`sleep.set(min)`, `sleep.off()`, `window.toggleMini()`, `window.setPinned()`,
`skins.request(id)`. `rr:play` stays for list rows.

### Levels for visuals

`analyser.read(array)` and `analyser.level()` (0..1). The engine owns one
`requestAnimationFrame` loop and calls the active skin's `frame(t)` only
while on air and visible. Without the proxy `level()` is 0 and skins rest.

### The skin contract

```js
export default {
  id: 'deck', label: 'DECK', contract: 1,
  finishes: ['silver', 'black'],
  geometry: { full: { w: 880, h: 420, resizable: false },
              mini: { w: 400, h: 110 }, drawer: { h: 260 } },
  mount(root, engine, ctx) {},   // ctx.signal: AbortSignal for every listener
  unmount() {},
  frame(t, analyser) {},         // optional
  setMini(on) {}, setDrawer(open) {},
  keyContext() { return { listFocused: false, dial: false }; },
};
```

Skin CSS is one file scoped under `body[data-skin="<id>"]`.

## 4. The CLASSIC guarantee

CLASSIC is not migrated *into* the skin system; the skin system is built
*around* it.

- Its markup stays static in `index.html` with every existing id, wrapped in
  one container (`#skin-classic`). It is **hidden and shown, never created
  or destroyed**, so first paint, the 46 existing tests and `dom.js` ids are
  unchanged.
- `style.css`, `themes.js`, the six themes (CRT, WALNUT, FIELD, SUNSET,
  BOOMBOX, locked GAME KID), the three materials, F2 cycling, the Konami
  unlock, the resizable window, the ≥ 900 px wide layout and the 400×250
  mini all keep their current behaviour and their current storage keys
  (`rr.theme`, `rr.konami`).
- CLASSIC is the default for new and existing installs (`rr.skin` absent →
  `classic`), is imported statically, and is the fallback for every failure
  in §6. It cannot fail to *load* because nothing about it is loaded later.
- Acceptance proof, every phase: existing tests pass **unmodified**, and
  baseline screenshots of the six themes at 430×660, 1280×720 and mini are
  pixel-identical.

## 5. Shared widgets

- `ui/stationlist.js` — collections, tabs, search field, filter controls,
  MORE, keyboard cursor, ♥, context menu; a skin passes a row template and a
  layout mode (`rows` | `grid`). User content only via `textContent`.
- `ui/panels.js` — SERVICE, sleep minutes, add station, skin picker, station
  menu: built once, positioned by the host, styled by a small neutral sheet
  plus per-skin variables. CLASSIC keeps its current panels unchanged.

## 6. Skin switching, failure recovery, overlapping requests

### 6.1 A switch is a transaction

1. **Request.** `skins.request(id)` records `wanted = id`. Same as the
   active skin and nothing running → no-op.
2. **Prepare** (the old skin stays mounted and fully usable): import the
   module, load its CSS and wait for `load`/`error`, each with a 5 s
   timeout; validate the contract (`contract` version, functions present,
   geometry numeric and within limits); check the full size fits the
   current monitor's work area.
3. **Commit.** If `wanted` changed while preparing, drop this preparation
   and start over with the newest id. Otherwise: close any drawer or panel →
   `old.unmount()` → abort `ctx.signal` → hide/clear the old root → apply the
   window profile and take the size from the command's **return value** →
   build the new skin in a **detached** container → attach → paint from
   `engine.getState()`.
4. **Confirm.** Write `rr.skin` only after the first successful paint.

No step touches the `<audio>` element, the AudioContext, the proxy
connection or any engine timer.

### 6.2 Overlapping requests

- One transaction runs at a time. Requests during *prepare* replace
  `wanted` (latest wins; intermediate ids are never mounted). Requests
  during *commit* wait and run next.
- MINI toggles, drawer toggles and F2 during a transaction are queued and
  applied to the skin that ends up mounted. Engine commands (play, stop,
  volume, presets, media keys, tray) are never queued — they do not depend
  on a skin.
- A `switchSeq` number guards every awaited step, the same latest-wins
  pattern `search.js` already uses.

### 6.3 Failure handling

| Failure | Detected by | Result |
|---|---|---|
| Module import fails or times out | prepare | Old skin stays. Notice "SKIN <NAME> FAILED TO LOAD". `rr.skin` unchanged. |
| CSS fails or times out | prepare | Same. |
| Contract invalid / geometry out of limits | prepare | Same, plus a console error naming the field. |
| Skin does not fit the screen | prepare | Old skin stays. Notice "<NAME> NEEDS 880×420". |
| `old.unmount()` throws | commit | Logged; host aborts `ctx.signal` and clears the root itself, then continues. |
| Window profile command fails or returns a different size | commit | Roll back: previous profile, previous skin re-mounted. |
| `mount()` throws | commit | Detached container discarded; previous skin re-mounted with its profile. If that also fails → CLASSIC. |
| `frame()` or an `rr:state` handler throws | runtime | Call is caught. 3 errors within 10 s → switch to CLASSIC with a notice; `rr.skin` reset to `classic`. |
| App closed or crashed mid-switch | next boot | A boot marker (`rr.skinBoot`) set before loading a non-CLASSIC skin and cleared after its first paint. Marker still set at boot → start in CLASSIC, show a notice, clear it. |
| User cannot reach the picker in a broken skin | any time | `Ctrl+Shift+F2` is handled by the engine key map, not the skin: force CLASSIC. *(Proposed default; a tray menu item is optional — it needs Rust.)* |

Because CLASSIC's DOM is never removed (§4), "fall back to CLASSIC" is
"unhide it and set its window profile" — there is nothing left that can
fail to load.

### 6.4 Tests that prove it (fake skins, no real device needed)

`throwOnImport`, `slowImport` (beyond the timeout), `missingCss`,
`badContract`, `tooLarge`, `throwOnMount`, `throwOnUnmount`, `throwOnFrame`.
For each: exactly one skin root visible afterwards, one skin stylesheet,
correct `rr.skin`, the notice text, and — in the Tauri-sim spec — the same
`HTMLAudioElement`, `paused === false`, `currentTime` still advancing, no
second `/stream` request. Plus a rapid-switch test (A → B → A → C fired
within one frame ends on C, B never mounted) and a mini-during-switch test.

## 7. Themes versus skins

- `rr.skin` picks the device; `rr.theme` keeps picking the CLASSIC palette.
- A device skin's colours are **finishes** (`rr.finish.<id>`), data next to
  the skin, validated like `THEMES`.
- F2 cycles palettes/finishes inside the current skin. The skin picker
  switches device.

## 8. Window geometry (essential) — separate from transparency (optional)

See FEASIBILITY §6 for the split. In short: per-skin size, minimum size,
mini size, drawer growth and remembered geometry are **required** and use
only window calls the app already makes for mini (`set_size`,
`set_resizable`, `set_position`). Transparency is a different, optional
track; nothing in this architecture depends on it.

## 9. What changes in AGENTS.md if this is approved

| Invariant | Change |
|---|---|
| 3 `rr:play` | unchanged |
| 4 Themes are data | unchanged for CLASSIC; finishes are data per skin |
| 5 DOM ids are the contract; only `dom.js` calls `getElementById` | **Revised:** still true for CLASSIC. Engine modules import nothing from `dom.js`. Each device skin owns its own element map. |
| 7 `body.mini` couples CSS and Rust | **Revised:** mini size comes from the active skin's profile; CLASSIC's stays 400×250; `body.mini` remains the CSS hook |
| 9 STATIONS counter has one owner | owner becomes `ui/stationlist.js` (reads `search.hasMore`) |
| 10–12 proxy, fail-safe visualizer, polling | unchanged |
| Module graph | engine → ∅ UI; skins → engine + ui; host → skins. Acyclic; enforced by a test that greps engine imports. |

## 10. Migration order

Additive first, CLASSIC the only client throughout:

1. Engine state that today lives in the DOM (§2.2) gets real fields, with
   the DOM still written as before.
2. Module by module, logic moves to `engine/*` and the remaining DOM code
   becomes a CLASSIC painter subscribed to `rr:state`.
3. Lists and panels become shared widgets with CLASSIC as first client.
4. Only then: host, window profile, first device skin.

After every step the existing tests pass unmodified and the baseline
screenshots match, so work can stop at any step and still ship.
