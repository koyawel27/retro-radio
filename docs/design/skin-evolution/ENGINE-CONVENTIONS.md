# Engine split conventions (Phase 1)

Every Phase 1 task follows these rules. Written by the orchestrator; task
cards refer here.

## Layout

```
app/js/engine/<name>.js        logic + state. NO dom.js import, NO getElementById,
                               NO querySelector, NO element writes, NO body classes.
                               Publishes state through engine/snapshot.js publish().
                               Exposes commands as exported functions.
app/js/skins/classic/<name>.js CLASSIC's DOM code for that area: imports dom.js,
                               subscribes to the snapshot (or is called by the
                               engine through a registered painter, see below),
                               wires CLASSIC buttons to engine commands.
app/js/<old>.js                stays at its path with EXACTLY its current exports
                               (tests and other modules import them). After the
                               move it is a thin shim: `export { … } from
                               './engine/<name>.js'` plus `init…()` that calls
                               the engine init and the CLASSIC painter init.
```

## Keeping CLASSIC pixel-identical

- CLASSIC must render exactly as before: same elements, ids, classes, text,
  timing of text changes (e.g. the 1.5 s VOL transient, the 8 s mini
  alternation), same body classes (`playing`, `has-song`, `sleep-on`,
  `lowbw`, `pin-on`, `mini`, `tauri`).
- Body classes are presentation: the CLASSIC painter sets them from the
  snapshot, not the engine.
- Order matters where it is visible: if a DOM write used to happen
  synchronously inside a command, the CLASSIC painter must still apply it
  before the next paint. Prefer a **synchronous painter hook** over the
  microtask-coalesced `rr:state` event when timing could show: the engine
  module exports `setPainter(obj)` and calls `painter?.method(...)` at the
  exact place the DOM write used to be. `rr:state` is for future skins.
- Never change a status string, timer length, retry count or event name.

## Engine purity check

`grep -nE "dom\.js|getElementById|querySelector|document\.body|classList|\.textContent|innerHTML" app/js/engine/*.js`
must find nothing outside comments. `document.addEventListener` /
`document.dispatchEvent` for `rr:*` events are allowed (they are the bus).

## Module graph

engine → state.js, api.js, proxy.js, tz.js, other engine modules only.
skins/classic → dom.js, engine, state.js, render.js, and the shim modules
(audio.js, themes.js, …) where needed — allowed because shims are loaded by
main.js first and no engine module imports a skin (added after T1.4).
Acyclic. No engine module imports a skin.

## Tests

- No existing test file may be edited. Existing tests are the regression net.
- New tests go in new files named in the task card.
- Per task: run your card's targeted specs plus `tests/baseline` (24 tests,
  zero pixel diff). The orchestrator runs the full suite at integration.
- Known flake: a smoke test can time out in `boot()` under load; a failure
  only counts if it reproduces when re-run alone.
