// Local stream proxy: relays radio streams byte-for-byte while reading
// ICEcast/ICY metadata (which the webview's <audio> can never see) and
// adding permissive CORS so WebAudio may analyse the stream (visualizer).
//
// The webview plays http://127.0.0.1:<port>/stream?url=<encoded upstream>.
// Only loopback-bound, ephemeral-port, http/https upstreams — see the
// guard in `stream_handler`.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{header, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use bytes::Bytes;
use futures_util::StreamExt;
use tauri::{AppHandle, Emitter};

struct ProxyState {
    app: AppHandle,
    http: reqwest::Client,
    last_title: Arc<Mutex<Option<String>>>,
}

/// What start_proxy hands back to the app state: the bound port and a handle
/// onto the last parsed ICY title (polled by the frontend — Tauri event
/// delivery proved unreliable, see AGENTS.md invariant #12).
pub struct ProxyHandle {
    pub port: u16,
    pub last_title: Arc<Mutex<Option<String>>>,
}

pub fn start_proxy(app: AppHandle) -> ProxyHandle {
    let last_title = Arc::new(Mutex::new(None));
    let state = Arc::new(ProxyState {
        app,
        http: reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(10))
            .user_agent("RADIO-TRON 3000/1.4")
            .build()
            .expect("reqwest client"),
        last_title: Arc::clone(&last_title),
    });

    let (port_tx, port_rx) = std::sync::mpsc::channel();
    tauri::async_runtime::spawn(async move {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("proxy bind");
        let port = listener.local_addr().expect("proxy addr").port();
        let _ = port_tx.send(port);
        let router = Router::new()
            .route("/stream", get(stream_handler))
            .with_state(state);
        if let Err(e) = axum::serve(listener, router).await {
            eprintln!("proxy server ended: {e}");
        }
    });
    let port = port_rx.recv().expect("proxy port");
    ProxyHandle { port, last_title }
}

async fn stream_handler(
    State(st): State<Arc<ProxyState>>,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let bad = |msg: &'static str| {
        Response::builder()
            .status(StatusCode::BAD_REQUEST)
            .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
            .body(Body::from(msg))
            .unwrap()
    };

    let Some(url) = q.get("url") else {
        return bad("missing url");
    };
    let Ok(parsed) = reqwest::Url::parse(url) else {
        return bad("bad url");
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return bad("scheme not allowed");
    }
    // no proxying the proxy (or anything loopback)
    if let Some(host) = parsed.host_str() {
        let h = host.to_ascii_lowercase();
        if h == "localhost" || h == "127.0.0.1" || h == "::1" || h == "[::1]" {
            return bad("loopback not allowed");
        }
    }

    let upstream = match st
        .http
        .get(parsed)
        .header("Icy-MetaData", "1")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => {
            return Response::builder()
                .status(StatusCode::BAD_GATEWAY)
                .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(Body::from(format!("upstream error: {e}")))
                .unwrap()
        }
    };

    let status = upstream.status();
    // fresh connection = fresh expectations: a station without metadata must
    // not keep showing the previous station's song (polled by the frontend)
    *st.last_title.lock().unwrap() = None;
    let ctype = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("audio/mpeg")
        .to_string();
    let metaint: Option<usize> = upstream
        .headers()
        .get("icy-metaint")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok());

    let mut builder = Response::builder()
        .status(status.as_u16())
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CONTENT_TYPE, ctype);
    if let Some(ct) = upstream.headers().get(header::CACHE_CONTROL) {
        builder = builder.header(header::CACHE_CONTROL, ct.as_bytes());
    }

    // Relay task: audio bytes flow through as-is; every `metaint` audio bytes
    // an ICY block follows (1 size byte, then size*16 metadata bytes).
    let (tx, rx) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(16);
    let app = st.app.clone();
    let last_title = st.last_title.clone();
    tauri::async_runtime::spawn(async move {
        let mut stream = upstream.bytes_stream();
        let mut phase_audio = true; // false while consuming size/meta bytes
        let mut count = 0usize; // audio bytes since last meta block
        let mut meta_need = 0usize;
        let mut meta_buf: Vec<u8> = Vec::new();
        let mut pending: Option<Bytes> = None;

        loop {
            let mut data = match pending.take() {
                Some(d) => d,
                None => match stream.next().await {
                    Some(Ok(d)) if d.is_empty() => continue,
                    Some(Ok(d)) => d,
                    Some(Err(e)) => {
                        let _ = tx
                            .send(Err(std::io::Error::other(e.to_string())))
                            .await;
                        break;
                    }
                    None => break,
                },
            };

            while !data.is_empty() {
                if phase_audio {
                    let take = (metaint.unwrap_or(usize::MAX) - count).min(data.len());
                    let chunk = data.split_to(take);
                    count += take;
                    if tx.send(Ok(chunk)).await.is_err() {
                        return; // webview hung up
                    }
                    if metaint.is_some() && count == metaint.unwrap() {
                        count = 0;
                        phase_audio = false;
                    }
                } else if meta_need == 0 {
                    // next byte is the size byte
                    let sb = data.split_to(1);
                    meta_need = sb[0] as usize * 16;
                    meta_buf.clear();
                    if meta_need == 0 {
                        phase_audio = true;
                    }
                } else {
                    let take = meta_need.min(data.len());
                    meta_buf.extend_from_slice(&data.split_to(take));
                    meta_need -= take;
                    if meta_need == 0 {
                        phase_audio = true;
                        if let Some(title) = extract_title(&meta_buf) {
                            let mut last = last_title.lock().unwrap();
                            if last.as_deref() != Some(title.as_str()) {
                                *last = Some(title.clone());
                                let _ = app.emit_to("main", "stream-meta", title);
                            }
                        }
                    }
                }
            }
        }
    });

    builder
        .body(Body::from_stream(rx_stream(rx)))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

// adapter: axum needs Stream<Item = Result<impl Into<Bytes>, impl Into<BoxError>>>;
// the mpsc receiver's poll_recv matches futures' poll_fn exactly
fn rx_stream(
    mut rx: tokio::sync::mpsc::Receiver<Result<Bytes, std::io::Error>>,
) -> impl futures_util::Stream<Item = Result<Bytes, std::io::Error>> {
    futures_util::stream::poll_fn(move |cx| rx.poll_recv(cx))
}

fn extract_title(buf: &[u8]) -> Option<String> {
    let s = String::from_utf8_lossy(buf);
    let start = s.find("StreamTitle='")? + "StreamTitle='".len();
    let rest = &s[start..];
    let end = rest.find("';").or_else(|| rest.find(';'))?; // some stations omit the closing quote
    let title = rest[..end].trim().trim_end_matches('\'').trim();
    if title.is_empty() {
        None
    } else {
        Some(title.to_string())
    }
}

// ---------------------------------------------------------------------------
// T0.5 "proxy validation V1" — READ-AND-TEST ONLY. Nothing above this line was
// changed. These tests document CURRENT behaviour (including behaviour that is
// arguably a weakness); they are not a spec. Findings: .checkpoints/T0.5/.
//
// `stream_handler` cannot be called from a test (ProxyState needs a real
// tauri::AppHandle and the `tauri/test` feature is not enabled), so:
//   * `guard()` below is a VERBATIM replica of stream_handler lines 81-93;
//   * `client()` is a verbatim replica of the builder at lines 40-44;
//   * `stub_router()` replicates the router shape of lines 55-57 (one route,
//     GET /stream) with a stand-in handler that answers like `bad` (70-76).
// If any of those source lines change, these replicas must be re-synced.
// ---------------------------------------------------------------------------
#[cfg(test)]
mod validation_tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use axum::body::Body;
    use axum::http::{header, StatusCode};
    use axum::response::Response;
    use axum::routing::get;
    use axum::Router;

    /// Replica of proxy.rs:81-93. Ok(parsed) = the proxy would go on to fetch it.
    fn guard(url: &str) -> Result<reqwest::Url, &'static str> {
        let Ok(parsed) = reqwest::Url::parse(url) else {
            return Err("bad url");
        };
        if !matches!(parsed.scheme(), "http" | "https") {
            return Err("scheme not allowed");
        }
        if let Some(host) = parsed.host_str() {
            let h = host.to_ascii_lowercase();
            if h == "localhost" || h == "127.0.0.1" || h == "::1" || h == "[::1]" {
                return Err("loopback not allowed");
            }
        }
        Ok(parsed)
    }

    /// Replica of proxy.rs:40-44 (no redirect policy set => library default).
    fn client() -> reqwest::Client {
        reqwest::Client::builder()
            .connect_timeout(std::time::Duration::from_secs(10))
            .user_agent("RADIO-TRON 3000/1.4")
            .build()
            .expect("reqwest client")
    }

    /// Minimal blocking HTTP/1.1 server on its own thread. `respond` gets the
    /// request head and the 1-based hit number and returns the full response.
    fn serve(
        bind: &str,
        respond: impl Fn(&str, usize) -> String + Send + 'static,
    ) -> (u16, Arc<AtomicUsize>) {
        let listener = TcpListener::bind(bind).expect("test bind");
        let port = listener.local_addr().unwrap().port();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits2 = Arc::clone(&hits);
        std::thread::spawn(move || {
            for conn in listener.incoming() {
                let Ok(mut conn) = conn else { continue };
                let mut head = Vec::new();
                let mut buf = [0u8; 1024];
                while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                    match conn.read(&mut buf) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => head.extend_from_slice(&buf[..n]),
                    }
                }
                let n = hits2.fetch_add(1, Ordering::SeqCst) + 1;
                let resp = respond(&String::from_utf8_lossy(&head), n);
                let _ = conn.write_all(resp.as_bytes());
                let _ = conn.flush();
            }
        });
        (port, hits)
    }

    fn ok_body(body: &str) -> String {
        format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        )
    }

    fn redirect_to(loc: &str) -> String {
        format!("HTTP/1.1 302 Found\r\nLocation: {loc}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
    }

    // ---- Q1 -------------------------------------------------------------

    /// (input URL, what host_str() normalises to, does the guard reject it?)
    const SPELLINGS: &[(&str, &str, bool)] = &[
        // the four spellings the guard was written for
        ("http://localhost:9/", "localhost", true),
        ("http://127.0.0.1:9/", "127.0.0.1", true),
        ("http://[::1]:9/", "[::1]", true),
        // caught only because the WHATWG URL parser normalises them first
        ("http://LOCALHOST:9/", "localhost", true),
        ("http://127.1:9/", "127.0.0.1", true),
        ("http://2130706433:9/", "127.0.0.1", true),
        ("http://0x7f.0.0.1:9/", "127.0.0.1", true),
        ("http://0177.0.0.1:9/", "127.0.0.1", true),
        ("http://[0:0:0:0:0:0:0:1]:9/", "[::1]", true),
        // NOT caught
        ("http://127.0.0.2:9/", "127.0.0.2", false),
        ("http://127.255.255.254:9/", "127.255.255.254", false),
        ("http://0.0.0.0:9/", "0.0.0.0", false),
        ("http://0:9/", "0.0.0.0", false),
        ("http://[::ffff:127.0.0.1]:9/", "[::ffff:7f00:1]", false),
        ("http://[::]:9/", "[::]", false),
        ("http://localhost.:9/", "localhost.", false),
        ("http://foo.localhost:9/", "foo.localhost", false),
        // any public DNS name with an A record of 127.0.0.1 — the guard only
        // sees the name (no resolution happens before the check)
        ("http://localtest.me:9/", "localtest.me", false),
        ("http://127.0.0.1.nip.io:9/", "127.0.0.1.nip.io", false),
    ];

    #[test]
    fn q1_guard_spellings() {
        for (input, want_host, want_rejected) in SPELLINGS {
            let parsed = reqwest::Url::parse(input).expect("parses");
            let host = parsed.host_str().unwrap_or("<none>").to_string();
            let verdict = guard(input);
            println!(
                "Q1 {:<34} host_str={:<20} guard={}",
                input,
                host,
                match &verdict {
                    Ok(_) => "PASSES (would be fetched)".to_string(),
                    Err(m) => format!("rejected: {m}"),
                }
            );
            assert_eq!(&host, want_host, "host_str for {input}");
            assert_eq!(verdict.is_err(), *want_rejected, "guard verdict for {input}");
        }
    }

    /// Which guard-passing spellings actually REACH a listener bound to
    /// 127.0.0.1 (as the proxy itself and most local dev services are) on
    /// this machine. OS-dependent, so results are printed, not asserted.
    #[test]
    fn q1_live_reach_of_unguarded_spellings() {
        let (port, _) = serve("127.0.0.1:0", |_, _| ok_body("LOOPBACK-ONLY"));
        let http = client();
        for host in ["localhost.", "0.0.0.0", "[::ffff:127.0.0.1]", "127.0.0.2"] {
            let url = format!("http://{host}:{port}/");
            assert!(guard(&url).is_ok(), "{url} should pass the guard");
            let res = tauri::async_runtime::block_on(async {
                match http.get(&url).send().await {
                    Ok(r) => format!("REACHED status={} body={:?}", r.status(), r.text().await.ok()),
                    Err(e) => format!("not reached: {e:?}"),
                }
            });
            println!("Q1-live {url} (listener on 127.0.0.1 only) -> {res}");
        }
    }

    // ---- Q2 -------------------------------------------------------------

    /// A host that PASSES the guard (127.0.0.2) answers 302 -> http://127.0.0.1.
    /// The client, built exactly like the proxy's, follows it: the guard is
    /// never consulted for the redirect hop.
    #[test]
    fn q2_redirect_to_loopback_is_followed() {
        let (target_port, target_hits) =
            serve("127.0.0.1:0", |_, _| ok_body("LOOPBACK-SECRET"));
        let loc = format!("http://127.0.0.1:{target_port}/secret");
        assert!(guard(&loc).is_err(), "direct request to the target is rejected");
        let (redir_port, redir_hits) = serve("127.0.0.2:0", move |_, _| redirect_to(&loc));

        let start = format!("http://127.0.0.2:{redir_port}/");
        let parsed = guard(&start).expect("127.0.0.2 passes the guard");
        let (status, final_url, body) = tauri::async_runtime::block_on(async {
            // same call shape as proxy.rs:95-100
            let r = client()
                .get(parsed)
                .header("Icy-MetaData", "1")
                .send()
                .await
                .expect("request");
            (r.status(), r.url().to_string(), r.text().await.unwrap())
        });
        println!(
            "Q2 start={start} -> status={status} final_url={final_url} body={body:?} redirector_hits={} target_hits={}",
            redir_hits.load(Ordering::SeqCst),
            target_hits.load(Ordering::SeqCst)
        );
        assert_eq!(status, reqwest::StatusCode::OK);
        assert_eq!(body, "LOOPBACK-SECRET");
        assert!(final_url.starts_with("http://127.0.0.1:"));
        assert_eq!(target_hits.load(Ordering::SeqCst), 1);
    }

    /// Endless 302 loop: how many hops does the default policy follow?
    #[test]
    fn q2_default_redirect_limit() {
        let (port, hits) = serve("127.0.0.2:0", |head, n| {
            let host = head
                .lines()
                .find_map(|l| l.strip_prefix("host: ").or_else(|| l.strip_prefix("Host: ")))
                .unwrap_or("127.0.0.2")
                .trim()
                .to_string();
            redirect_to(&format!("http://{host}/hop{n}"))
        });
        let err = tauri::async_runtime::block_on(async {
            client()
                .get(format!("http://127.0.0.2:{port}/hop0"))
                .send()
                .await
                .expect_err("endless redirects must error")
        });
        let requests = hits.load(Ordering::SeqCst);
        println!(
            "Q2-limit requests_sent={requests} redirects_followed={} is_redirect={} err={err:?}",
            requests - 1,
            err.is_redirect()
        );
        assert!(err.is_redirect());
        assert_eq!(requests, 11, "1 original + 10 followed redirects");
    }

    // ---- Q3 -------------------------------------------------------------

    #[test]
    fn q3_private_and_link_local_pass_guard() {
        for url in [
            "http://10.0.0.1/",
            "http://172.16.0.1/",
            "http://172.31.255.254/",
            "http://192.168.1.1/",
            "http://169.254.169.254/latest/meta-data/",
            "http://100.64.0.1/",
            "http://[fe80::1]/",
            "http://[fd00::1]/",
            "http://router.local/",
        ] {
            let v = guard(url);
            println!("Q3 {url:<45} guard={}", if v.is_ok() { "PASSES" } else { "rejected" });
            assert!(v.is_ok(), "{url}");
        }
    }

    // ---- Q4 -------------------------------------------------------------

    /// Same shape as proxy.rs:55-57; the handler stands in for stream_handler
    /// and answers like its `bad` closure (400 + ACAO *).
    fn stub_router() -> Router {
        Router::new().route(
            "/stream",
            get(|| async {
                Response::builder()
                    .status(StatusCode::BAD_REQUEST)
                    .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                    .body(Body::from("missing url"))
                    .unwrap()
            }),
        )
    }

    #[test]
    fn q4_router_methods_and_preflight() {
        let rows = tauri::async_runtime::block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = listener.local_addr().unwrap().port();
            tauri::async_runtime::spawn(async move {
                let _ = axum::serve(listener, stub_router()).await;
            });
            let http = client();
            let base = format!("http://127.0.0.1:{port}");
            let mut rows = Vec::new();
            for (label, method, path, preflight) in [
                ("GET /stream", reqwest::Method::GET, "/stream", false),
                ("HEAD /stream", reqwest::Method::HEAD, "/stream", false),
                ("OPTIONS /stream (plain)", reqwest::Method::OPTIONS, "/stream", false),
                ("OPTIONS /stream (CORS+PNA preflight)", reqwest::Method::OPTIONS, "/stream", true),
                ("POST /stream", reqwest::Method::POST, "/stream", false),
                ("GET /other", reqwest::Method::GET, "/other", false),
                ("GET /", reqwest::Method::GET, "/", false),
            ] {
                let mut req = http.request(method, format!("{base}{path}"));
                if preflight {
                    req = req
                        .header("Origin", "https://evil.example")
                        .header("Access-Control-Request-Method", "GET")
                        .header("Access-Control-Request-Private-Network", "true");
                }
                let r = req.send().await.unwrap();
                let h = |name: &str| {
                    r.headers()
                        .get(name)
                        .map(|v| v.to_str().unwrap_or("?").to_string())
                };
                rows.push((
                    label,
                    r.status().as_u16(),
                    h("access-control-allow-origin"),
                    h("allow"),
                    h("access-control-allow-private-network"),
                    h("access-control-allow-methods"),
                ));
            }
            rows
        });
        for (label, status, acao, allow, acapn, acam) in &rows {
            println!("Q4 {label:<38} status={status} ACAO={acao:?} Allow={allow:?} ACA-Private-Network={acapn:?} ACA-Methods={acam:?}");
        }
        let status_of = |l: &str| rows.iter().find(|r| r.0 == l).unwrap().1;
        let acao_of = |l: &str| rows.iter().find(|r| r.0 == l).unwrap().2.clone();
        assert_eq!(status_of("GET /stream"), 400); // the stub handler ran
        assert_eq!(acao_of("GET /stream").as_deref(), Some("*"));
        assert_eq!(status_of("HEAD /stream"), 400); // axum: get() also serves HEAD
        assert_eq!(status_of("OPTIONS /stream (plain)"), 405);
        assert_eq!(status_of("OPTIONS /stream (CORS+PNA preflight)"), 405);
        assert_eq!(acao_of("OPTIONS /stream (CORS+PNA preflight)"), None);
        assert_eq!(status_of("POST /stream"), 405);
        assert_eq!(status_of("GET /other"), 404);
        assert_eq!(acao_of("GET /other"), None);
    }

    // ---- port -----------------------------------------------------------

    /// Same bind call as proxy.rs:50 — prints what the OS hands out.
    #[test]
    fn port_is_os_ephemeral() {
        let ports: Vec<u16> = (0..6)
            .map(|_| TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port())
            .collect();
        println!("PORT six successive 127.0.0.1:0 binds -> {ports:?}");
        assert!(ports.iter().all(|p| *p >= 1024));
    }
}
