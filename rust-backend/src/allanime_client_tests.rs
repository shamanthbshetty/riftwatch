// Tests for `allanime_client.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn host_normalization_removes_scheme_and_slash() {
    assert_eq!(
        normalize_host("https://example.test/", "default"),
        "example.test"
    );
    assert_eq!(
        normalize_host("http://example.test", "default"),
        "example.test"
    );
}

#[test]
fn host_normalization_uses_the_default_when_blank() {
    assert_eq!(normalize_host("  ", "default.test"), "default.test");
}

#[test]
fn referer_normalization_always_uses_https() {
    assert_eq!(
        format!(
            "https://{}",
            normalize_host("http://mirror.test", "mkissa.to")
        ),
        "https://mirror.test"
    );
}

#[test]
fn fallback_mirror_uses_the_backend_half() {
    assert_eq!(
        fallback_mirror_base("page.test|api.backend.test").as_deref(),
        Some("https://api.backend.test")
    );
}

#[test]
fn fallback_mirror_accepts_a_full_api_url() {
    assert_eq!(
        fallback_mirror_base("https://api.backend.test/").as_deref(),
        Some("https://api.backend.test")
    );
}

#[test]
fn fallback_mirror_keeps_an_api_prefix() {
    assert_eq!(
        fallback_mirror_base("api.backend.test").as_deref(),
        Some("https://api.backend.test")
    );
}

#[test]
fn fallback_mirror_adds_the_api_prefix() {
    assert_eq!(
        fallback_mirror_base("backend.test").as_deref(),
        Some("https://api.backend.test")
    );
}

#[test]
fn empty_fallback_mirror_is_ignored() {
    assert_eq!(fallback_mirror_base(""), None);
    assert_eq!(fallback_mirror_base("page.test|"), None);
}

#[test]
fn proxy_without_a_template_prefixes_the_target() {
    assert_eq!(
        apply_proxy_value("https://target.test/api", "https://proxy.test"),
        "https://proxy.test/https://target.test/api"
    );
}

#[test]
fn proxy_template_encodes_the_target() {
    assert_eq!(
        apply_proxy_value("https://target.test/a b", "https://proxy.test/?url=$URL"),
        "https://proxy.test/?url=https%3A%2F%2Ftarget.test%2Fa%20b"
    );
}

#[test]
fn authenticated_proxy_is_ignored() {
    assert_eq!(
        apply_proxy_value("https://target.test", "http://user:pass@proxy.test"),
        "https://target.test"
    );
}

#[test]
fn connect_tunnel_proxy_is_ignored() {
    assert_eq!(
        apply_proxy_value("https://target.test", "http://proxy.test:8080"),
        "https://target.test"
    );
}

#[test]
fn episode_counts_accept_numbers_and_strings() {
    assert_eq!(parse_count(&json!(12)), 12);
    assert_eq!(parse_count(&json!("12")), 12);
    assert_eq!(parse_count(&json!(" 12 episodes")), 12);
}

#[test]
fn episode_counts_reject_invalid_values() {
    assert_eq!(parse_count(&json!("unknown")), 0);
    assert_eq!(parse_count(&Value::Null), 0);
}
