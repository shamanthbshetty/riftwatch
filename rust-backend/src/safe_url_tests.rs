// Tests for `safe_url.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn blocks_private_ipv4_ranges() {
    assert!(is_blocked_ipv4(&"10.0.0.1".parse().unwrap()));
    assert!(is_blocked_ipv4(&"127.0.0.1".parse().unwrap()));
    assert!(is_blocked_ipv4(&"169.254.169.254".parse().unwrap()));
    assert!(is_blocked_ipv4(&"172.16.0.1".parse().unwrap()));
    assert!(is_blocked_ipv4(&"192.168.1.1".parse().unwrap()));
}

#[test]
fn allows_public_ipv4() {
    assert!(!is_blocked_ipv4(&"8.8.8.8".parse().unwrap()));
    assert!(!is_blocked_ipv4(&"1.1.1.1".parse().unwrap()));
}

#[test]
fn blocks_private_ipv6_ranges() {
    assert!(is_blocked_ipv6("::1"));
    assert!(is_blocked_ipv6("::"));
    assert!(is_blocked_ipv6("fe80::1"));
    assert!(is_blocked_ipv6("fc00::1"));
    assert!(is_blocked_ipv6("ff02::1"));
}

#[test]
fn blocks_ipv4_mapped_loopback() {
    assert!(is_blocked_ipv6("::ffff:127.0.0.1"));
}

#[test]
fn allows_public_ipv6() {
    assert!(!is_blocked_ipv6("2606:4700:4700::1111"));
}

#[test]
fn non_http_schemes_are_rejected() {
    let runtime = tokio::runtime::Runtime::new().unwrap();
    assert!(!runtime.block_on(is_safe_url("file:///etc/passwd")));
    assert!(!runtime.block_on(is_safe_url("ftp://example.test/file")));
}

#[test]
fn malformed_urls_are_rejected() {
    let runtime = tokio::runtime::Runtime::new().unwrap();
    assert!(!runtime.block_on(is_safe_url("not a url")));
    assert!(!runtime.block_on(is_safe_url("http://")));
}

#[test]
fn loopback_and_private_literals_are_rejected() {
    let runtime = tokio::runtime::Runtime::new().unwrap();
    assert!(!runtime.block_on(is_safe_url("http://127.0.0.1/file")));
    assert!(!runtime.block_on(is_safe_url("http://10.1.2.3/file")));
    assert!(!runtime.block_on(is_safe_url("http://[::1]/file")));
}

#[test]
fn localhost_and_internal_names_are_rejected() {
    let runtime = tokio::runtime::Runtime::new().unwrap();
    assert!(!runtime.block_on(is_safe_url("http://localhost/file")));
    assert!(!runtime.block_on(is_safe_url("http://service.local/file")));
    assert!(!runtime.block_on(is_safe_url("http://intranet/file")));
}

#[test]
fn redirect_statuses_are_recognized() {
    assert!(is_redirect_status(301));
    assert!(is_redirect_status(302));
    assert!(is_redirect_status(307));
    assert!(is_redirect_status(308));
    assert!(!is_redirect_status(200));
}

#[test]
fn relative_redirects_resolve_against_the_current_url() {
    assert_eq!(
        resolve_redirect("https://example.test/a/b", "../c").unwrap(),
        "https://example.test/c"
    );
}

#[test]
fn absolute_redirects_are_preserved() {
    assert_eq!(
        resolve_redirect("https://example.test/a", "https://cdn.test/b").unwrap(),
        "https://cdn.test/b"
    );
}

#[test]
fn malformed_redirect_locations_are_rejected() {
    assert!(resolve_redirect("https://example.test/a", "http://[bad").is_err());
}

#[test]
fn origin_is_extracted_without_a_trailing_slash() {
    assert_eq!(
        origin_of("https://example.test/path?q=1").as_deref(),
        Some("https://example.test")
    );
    assert_eq!(origin_of(""), None);
}

#[test]
fn header_values_remove_crlf_injection() {
    assert_eq!(
        sanitize_header("  value\r\nX-Test: bad  "),
        "value  X-Test: bad"
    );
}
