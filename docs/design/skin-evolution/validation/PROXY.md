# Proxy validation V1 (task T0.5)

2026-11-17. **Validation only — the proxy's behaviour was not changed and no
remedy is applied.** Any change needs the user's decision X13.

Evidence: a `#[cfg(test)] mod validation_tests` appended to
`src-tauri/src/proxy.rs` (diff: one hunk, additions only, 0 removed lines).
`stream_handler` needs a real Tauri `AppHandle`, so the tests use verbatim
copies of the guard (`proxy.rs:81-93`), the client builder (`proxy.rs:40-44`)
and the route shape (`proxy.rs:55-57`). Orchestrator re-run:
`cargo test --offline` → 7 passed; `cargo clippy --offline --tests` → clean.

Versions (Cargo.lock): reqwest 0.12.28, axum 0.8.9, url 2.5.8.

## Answers

| Q | Finding | Confidence |
|---|---|---|
| Q1 Loopback spellings | `Url::parse` normalises `LOCALHOST`, `127.1`, `2130706433`, `0x7f.0.0.1`, `0177.0.0.1`, `[0:…:1]` to forms the guard rejects. **Not rejected:** the rest of 127/8 (e.g. `127.0.0.2`), `0.0.0.0`, `[::ffff:127.0.0.1]`, `[::]`, **`localhost.`** (trailing dot), `foo.localhost`, any DNS name resolving to loopback. Live on Windows, `localhost.` **reached** a listener bound to 127.0.0.1 (200, body returned); `0.0.0.0` and `::ffff:127.0.0.1` failed with WSAEADDRNOTAVAIL. | tested (Windows); DNS not resolved live |
| Q2 Redirects | Followed by default, up to 10 (`Policy::default()` = `limited(10)`). A 302 from a guard-passing host to `http://127.0.0.1:<p>/secret` was followed and its body returned. Redirect hops never pass the guard. | tested at client level |
| Q3 Private ranges | Nothing rejects 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, fe80::/10, fd00::/8 or `.local` names. | read + tested |
| Q4 Browser surface | One route `GET /stream` (HEAD also served). OPTIONS → 405, no CORS headers, no Private-Network-Access reply. Every `/stream` reply, including 400 and 502, carries `Access-Control-Allow-Origin: *`; a simple cross-origin GET needs no preflight. **Whether current Chrome/Edge/Firefox let a public page send that request to 127.0.0.1 was not tested.** | router tested; browser **not tested** |
| Q5 Remedy impact | (a) per-launch token — breaks nothing (`proxiedUrl()` is the only URL producer); (b) Origin check — likely fine, WebView2's Origin for `<audio crossorigin>` unverified; (c) re-check redirects with the same guard — breaks nothing; (d) block private ranges — **breaks home-network custom stations**; (e) content-type allow-list — risks odd stations. | read |
| Port | OS-assigned per launch from 49152–65535; assigned **sequentially**, not randomly (six binds: 52932…52937). `/stream` answers with a recognisable `400 missing url`; the 502 body echoes the upstream error text (connect-refused vs timeout). | tested here |

## Conclusion

The code-level concerns are confirmed: the loopback guard is bypassable
(`localhost.`, 127/8, redirects), private destinations are open by design,
and all responses are CORS-readable. **Whether any of this is reachable from
an ordinary web page is still unknown** — that is the decisive question for
the proposed default (apply remedy (a) only if it is reachable).

## Manual browser test (for the user, optional)

1. Start the app normally; find the proxy port with `netstat -ano | findstr <pid>`.
2. In Chrome, Edge and Firefox, open any HTTPS site, open devtools, run:
   `fetch('http://127.0.0.1:<port>/stream?url='+encodeURIComponent('https://example.com/')).then(r=>r.text()).then(console.log, console.error)`
3. Note whether the request is blocked, prompts for local-network access, or
   prints the example.com page.

## Still unvalidated

1. Browser reachability (above).
2. The real `stream_handler` end to end (tests use verbatim copies).
3. DNS names resolving to loopback, live.
4. Behaviour on Linux/macOS.
5. WebView2's `Origin` header for audio requests.
6. What reachable loopback/LAN services would actually expose.

No proxy change is in scope. Decision **X13** stays open.
