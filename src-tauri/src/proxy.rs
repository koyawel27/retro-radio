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
            .user_agent("RADIO-TRON 3000/1.3")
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
