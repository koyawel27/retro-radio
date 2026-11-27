# Intentional CLASSIC change — SERVICE panel DEVICE row (T2.3, PLAN §4.4)

The ONE intentional change to CLASSIC in the skin-evolution work. Nothing
else in CLASSIC may differ from the `38c5510` baselines.

## What was added, and where

- `app/js/skins/classic/service.js` appends one row to `#servicePanel`:
  `<div class="svc-row svc-device" role="group" aria-label="DEVICE">` with a
  `DEVICE` label and one `btn btn-tiny svc-device-btn` per skin from
  `skinhost.listSkins()` (the active one `.pressed` / `aria-pressed="true"`).
  A click closes the panel and calls `request(id)` (not for the active skin).
- Position: the **last control row**, directly after the COPY M3U / COPY
  BACKUP / IMPORT / ADD STATION row and before the separated shortcut-keys
  / about / version footer (`.svc-keys` has the border-top separator).
- Styling: only the existing `svc-row` and `btn btn-tiny` rules; no CSS
  added or changed in `style.css`.

## Measured geometry (430×660, every theme identical)

| Item | Value |
|---|---|
| DEVICE row height | **25 px** (one line of `btn-tiny` buttons) |
| Panel growth | **33 px** = 25 px row + 8 px flex gap |
| Panel (before) | x 10, y 340.8125, 410 × 287.1875 |
| Panel (after) | x 10, y 307.8125, 410 × 320.1875 — grows upward, it is anchored `bottom: 32px` |
| DEVICE row box (after) | x 22, y 460.75, 386 × 25 |
| Panel width | unchanged, 410 px (already at `max-width`) |

Because the panel is bottom-anchored, everything above the row moves up by
exactly 33 px (an integer, so the sub-pixel phase — and every pixel — is the
same); the row itself and the footer below it are new.

## How it is checked (`classic.spec.mjs`, the SERVICE-panel step only)

1. `<theme>-service-430x660-above-device-row` — `toHaveScreenshot` with
   `clip` = the panel from its rounded top edge down to 3 px above the DEVICE
   row (the `.btn` 3 px black ring sits outside the row box):
   live clip **x 10, y 308, 410 × 149**. The expected image is a crop of the
   ORIGINAL image at the same panel area, **x 10, y 341, 410 × 149**, with the
   same zero-pixel tolerance as every baseline (`SHOT`).
2. `service-panel-device-row-<theme>` — the full new 430×660 screenshot.

No other assertion, image, threshold or mask was changed.

## How the expected crops were made (and verified)

With the new code, a temporary measuring spec opened the SERVICE panel after
the same steps as the compact test, then hid the DEVICE row
(`display: none`) and compared a full screenshot against the original image:
**0 differing bytes in all 6 themes** — i.e. the new code minus the row
renders the original panel exactly. It then cropped the original image at
the rectangle above and wrote the expected PNGs; the spec was deleted.

## Files

| Before (original, kept here) | After (in `classic.spec.mjs-snapshots/`) |
|---|---|
| `before/<theme>-service-430x660-win32.png` (moved out of the snapshot folder) | `<theme>-service-430x660-above-device-row-win32.png` (crop of the before image) |
| | `service-panel-device-row-<theme>-win32.png` (full new panel) |

`<theme>` ∈ crt, walnut, field, sunset, boombox, gg — 6 before images,
12 new expected images; the other 78 baseline images are untouched.

## When it must be regenerated

`service-panel-device-row-<theme>` shows the DEVICE buttons, i.e. the skin
registry. Registering a skin (e.g. DECK) adds a button and changes that image
— regenerate ONLY those 6 images then (the clipped "above" images stay valid
as long as the row is still the last control row and one line high).
