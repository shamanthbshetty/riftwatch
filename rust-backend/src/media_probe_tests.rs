// Tests for `media_probe.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn non_success_status_is_dead() {
    assert_eq!(classify_body(404, b"missing", false), Health::Dead);
    assert_eq!(classify_body(500, b"error", false), Health::Dead);
}

#[test]
fn successful_non_html_segment_is_alive() {
    assert_eq!(classify_body(200, b"\x00\x01segment", false), Health::Alive);
}

#[test]
fn html_block_page_is_dead() {
    assert_eq!(
        classify_body(200, b"<!DOCTYPE html><html></html>", false),
        Health::Dead
    );
    assert_eq!(
        classify_body(200, b"<html>blocked</html>", false),
        Health::Dead
    );
}

#[test]
fn cloudflare_error_marker_is_dead() {
    assert_eq!(
        classify_body(200, b"Website Access Blocked", false),
        Health::Dead
    );
    assert_eq!(classify_body(200, b"Error Code: 410", false), Health::Dead);
}

#[test]
fn mp4_requires_an_ftyp_box() {
    assert_eq!(
        classify_body(200, b"\x00\x00\x00\x18ftypisom", true),
        Health::Alive
    );
    assert_eq!(classify_body(200, b"not an mp4", true), Health::Dead);
}

#[test]
fn mp4_http_error_is_dead() {
    assert_eq!(
        classify_body(403, b"\x00\x00\x00\x18ftypisom", true),
        Health::Dead
    );
}

#[test]
fn first_line_skips_comments_and_blank_lines() {
    assert_eq!(
        first_line("#EXTM3U\n\n  segment.ts  \n").as_deref(),
        Some("segment.ts")
    );
}

#[test]
fn first_line_is_none_for_comment_only_playlist() {
    assert_eq!(first_line("#EXTM3U\n#EXT-X-VERSION:3"), None);
}

#[test]
fn missing_proxy_url_is_unknown() {
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let health = runtime.block_on(probe_proxy_url(
        &reqwest::Client::new(),
        "/api/movies/m3u8-proxy?referer=https://example.test",
    ));
    assert_eq!(health, Health::Unknown);
}

#[test]
fn embed_only_source_is_unknown() {
    let runtime = tokio::runtime::Runtime::new().unwrap();
    let health = runtime.block_on(probe_source(
        &reqwest::Client::new(),
        &serde_json::json!({"embedUrl": "https://example.test/embed"}),
    ));
    assert_eq!(health, Health::Unknown);
}
