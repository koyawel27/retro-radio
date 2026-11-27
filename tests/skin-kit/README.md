# Skin kit (T2.4)

One Playwright suite that applies the same acceptance requirements (PLAN §1.3)
to every device skin. It finds controls only by the SKIN-CONTRACT §7 role
markers (`data-rr="…"`); it never uses a skin's own selectors.

```bash
npx playwright test --config tests/playwright.config.mjs tests/skin-kit          # all skins present
SKINKIT_ONLY=deck npx playwright test --config tests/playwright.config.mjs tests/skin-kit   # one skin
```

`npm run test` picks it up too (`*.spec.mjs`). The server on 127.0.0.1:8931 is
reused.

## Which skins are tested

`skins.mjs` lists DECK, PLATTER, RACK, TIMBER and FLIP with their CONCEPTS §7
numbers. A skin is tested only when `app/js/skins/<id>/skin.js` exists, so the
kit passes before a skin lands and covers it as soon as it does. The kit's own
fixture skin (`kitfix`, in `fixture-skin/`) is always tested. If the registry
does not list a skin yet, the kit registers it with `registerSkin()`.

## Requirement → test map

| PLAN §1.3 | File | Tests (named `<id>: …`) |
|---|---|---|
| 1 Parity | `parity.spec.mjs` | every role present (8 presets, 4 tabs, 4 filters, drag region, window buttons under `body.tauri`, nothing added outside `#skinRoot`); play/stop/mute/volume wheel; presets click tunes, right-click and Shift+n store; fav, SCAN, sleep click and right-click panel; mini/restore (+ mini parity roles), pin, SERVICE, picker (DEVICE row focused); browse tabs, search, four filters, MORE; readouts follow the snapshot (including "No song title received"); keyboard Space/M/1–8/↑/F2 |
| 2 Honest controls | `honest.spec.mjs` | no control text, aria-label, title or placeholder matching the dishonest-word pattern; no slider except volume; every control has an accessible name. Checked in standby, on air, drawer and mini |
| 3 Switch continuity | `continuity.spec.mjs` | real WAV stream through a fake proxy; CLASSIC→skin→CLASSIC→skin→kitalt→skin→CLASSIC keeps the same `<audio>` playing with `currentTime` advancing; exactly 1 `/stream` request |
| 4 Failure recovery | `recovery.spec.mjs` | from the mounted skin: import throws, contract invalid, too large, mount throws (previous skin re-mounted), window profile fails. Each must leave the skin active and working, with its notice shown. Then Ctrl+Shift+F2 → CLASSIC |
| 5 Text & content | `content.spec.mjs` | 5 content sets × scales 1/1.25/1.5/2. Audit in standby, on air with probe stations and songs, the drawer and mini; `<b>&amp;` shown as literal text |
| 6 Geometry | `geometry.spec.mjs` | contract = CONCEPTS §7; the host's applyProfile gets full/mini/drawer; drawer grows by +h then −h; fit check at 1093×574, w−1, h−1 and 1536×824; window buttons hidden outside Tauri |
| 7 Reduced motion / hidden | `motion.spec.mjs` | `rr-still`, 0 `frame()` calls, no running CSS animation under reduced motion and while hidden; frames resume when the page is visible again |
| 8 Baselines | `baselines.spec.mjs` | full standby, full on air, drawer, mini on air, and on air in the second finish. Zero pixels may differ |
| 9 CLASSIC unchanged | `parity.spec.mjs` (keyboard test) | after Ctrl+Shift+F2: no `body[data-skin]`, `#skinRoot` hidden, no skin CSS. CLASSIC's pixels are covered by `tests/baseline` |
| 5 Measured contrast | `contrast.spec.mjs` | WCAG 1.4.3 measured from pixels: full standby, full on air (title received), the drawer (if any) and mini, in **every finish** (cycled with F2), scale 1. One screenshot per state per finish |
| — | `selftest.spec.mjs` | the fixture in `fault=dirty` mode has one deliberate defect per check, and every one must be reported. This proves the checks can fail. That includes contrast (`LOW INK`, #777 on #666, about 1.3:1); the clean fixture must have zero contrast findings |

## Adding a skin

1. Its entry in `skins.mjs` already exists for the five planned skins. Check
   `geometry` against the skin's contract and `miniRoles` against its mini
   (PLATTER's and RACK's are provisional).
2. Allow-lists, only where CONCEPTS explicitly allows something:
   `honestAllow` (RegExp on control text), `sliderAllow` (CSS selector), and
   `truncatable` (extra roles or selectors that may shorten text).
3. Run the kit with `SKINKIT_ONLY=<id>`. Failures belong to the skin. Do not
   loosen a check.

## Accepting a skin's baselines

The first time the orchestrator accepts a skin at its gate:

```bash
npx playwright test --config tests/playwright.config.mjs tests/skin-kit/baselines.spec.mjs --update-snapshots -g "<id>:"
```

Then run it three times without the flag; all three must pass. The images go
to `baselines.spec.mjs-snapshots/<id>-*-win32.png`. A skin without accepted
images is **skipped**, not failed. As with `tests/baseline`, the images only
hold on this machine and browser (MANIFEST.md); never re-capture to hide a
difference.

How the screenshots are pinned: the clock is frozen at
2026-03-14T09:26:53Z, `Math.random` is seeded, and every non-local request is
refused or mocked. `capture.css` stops CSS animations and transitions, and the
capture uses `animations: 'disabled'`, `--disable-partial-raster`, scale 1 and
the dark colour scheme. The skin's `frame()` is replaced with a no-op before
mount, so reels, needles and platters stay at their mount position.

## Harness notes

- `kit.mjs boot()` provides:
  - the content fixtures (`tests/fixtures/content`) behind an API mock that
    honours name, countrycode, tag, offset and limit;
  - a `__TAURI__` stub (engine-state/tauri-sim pattern) for `body.tauri`,
    stateful `toggle_mini_mode`, window-profile answers and the real
    `stream-meta` song path;
  - recorders: `__notices`, `__plays`, `__invokes`;
  - a controllable `screen.availWidth/availHeight`.
- Mini goes through the skin's own `mini` control. The Tauri stub returns the
  new state, and the kit resizes the viewport the way Rust would. Opening the
  drawer works the same way (+drawer.h).
- `frame()` is counted by wrapping the default export of the module the
  registry entry loads. It is the same module instance the host uses.

## Audit heuristics and their limits (`kit.mjs audit`)

- **Font floors**: the computed `font-size` of each visible text node's
  parent: Press Start 2P ≥ 8, VT323 ≥ 15, any other face ≥ 10. Non-Latin text
  set in Press Start 2P (which falls back to another face) must be ≥ 10.
  - Not caught: CSS transforms that scale text down.
  - Not checked: the ≥ 11 px rule for names.
- **Truncation**:
  - What counts: horizontal overflow beyond an `overflow: hidden/clip`
    ancestor (1 px tolerance); an active ellipsis; or a vertical clip that
    hides more than 30 % of the text box. The 30 % margin allows for fonts
    whose content box is taller than the line box. Text that a scrolling list
    has moved out of view is not truncation.
  - Where it is allowed: inside a `truncatable` role (station, song, list,
    preset), or in a label whose text is part of the current station, song or
    a preset name (tape labels, spines, sleeves).
  - Where it is reported: anywhere else.
  - "Full text reachable" means `title`/`aria-label` on the element or an
    ancestor up to its role element, or a CSS animation (a marquee).
  - Not caught: text shortened in JavaScript.
- **Leaving the device**: the visible part of the text must stay inside
  `#skinRoot`. The skin's painted outline is not known; under `#skinRoot`'s
  `overflow: hidden`, text past the edge shows up as truncation.
- **Overlaps**: every pair of visible interactive elements (buttons, inputs,
  selects, ARIA button/slider/tab, data-rr controls) is checked, using boxes
  clipped by their ancestors. Overlaps under 1 px are ignored. Overlap
  between ancestor and descendant is allowed. Only boxes are compared, not
  painted shapes, so round knobs are treated as their squares.
- **Hit test**: `elementFromPoint` at the centre of each visible data-rr
  control's clipped box must return the control or a descendant. Only the
  centre is tested.
- **Stray values**: `undefined`, `null`, `NaN`, `· ·`/`··`, or a bare `0K`
  anywhere in `innerText`, `title` or `aria-label`.
- **Missing glyphs**: the rendered width of a text node holding CJK must be
  ≥ 0.4 × font-size × its non-space characters; for Arabic or Hebrew, ≥ 0.25
  (joined letters are narrow).
  - Caught: zero-width or collapsed glyphs.
  - Not caught: tofu boxes, which have normal width. Real fallback fonts are
    a native-check item (M1/M2).
- **RTL**: the skin's root keeps `direction: ltr`. Visual order is not
  checked.
- **Display scale**: `deviceScaleFactor` in headless Chromium is not WebView2
  at a real Windows scale. The audit is geometric only, and whether 1 px
  details still render is not checked by pixels.
- **Honest words**: the requested pattern, with "33" narrowed to speed labels
  (33⅓, 33 RPM, 33/45) so a sleep countdown like "14:33" is not flagged.
  - Excluded as user content: list rows, station/song/meta readouts, preset
    labels and `<option>`s.
  - Not tested: gestures that could mislead (platter drag, dial), which
    belong in skin-specific specs (PLAN §1.3 item 2).
- **Geometry**: the Rust-side clamp of the drawer to the work area cannot be
  observed in a browser.

## Measured contrast (`kit.mjs contrastAudit`)

Skins no longer report their own contrast; the kit measures it.

1. Every visible element inside `#skinRoot` that has its own non-whitespace
   text node is collected. Its text colour is the computed
   `-webkit-text-fill-color` (= `color` unless the skin set it; `currentColor`
   is already resolved), or `fill` for SVG text. Its alpha is multiplied by
   the `opacity` of the element and every ancestor. Disabled controls
   (`:disabled`, `aria-disabled="true"`) are exempt, as WCAG allows.
2. The text boxes are the client rects of its own text nodes
   (`Range.getClientRects`, one per line), inset 1 px and clipped by every
   `overflow` ancestor, `#skinRoot` and the viewport. Hidden or fully
   clipped text is skipped.
3. One injected style makes every glyph transparent (`-webkit-text-fill-color`,
   `text-shadow: none`, caret, decoration, stroke, placeholder and SVG text
   fill; `transition: none`). `color` itself is NOT changed, so borders,
   SVG and shadows drawn in `currentColor` keep painting. Running animations
   are paused. Then one screenshot of `#skinRoot` is taken, and the style and
   animations are restored.
4. The PNG is decoded by the browser (data URL → `<img>` → canvas
   `getImageData`), so no dependency is needed. For each element, up to 60
   points are sampled on a grid across its line boxes. The text colour is
   alpha-composited over each sampled pixel, and the WCAG ratio is computed
   per pixel.
5. The element's contrast is the **10th percentile** of those ratios, which
   tolerates a few stray pixels (a tick or a bevel edge). The threshold is
   4.5:1, or 3:1 for large text (≥ 24 px, or ≥ 18.66 px at weight ≥ 700).
6. The boxes are measured again after the screenshot. If any moved (a list
   still re-rendering, a late font), the whole audit is retried, up to 6
   times. If they never settle, it reports "layout kept moving".

A finding reads `low contrast 3.20:1 < 4.5 "<text>" [data-rr=…] tag.class (#fg on #bg)`.
`#bg` is the pixel at the 10th percentile, and `@a` follows `#fg` when the
text is translucent.

Limits:

- Gradients, textures and images behind the text are sampled, not averaged
  away. Glows and `text-shadow` are ignored: text whose contrast relies on a
  halo fails.
- Text covered by another element is measured against that element.
- Not measured: `::before`/`::after` content, `<select>`/`<option>` text,
  and input values and placeholders (they are hidden for the screenshot, but
  their colour is not checked).
- Only the rest state is measured: the pointer is moved to (0, 0), and
  hover, focus and pressed states are not checked.
- `frame()`-driven motion: `contrast.spec.mjs` replaces `frame()` with a
  no-op before mounting (like the baselines), so labels on reels and records
  stay where they were measured.
- WCAG exemptions (a logotype, pure decoration) go in the skin's
  `contrastAllow` (selectors) in `skins.mjs`, each with its CONCEPTS
  reference. It is not for silencing real text.
- Scale 1 only, since contrast does not depend on scale. Screenshots use
  `scale: 'css'`, so pixels map 1:1 to CSS px.

## Contract gaps found while building the kit

- `ctx` has no accessor for browse results. Skins (and the fixture) read
  `search.stations` from `state.js`.
