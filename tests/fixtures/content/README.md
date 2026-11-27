# Content fixtures (T0.2)

Data for the PLAN.md §5 content checks (`docs/design/skin-evolution/PLAN.md`).
Nothing here changes the app. All hosts are `*.example`. Self-check (plain
node, no browser, never picked up by `npm run test`):

```bash
node tests/fixtures/content/selfcheck.mjs
```

## Usage

```js
import { SETS, STATIONS, SONGS, seedStorage, mockApi } from '../fixtures/content/index.mjs';

await mockApi(page, SETS.unicode);                     // before goto
await seedStorage(page, { ...SETS.unicode.storage, 'rr.theme': 'crt' });
await page.goto(PAGE);
// song title: page.evaluate(t => document.dispatchEvent(new CustomEvent('rr:meta', { detail: t })), SONGS.rtl)
```

- `mockApi(page, set)`: RegExp route on `api.radio-browser.info/json/` (a glob
  cannot match the `de1.` mirror subdomains). Search answers honour
  `offset`/`limit`, so MORE pages through 300 rows. `set.offline` aborts
  every API request, which makes the app load its EMERGENCY list. Logos on
  `logos.example` get one fixed SVG. It returns `{ searches }`, the list of
  search URLs it received.
- `seedStorage(page, storage)`: `addInitScript` that writes
  `JSON.stringify(v)` per key, the same as `state.js save()`.
- Stored records use the app's `mini()` shape (`uuid`, not `stationuuid`).
  `rr.presets` always has exactly 8 entries (a record or `null`). `rr.songs`
  entries are `{t, s, at}` with fixed `at` values relative to
  `FIXED_NOW` (2026-03-14T09:26:53Z, the same clock as tests/baseline).

## Exports

`STATIONS`, `SONGS`, `SETS`, `PLAIN` (11 ordinary stations), `browseRows(n)`,
`ALL_API_STATIONS`, `mini`, `CUSTOM_MINI`, `COUNTRIES`, `TAGS`, `LOGO_SVG`,
`FIXED_NOW`, `FIXED_NOW_MS`, `seedStorage`, `mockApi`.

## Cases → PLAN §5.1 rows

| Fixture | §5.1 row |
|---|---|
| `STATIONS.long60` (60 chars, with spaces) | Long station name |
| `STATIONS.long120` (120 chars, with spaces, long tag list) | Long station name |
| `STATIONS.long60NoSpaces` (60 chars, no spaces, one long tag) | Long station name |
| `SONGS.long200` (200 chars) | Long song title |
| `SONGS.longArtistShortTitle`, `SONGS.shortArtistLongTitle` | Long song title |
| `STATIONS.noCodec` (`codec` key absent) | Missing metadata |
| `STATIONS.bitrate0` | Missing metadata |
| `STATIONS.noCountry` (`country` and `countrycode` absent) | Missing metadata |
| `STATIONS.emptyTags` (`tags: ''`) | Missing metadata |
| `STATIONS.noFavicon` (`favicon: ''`) | Missing metadata |
| `STATIONS.noHomepage` (`homepage: ''`) | Missing metadata |
| `STATIONS.noMeta` (all of the above together) | Missing metadata |
| `SONGS.none` (`null`, never received), `SONGS.empty` (`''`), `SONGS.noSeparator` | Missing metadata (no song title) |
| `STATIONS.custom` / `CUSTOM_MINI` (`custom-…` uuid, `country: 'CUSTOM'`, url_resolved + url only, the shape service.js creates) | Missing metadata (custom station) |
| `SETS.empty.storage['rr.favorites']` = `[]` | Empty collections (no favourites) |
| `SETS.empty.storage['rr.presets']` = 8 × `null` | Empty collections (all presets empty) |
| `SETS.empty.storage['rr.history']` = `[]` | Empty collections (empty history) |
| `SETS.empty.storage['rr.songs']` = `[]` | Empty collections (empty log) |
| `SETS.empty.api` = `[]` (HTTP 200 with zero rows) | Empty collections (zero search results) |
| `SETS.offline` (`offline: true`) | Empty collections (database offline → emergency list) |
| `STATIONS.accented` | Unicode (accented Latin) |
| `STATIONS.cyrillic`, `SONGS.cyrillic` | Unicode (Cyrillic) |
| `STATIONS.greek` | Unicode (Greek) |
| `STATIONS.chinese` / `japanese` / `korean`, `SONGS.cjk` | Unicode (CJK) |
| `STATIONS.arabic` / `hebrew`, `SONGS.rtl` | Unicode (Arabic and Hebrew, RTL) |
| `STATIONS.emoji` (astral, flag, ZWJ), `SONGS.emoji` | Unicode (emoji) |
| `STATIONS.combining` (decomposed and stacked marks) | Unicode (combining marks) |
| `STATIONS.html` (name holds the literal `<b>&amp;"quoted"</b>`), `SONGS.html` | Unicode (`textContent` probe) |
| `SETS.extremes.variants.volume0` / `volume100` (`rr.volume` 0 / 100) | Extremes (volume 0 and 100) |
| `SETS.extremes.storage['rr.favorites']` (48 entries, the app's cap) / `variants.favourites48` | Extremes (48 favourites) |
| `browseRows(30)` → `variants.rows30`; `browseRows(300)` → `SETS.extremes.api`, `variants.rows300` | Extremes (30 and 300 browse rows) |
| *(none)*: muted, sleep 480 min | Extremes: these are runtime states, not data. The test drives them (M key / `#btnMute`, right-click SLEEP → 480). |

## Sets

| Set | `api` (search answer) | Storage |
|---|---|---|
| `normal` | `normal` + 11 plain | 5 faves, 7 presets + 1 empty, 4 history, 5 songs, vol 62 |
| `longNames` | 3 long + 5 plain | long names in all lists, long-song log |
| `unicode` | 11 Unicode + normal | Unicode in faves, presets, history and log |
| `missingMeta` | 7 missing-field + normal | includes the custom station; one log row with `s: ''` |
| `empty` | `[]` | all empty, presets 8 × null, vol 80 |
| `offline` | aborted | same storage as `normal` |
| `extremes` | 300 rows | 48 faves, 12 history (cap), 50 songs (cap), vol 100; `variants` gives each extreme on its own |
