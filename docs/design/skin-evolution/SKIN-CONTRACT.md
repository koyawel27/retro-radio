# Skin contract v1 (frozen for Phase 2–5)

Written by the orchestrator before Phase 2. Every device skin and the host
build against this. Changing it after the freeze needs the orchestrator, and
every registered skin's tests must be re-run.

## 1. Where things live

```
app/js/skinhost.js            the host: registry, switch transaction, failure recovery
app/js/skins/registry.js      the list of device skins: [{id, label, load: () => import('./deck/skin.js')}]
app/js/skins/<id>/skin.js     default export = the skin object (§3)
app/js/skins/<id>/skin.css    loaded by the host as <link data-skin-css="<id>">
app/js/ui/*.js                shared widgets (station list, panels, knob)
app/ui.css                    shared widget CSS, scoped under body[data-skin]:not([data-skin="classic"])
```

## 2. How CLASSIC is hidden — no wrapper, no restructuring

- `index.html` gains exactly one element, after `</footer>` and before the
  script: `<div id="skinRoot" hidden></div>`. CLASSIC's markup is otherwise
  untouched (no wrapper, so no selector or layout can change).
- `body[data-skin]` is set by the host: absent or `"classic"` → CLASSIC.
- While a device skin is active, CLASSIC's top-level blocks are hidden by
  one rule in `ui.css`:
  `body[data-skin]:not([data-skin="classic"]) :is(.flicker, #crt, .masthead, #lcd, .deck, #tapeLog, #seekRow, main.screen, footer.statusbar) { display: none !important; }`
  and `#skinRoot` is shown. CLASSIC's DOM stays alive; its painters keep
  running harmlessly (they are cheap) — this is the zero-risk fallback.
- Shared panels (`#servicePanel`, `#sleepPanel`, `#stationMenu`, the add
  station panel) are body children created on demand; they are **not** in
  the hide list, so any skin can open them.

## 3. The skin object

```js
export default {
  id: 'deck',                     // lowercase, matches folder and registry
  label: 'DECK',                  // shown in the picker
  contract: 1,
  finishes: [                     // F2 cycles these; [0] is the default
    { id: 'silver', label: 'SILVER', vars: { '--dk-body': '#c9ccd2', … } },
  ],
  geometry: {
    full:   { w: 880, h: 420, resize: 'none' },   // 'none' | 'height' | 'both'
    mini:   { w: 400, h: 110 },
    drawer: { h: 260 },                           // 0 = no drawer
    minFull: { w: 880, h: 420 },                  // for resize: 'height', the minimum
  },
  mount(root, ctx) {},   // build DOM inside root. ctx = §4. Must not touch anything outside root
                         // except opening shared panels and body classes it owns (none by default).
  unmount() {},          // optional: extra cleanup; the host aborts ctx.signal and empties root anyway
  frame(t, analyser) {}, // optional: called by the host's single rAF loop while
                         // transport === 'onair', the page is visible and
                         // prefers-reduced-motion is off. Must be cheap.
  setMini(on) {},        // switch between full and mini layout (window already resized)
  setDrawer(open) {},    // show/hide the drawer contents (window already resized)
  setFinish(id) {},      // apply finish vars (host also sets them on root)
  keyContext() { return { listFocused: false, mini: false }; },
  keyActions: { cursorMove(d) {}, cursorPlay() {} },  // optional; host merges with defaults
};
```

## 4. `ctx` given to mount

```js
{
  signal,                 // AbortSignal — abort = unmount; use for every listener
  engine: {
    getState, subscribe,                      // engine/snapshot.js
    play(st), toggle(), stop(), setVolume(n), toggleMute(),    // engine/player.js
    tunePreset(i), storePreset(i), clearPreset(i), stepPreset(d), toggleFavorite(st), // engine/presets.js
    search: { setQuery, setFilter, more, doSearch, loadFilters, getFilterLists },     // engine/search.js
    sleep:  { cycle, set, off, getSleep, fmtSleep },                                 // engine/sleep.js
    scan(),                                                                          // scan.js
    window: { toggleMini, togglePinned, minimize, toggleMaximize, close, isTauri },  // engine/window.js
    analyser: { read, level, bins, isActive },                                       // engine/analyser.js
  },
  ui: {
    stationList(container, getItems, opts),   // ui/stationlist.js createStationList
    knob(el, opts),                            // ui/knob.js (rotary control)
    openService(), openSleep(evOrAnchor), openPicker(anchor),  // ui/panels.js
    stationMenu(e, st),
  },
  setDrawer(open),        // asks the host to grow/shrink the window and call skin.setDrawer
  notice(text, kind),     // transient notice via the existing rr:status path
  store,                  // read-only use of state.js store (favorites, history, songs, presets)
}
```

## 5. Rules for every skin (checked by the skin kit)

1. Everything is inside `root`. User content only through `textContent`.
2. Every control a user can click has an accessible name (text or
   `aria-label`) and carries `data-sfx` if it should blip.
3. Text floors: Press Start 2P ≥ 8 px, VT323 ≥ 15 px, any other face ≥ 10 px.
4. Song line: show the title once received; while on air with none, the
   exact text `No song title received`. Never claim the station sends none.
5. No control implies seeking, track time, tape position, scratching, pitch,
   frequency numbers, signal strength, album art or an alarm (CONCEPTS §1).
6. A drag region: at least one element with `data-tauri-drag-region`, plus
   window buttons (minimise, close; maximise only if `resize !== 'none'`)
   shown only when `body.tauri`.
7. Must expose: play/pause, stop, volume (+ wheel), mute, presets P1–P8
   (tune; store via right-click and long-press; Shift+n works globally),
   favourite toggle for the current station, the four collections with
   search + four filters + MORE (via `ui.stationList` and the search API),
   SCAN, sleep (click cycles; right-click opens the minutes panel), status,
   station, song, mini/restore, pin, SERVICE (`ui.openService()`), and the
   skin picker (`ui.openPicker()`).
8. Uses the snapshot for state; never reads CLASSIC's DOM.
9. Animation only in `frame()` (transforms/opacity); CSS animations must be
   gated on `body:not(.rr-still)` — the host sets `rr-still` while hidden or
   under reduced motion.
10. Station logos: optional, small, never structural; generated labels
    (name + country + colour hashed from uuid via `ui.hashColor(uuid)`).

## 6. Test hooks (test-only, no production behaviour)

- `?skin=<id>` in the URL is NOT supported (no hidden switches). Tests select a
  skin by seeding `localStorage['rr.skin']` before load, or by calling
  `window.__rrSkins.request(id)` — `skinhost.js` exposes `window.__rrSkins =
  { request, active, registry }` always (it is the same API the picker uses).

## 7. Role markers (added before DECK, part of contract v1)

Every skin marks its controls and readouts with `data-rr="<role>"` so the
shared skin kit can test any skin without knowing its layout. One element
per role unless noted. Markers are test-neutral attributes (no styling).

| Role | Element |
|---|---|
| `play` | play/pause control (also the START/STOP or PLAY key) |
| `stop` | stop control |
| `mute` | mute control |
| `volume` | the volume control (knob, fader or wheel); must respond to wheel |
| `preset` + `data-slot="0..7"` | each preset slot (8 elements); click tunes, contextmenu stores |
| `fav` | favourite toggle for the current station |
| `scan` | SCAN |
| `sleep` | sleep control (click cycles, contextmenu opens minutes panel) |
| `mini` | mini/restore toggle (visible in both layouts) |
| `pin` | always-on-top toggle |
| `service` | opens SERVICE |
| `picker` | opens the skin picker |
| `browse` | opens the browse drawer/panel (omit if the list is always visible) |
| `list` | the station list container (from `ui.stationList`) |
| `tab` + `data-tab="browse|faves|history|log"` | collection tabs |
| `search` | the search input |
| `filter` + `data-filter="country|tag|sort|bitrate"` | the four filters (select or equivalent) |
| `more` | MORE |
| `station` | station name readout |
| `song` | song readout (title, or `No song title received`, or empty) |
| `status` | status readout (short state word or full status text) |
| `meta` | codec/bitrate/country readout (may be absent in mini) |
| `drag` | the drag region (also has `data-tauri-drag-region`) |

In mini layout, roles that are not shown are simply absent from the DOM or
hidden; the kit checks the mini parity list in CONCEPTS for that skin.
