// Local library files, served over HTTP with Range support.
//
// The offline library lives in the Tauri app's config directory. The webview
// cannot read those files the way hls.js needs: Tauri's asset protocol caps
// every range response at 1 MB, which truncates any episode fragment bigger
// than that. The sidecar has no such cap, so offline playback goes through
// this route instead.
//
// Only files inside the downloads root are served. Everything else is
// refused, so the route cannot be used to read arbitrary files from disk.

use axum::body::Body;
use axum::extract::Query;
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

/// The port the sidecar listens on. Used to build absolute segment URLs for
/// the local playlists.
static PORT: OnceLock<u16> = OnceLock::new();

pub fn set_port(port: u16) {
    let _ = PORT.set(port);
}

#[derive(Deserialize)]
pub struct Q {
    pub path: Option<String>,
}

/// The downloads root, handed over by the Tauri app when it starts the sidecar.
fn downloads_root() -> Option<PathBuf> {
    let raw = std::env::var("RIFTWATCH_DOWNLOADS_DIR").ok()?;
    if raw.trim().is_empty() {
        return None;
    }
    PathBuf::from(raw).canonicalize().ok()
}

/// Resolve a requested path and make sure it stays inside the downloads root.
fn resolve(path: &str) -> Option<PathBuf> {
    let root = downloads_root()?;
    let candidate = PathBuf::from(path).canonicalize().ok()?;
    if !candidate.starts_with(&root) {
        return None;
    }
    Some(candidate)
}

fn is_playlist(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("m3u8"))
        .unwrap_or(false)
}

fn mime_for(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .as_deref()
    {
        Some("m3u8") => "application/vnd.apple.mpegurl",
        Some("ts") => "video/mp2t",
        Some("mp4") | Some("m4v") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mkv") => "video/x-matroska",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("png") => "image/png",
        Some("webp") => "image/webp",
        Some("vtt") => "text/vtt",
        Some("srt") => "application/x-subrip",
        _ => "application/octet-stream",
    }
}

/// `bytes=0-1023` -> (0, 1023). `bytes=-500` -> the last 500 bytes.
fn parse_range(value: &str, len: u64) -> Option<(u64, u64)> {
    let spec = value.trim().strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start, end) = first.split_once('-')?;
    if start.trim().is_empty() {
        let suffix: u64 = end.trim().parse().ok()?;
        if suffix == 0 || len == 0 {
            return None;
        }
        return Some((len.saturating_sub(suffix), len - 1));
    }
    let start: u64 = start.trim().parse().ok()?;
    if len == 0 || start >= len {
        return None;
    }
    let end = if end.trim().is_empty() {
        len - 1
    } else {
        end.trim().parse::<u64>().ok()?.min(len - 1)
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

/// The URL a playlist uses to point at one of its files.
fn file_url(path: &Path) -> String {
    let encoded = percent_encoding::utf8_percent_encode(
        &path.to_string_lossy(),
        percent_encoding::NON_ALPHANUMERIC,
    )
    .to_string();
    match PORT.get() {
        Some(port) => format!("http://127.0.0.1:{port}/api/library/file?path={encoded}"),
        None => format!("?path={encoded}"),
    }
}

/// Resolve one playlist entry against the folder the playlist lives in.
fn resolve_segment(dir: &Path, reference: &str) -> Option<PathBuf> {
    if reference.contains("://") {
        return None;
    }
    let root = downloads_root()?;
    let target = dir.join(reference).canonicalize().ok()?;
    if !target.starts_with(&root) {
        return None;
    }
    Some(target)
}

/// Serve a playlist with every file reference rewritten to this route, so the
/// player keeps asking the sidecar for the bytes.
async fn serve_playlist(path: &Path) -> Response {
    let Ok(text) = tokio::fs::read_to_string(path).await else {
        return (StatusCode::NOT_FOUND, "not found").into_response();
    };
    let Some(dir) = path.parent() else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "no folder").into_response();
    };
    let mut out = String::with_capacity(text.len() + 64);
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            out.push_str(line);
        } else {
            match resolve_segment(dir, trimmed) {
                Some(target) => out.push_str(&file_url(&target)),
                None => out.push_str(line),
            }
        }
        out.push('\n');
    }
    let mut response = Response::new(Body::from(out));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/vnd.apple.mpegurl"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// Serve a file, honouring `Range` requests so the player can fetch exactly
/// the bytes it needs.
async fn serve_file(path: PathBuf, headers: &HeaderMap) -> Response {
    let Ok(meta) = tokio::fs::metadata(&path).await else {
        return (StatusCode::NOT_FOUND, "not found").into_response();
    };
    let len = meta.len();
    let range = headers
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| parse_range(value, len));

    let mut response = match range {
        Some((start, end)) => {
            let mut file = match tokio::fs::File::open(&path).await {
                Ok(file) => file,
                Err(_) => {
                    return (StatusCode::INTERNAL_SERVER_ERROR, "read failed").into_response()
                }
            };
            if file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
                return (StatusCode::INTERNAL_SERVER_ERROR, "seek failed").into_response();
            }
            let length = end - start + 1;
            let stream = ReaderStream::new(file.take(length));
            let mut response = Response::new(Body::from_stream(stream));
            *response.status_mut() = StatusCode::PARTIAL_CONTENT;
            if let Ok(value) = HeaderValue::from_str(&format!("bytes {start}-{end}/{len}")) {
                response.headers_mut().insert(header::CONTENT_RANGE, value);
            }
            response
                .headers_mut()
                .insert(header::CONTENT_LENGTH, HeaderValue::from(length));
            response
        }
        None => {
            let file = match tokio::fs::File::open(&path).await {
                Ok(file) => file,
                Err(_) => {
                    return (StatusCode::INTERNAL_SERVER_ERROR, "read failed").into_response()
                }
            };
            let stream = ReaderStream::new(file);
            let mut response = Response::new(Body::from_stream(stream));
            response
                .headers_mut()
                .insert(header::CONTENT_LENGTH, HeaderValue::from(len));
            response
        }
    };

    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(mime_for(&path)),
    );
    response
        .headers_mut()
        .insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    response.headers_mut().insert(
        "access-control-expose-headers",
        HeaderValue::from_static("Content-Range, Content-Length, Accept-Ranges"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

pub async fn handler(Query(q): Query<Q>, headers: HeaderMap) -> Response {
    let Some(raw) = q.path.as_deref().map(str::trim).filter(|p| !p.is_empty()) else {
        return (StatusCode::BAD_REQUEST, "path required").into_response();
    };
    let Some(path) = resolve(raw) else {
        return (StatusCode::FORBIDDEN, "forbidden").into_response();
    };
    if !path.is_file() {
        return (StatusCode::NOT_FOUND, "not found").into_response();
    }
    if is_playlist(&path) {
        return serve_playlist(&path).await;
    }
    serve_file(path, &headers).await
}

#[cfg(test)]
mod tests {
    use super::parse_range;

    #[test]
    fn reads_a_plain_range() {
        assert_eq!(parse_range("bytes=0-1023", 4096), Some((0, 1023)));
        assert_eq!(parse_range("bytes=100-", 4096), Some((100, 4095)));
        assert_eq!(parse_range("bytes=0-999999", 4096), Some((0, 4095)));
    }

    #[test]
    fn reads_a_suffix_range() {
        assert_eq!(parse_range("bytes=-500", 4096), Some((3596, 4095)));
    }

    #[test]
    fn rejects_ranges_that_do_not_fit() {
        assert_eq!(parse_range("bytes=4096-5000", 4096), None);
        assert_eq!(parse_range("bytes=200-100", 4096), None);
        assert_eq!(parse_range("items=0-10", 4096), None);
    }
}
