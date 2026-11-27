# Other improvements worth making

Found while reading the source at `38c5510`. Independent of skins unless
noted. Revision 2: the proxy section now separates what the code shows from what
still needs a test, and prescribes no fix yet.

**Evidence levels:** *Read* = follows directly from the code cited,
not reproduced by running the app. *Concern* = plausible from the code,
needs a test to confirm. *Idea* = a new capability.

Priority: **P1** do early (cheap, or protects daily use), **P2** worth
doing, **P3** optional.

## Reliability

| # | Finding | Evidence | Pri |
|---|---|---|---|
| R1 | **The 49th favourite is silently lost.** `toggleFavorite` appends, then truncates the array to 48 — which removes the station just added — and still returns "added". | *Read* `state.js:104-107` | P1 |
| R2 | **A mid-stream stall can sit on "TUNING..." forever.** The 15 s watchdog is armed only in `tune()`. `waiting` / `stalled` events later just change the status text; nothing escalates to the retry path unless the element fires `error`. | *Concern* `audio.js:133-136, 258-259` | P1 |
| R3 | **Three retries (7 s total), then it gives up.** For an all-day listener a 30-second network blip ends the session unless the `online` event fires. Add a slow second stage (e.g. every 30 s for 10 min) while the user's intent is still "play". | *Read* `audio.js:21, 161-182, 360` | P1 |
| R4 | **All data lives only in WebView2 localStorage.** Backup is a manual clipboard export; the song log is not in it. A daily auto-snapshot to the app data folder is a few lines of Rust (`std::fs`, no new crate). | *Read* `state.js`, CURRENT-STATE "Known deferred" | P2 |
| R5 | Window size/position are not remembered across restarts (only across a mini toggle, in memory). Needed anyway for per-skin geometry. | *Read* `main.rs:47-93` | P2 |
| R6 | No "this station is dead, try a similar one" path: after NO SIGNAL the user must go and browse. Offer the next station with the same tag/country. | *Idea* (HANDOFF backlog item 3) | P2 |

## Security — stream proxy (validated by reading only; no fix prescribed yet)

**What the code establishes** (`src-tauri/src/proxy.rs`, read in full):

- Listens on `127.0.0.1` on an ephemeral port; one route, `GET /stream`.
- Accepts any `http`/`https` URL. The only destination guard is a string
  match on four host names (`localhost`, `127.0.0.1`, `::1`, `[::1]`).
- Relays the upstream status, content type and body, and adds
  `Access-Control-Allow-Origin: *` to every response, including errors.
- No caller authentication. No `OPTIONS` handler.
- The `reqwest` client is built without a redirect policy, so the library
  default applies and redirect targets are not re-checked by the guard.

**What is not established** — each needs a test before anything is changed:

| Question | Why it matters | How to validate (Phase 0, task V1) |
|---|---|---|
| Can a web page in the user's ordinary browser reach the proxy at all? | It is the only realistic attacker; local programs can make their own requests anyway | From a page on another origin, `fetch` the proxy port in current Chrome/Edge/Firefox. Browsers' local-network protections may block or prompt, and the proxy answers no preflight. |
| Does the guard stop every loopback spelling? | `127.0.0.2`, IPv4-mapped IPv6, or a DNS name that resolves to loopback are not in the list | Rust unit tests against the guard |
| Are redirects to loopback followed? | Would bypass the guard | Rust test with a local redirecting server |
| How discoverable is the port? | Ephemeral range, changes per launch | Estimate only; not decisive |

**Legitimate use that any fix must keep working:**

- Custom stations by URL (ADD STATION, D9) on a **home network** — an
  Icecast server, NAS or another PC at a private address. Blocking private
  ranges would break these.
- Stations that **redirect** to a CDN or playlist host — very common.
- Streams with unusual or missing content types.
- *(Found while checking, Read:)* a stream served **from the same PC**
  cannot play today — `audio.js` always uses the proxied URL under Tauri and
  the proxy refuses loopback, so it ends in NO SIGNAL. Whether to allow it is
  a product decision, not a bug fix.

**Candidate remedies, least harmful first — to be chosen after V1:**

| Remedy | Effect on legitimate streams | Notes |
|---|---|---|
| (a) Authenticate the caller: a per-launch random token in the proxy URL, issued over IPC | None | Restricts *who* may use the proxy, not *where* it may go. Would also make it safe to allow same-PC streams. |
| (b) Accept only requests carrying the app's own `Origin` | None expected — verify what WebView2 sends for `<audio crossorigin>` | Weaker than (a); headers can be absent |
| (c) Re-check each redirect hop against the guard | None for public stations | Only meaningful if the guard itself is kept |
| (d) Block private / link-local destinations | **Breaks home-network custom stations** | Not recommended; at most an opt-in setting |
| (e) Content-type allow-list | May break odd stations | Log-only first, decide from data |

**Proposed default (conditional):** if V1 shows a browser page can reach the
proxy, apply (a); otherwise record the result and change nothing. (d) and
(e) are never applied without the user's decision (X13).

| # | Other | Evidence | Pri |
|---|---|---|---|
| S2 | CSP is `null` in `tauri.conf.json`; only the `<meta>` tag in `index.html` applies. A skin loader must keep everything same-origin and the meta CSP intact. | *Read* `tauri.conf.json`, `index.html:6` | P3 |

## Usability

| # | Finding | Evidence | Pri |
|---|---|---|---|
| U1 | **History holds 12 stations.** For daily use that is one evening. Raise to 50 and show "last heard" time. | *Read* `state.js:97` | P2 |
| U2 | LOG has no clear button and no "search this song" action; rows only copy. Add: open a web search for the title (existing opener), clear, include in backup. | *Read* `render.js:352-384`, known deferred | P2 |
| U3 | Skin switching is F2 cycling through up to six. With device skins this needs a picker with thumbnails (ARCHITECTURE §4). | *Read* `themes.js:218` | with skins |
| U4 | Presets can be stored but not reordered or swapped by drag. | *Read* `render.js:211-296` | P3 |
| U5 | The song line is blank until a title arrives, with no indication that the radio is working. Show the neutral text **"No song title received"** while on air with no title. It must not say the station never sends titles — a title can arrive late, and without the proxy none arrive at all. | *Read* `audio.js:35-37` | P2 |
| U7 | A stream on the same PC cannot be played (the proxy refuses loopback). See Security. | *Read* `proxy.rs:86-92`, `audio.js:124-127` | decision |
| U6 | First-run: an empty preset strip and a list. A one-time "starter set" (the user's country + three well-known genres) would make the first minute better. | *Idea* | P3 |

## Discovery

| # | Finding | Evidence | Pri |
|---|---|---|---|
| D1 | **"More like this"**: from the current station, list others sharing its top tag and/or country. One API call with fields the app already has. | *Idea* | P2 |
| D2 | **Trending / recently played by others**: radio-browser offers top-click and last-click orderings; today's sorts are popular, votes and name. | *Idea* — verify endpoint names | P2 |
| D3 | **"Morning somewhere"**: `tz.js` already knows each station's local time. A filter for "stations where it is 06:00–10:00" is a distinctive discovery mode that fits a world radio. | *Idea* | P3 |
| D4 | **Song-first discovery**: the LOG knows what you liked hearing; let a LOG row jump to the station that played it and ♥ the song (a starred subset that is never trimmed at 50). | *Idea* | P3 |
| D5 | The app never tells radio-browser that a station was played. The service counts clicks to rank stations and asks clients to report them. Worth doing as a good citizen — confirm the endpoint and etiquette in the API docs first. | *Read* (no such call in `api.js`/`audio.js`); API detail from memory | P2 |

## Audio

| # | Finding | Evidence | Pri |
|---|---|---|---|
| A1 | **Loudness jumps between stations.** A gentle limiter/normaliser (`DynamicsCompressorNode`, or a slow auto-gain from the analyser) in the existing WebAudio chain would even them out. Works only under the proxy, like the visualiser; must fail safe (invariant 11). | *Idea* | P2 |
| A2 | **Hard cut on station change.** The sleep fade already proves a volume envelope works (`setVolumeFade`); a 150 ms fade-out / fade-in plus the existing static SFX would make tuning feel physical — and is what TIMBER's dial needs. | *Read* `audio.js:272-277` | P2 (P1 with TIMBER) |
| A3 | True L/R levels for DECK's VU meters: a `ChannelSplitterNode` and two analysers. | *Idea* | with DECK |
| A4 | Bass/treble tone control (two `BiquadFilterNode`s). Direction A listed "EQ" as rejected; a two-knob tone control is much smaller and suits TIMBER/DECK. Needs that decision reversed. | *Idea* | P3 |
| A5 | HLS-only stations (`.m3u8`) cannot play in WebView2's `<audio>` without a library. Either filter them from results or mark them, instead of letting them fail into NO SIGNAL. Check how many results are affected before deciding. | *Concern* — unmeasured | P3 |

## Performance

| # | Finding | Evidence | Pri |
|---|---|---|---|
| P1 | **Three IPC polls never rest**: play/pause count + mini state every 500 ms, song title every 3 s — also when the window is hidden in the tray. Slow them (e.g. 2 s / 10 s) while `document.hidden` and not on air; nothing in JS checks visibility today. | *Read* `bridge.js:68-69`, `audio.js:342`; no `visibilitychange` anywhere | P2 |
| P2 | Several independent timers (clock 1 s, meta 30 s, data estimate 5 s, mini alternation 8 s, sleep, polls). The engine split is the moment to run them from one scheduler. | *Read* `audio.js:342-358`, `dom.js:62` | with engine split |
| P3 | `style.css` is 1,233 lines and carries every material for every skin. Per-skin CSS loaded on demand keeps the first paint small as skins multiply. | *Read* | with skins |
| P4 | Device skins add continuous animation (platter, reels). Budget: transforms and opacity only, one rAF owned by the engine, paused when hidden or reduced-motion. Measure hidden-window CPU again (the N3 check) per skin. | *Idea* | with skins |

## Not proposed

Recording, alarms, accounts/sync, podcasts — still out of scope per
Direction A and ROADMAP §9. STOP keeps its current meaning (clears the
station and forgets resume), as the user asked.
