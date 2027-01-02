use axum::{
    body::Body,
    extract::{Query, State},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use std::fs;

use crate::security::verify_download_within_workdir;
use crate::state::AppState;
use crate::DownloadQuery;

pub(crate) fn percent_encode_rfc5987(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.as_bytes() {
        let ch = *b;
        let is_unreserved = ch.is_ascii_alphanumeric() || matches!(ch, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            out.push(ch as char);
        } else {
            out.push_str(&format!("%{ch:02X}"));
        }
    }
    out
}

pub(crate) fn build_content_disposition(fname: &str) -> String {
    let clean: String = fname
        .chars()
        .map(|c| {
            if c.is_ascii_control() || matches!(c, '"' | '\\') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let ascii_fallback: String = clean
        .chars()
        .map(|c| {
            if c.is_ascii() && !c.is_ascii_control() {
                c
            } else {
                '_'
            }
        })
        .collect();
    let fallback = if ascii_fallback.trim_matches('_').is_empty() {
        "download.bin".to_string()
    } else {
        ascii_fallback
    };
    if clean.is_ascii() {
        format!("attachment; filename=\"{clean}\"")
    } else {
        let encoded = percent_encode_rfc5987(&clean);
        format!("attachment; filename=\"{fallback}\"; filename*=UTF-8''{encoded}")
    }
}

pub(crate) async fn download_handler(
    State(state): State<AppState>,
    Query(q): Query<DownloadQuery>,
) -> Response {
    let cfg = state.engine.get_config().await;
    let safe_path = match verify_download_within_workdir(&cfg.work_dir_root, &q.path) {
        Ok(p) => p,
        Err(StatusCode::NOT_FOUND) => {
            return (StatusCode::NOT_FOUND, "File not found").into_response();
        }
        Err(code) => {
            return (
                code,
                "Forbidden: download restricted to WaveCraft workspace_runs",
            )
                .into_response();
        }
    };

    let fname = safe_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("download.txt");
    let disposition = build_content_disposition(fname);
    let safe_path_read = safe_path.clone();
    let read_res = tokio::task::spawn_blocking(move || fs::read(&safe_path_read))
        .await
        .map_err(|e| format!("Read task error: {e}"))
        .and_then(|r| r.map_err(|e| format!("Read error: {e}")));
    match read_res {
        Ok(bytes) => {
            let mut resp = Response::new(Body::from(bytes));
            *resp.status_mut() = StatusCode::OK;
            resp.headers_mut().insert(
                header::CONTENT_TYPE,
                HeaderValue::from_static("application/octet-stream"),
            );
            if let Ok(hv) = HeaderValue::from_str(&disposition) {
                resp.headers_mut().insert(header::CONTENT_DISPOSITION, hv);
            }
            resp
        }
        Err(msg) => (StatusCode::INTERNAL_SERVER_ERROR, msg).into_response(),
    }
}
