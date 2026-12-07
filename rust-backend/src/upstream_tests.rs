// Tests for `upstream.rs`.
//
// These cover deterministic policy helpers rather than live provider calls;
// network behavior is kept separate so the tests remain fast and reliable.

use super::*;
use chrono::TimeZone;

#[test]
fn retry_after_parses_delay_seconds() {
    let now = Utc.with_ymd_and_hms(2026, 1, 2, 3, 4, 5).unwrap();
    assert_eq!(
        parse_retry_after_at("120", now),
        Some(Duration::from_secs(120))
    );
}

#[test]
fn retry_after_parses_imf_http_date() {
    let now = Utc.with_ymd_and_hms(1994, 11, 6, 8, 49, 0).unwrap();
    assert_eq!(
        parse_retry_after_at("Sun, 06 Nov 1994 08:49:37 GMT", now),
        Some(Duration::from_secs(37))
    );
}

#[test]
fn retry_after_parses_obsolete_http_date() {
    let now = Utc.with_ymd_and_hms(1994, 11, 6, 8, 49, 0).unwrap();
    assert_eq!(
        parse_retry_after_at("Sunday, 06-Nov-94 08:49:37 GMT", now),
        Some(Duration::from_secs(37))
    );
}

#[test]
fn retry_after_treats_past_http_date_as_immediate() {
    let now = Utc.with_ymd_and_hms(1994, 11, 6, 8, 50, 0).unwrap();
    assert_eq!(
        parse_retry_after_at("Sun, 06 Nov 1994 08:49:37 GMT", now),
        Some(Duration::ZERO)
    );
}

#[test]
fn retry_after_rejects_invalid_values() {
    let now = Utc.with_ymd_and_hms(2026, 1, 2, 3, 4, 5).unwrap();
    assert_eq!(parse_retry_after_at("later", now), None);
    assert_eq!(parse_retry_after_at("", now), None);
}

#[test]
fn token_bucket_refills_at_the_configured_rate() {
    let now = Instant::now();
    let mut bucket = TokenBucket::new(2.0, 2.0, now);
    assert!(bucket.try_take(now));
    assert!(bucket.try_take(now));
    assert!(!bucket.try_take(now));

    bucket.refill_at(now + Duration::from_millis(500));
    assert!((bucket.tokens - 1.0).abs() < f64::EPSILON);
    assert!(bucket.try_take(now + Duration::from_millis(500)));
    assert!(!bucket.try_take(now + Duration::from_millis(500)));
}

#[test]
fn token_bucket_refill_is_capped_by_burst_size() {
    let now = Instant::now();
    let mut bucket = TokenBucket::new(3.0, 2.0, now);
    bucket.tokens = 0.0;
    bucket.refill_at(now + Duration::from_secs(60));
    assert!((bucket.tokens - 2.0).abs() < f64::EPSILON);
}

#[test]
fn token_bucket_does_not_start_burst_requests_at_the_same_instant() {
    let runtime = tokio::runtime::Runtime::new().unwrap();
    runtime.block_on(async {
        let now = Instant::now();
        let mut bucket = TokenBucket::new(100.0, 2.0, now);
        bucket.wait_for_slot().await;
        let first = Instant::now();
        bucket.wait_for_slot().await;
        let second = Instant::now();
        assert!(second.saturating_duration_since(first) >= MIN_START_GAP);
    });
}

#[test]
fn cache_distinguishes_fresh_stale_and_expired_entries() {
    let now = Instant::now();
    let mut cache = ResponseCache::new(4);
    cache.insert_at("key", serde_json::json!({"value": 1}), now);

    assert!(matches!(
        cache.lookup_at(
            "key",
            now + Duration::from_secs(5),
            Duration::from_secs(10),
            Duration::from_secs(20)
        ),
        CacheLookup::Fresh(_)
    ));
    assert!(matches!(
        cache.lookup_at(
            "key",
            now + Duration::from_secs(15),
            Duration::from_secs(10),
            Duration::from_secs(20)
        ),
        CacheLookup::Stale(_)
    ));
    assert!(matches!(
        cache.lookup_at(
            "key",
            now + Duration::from_secs(21),
            Duration::from_secs(10),
            Duration::from_secs(20)
        ),
        CacheLookup::Expired
    ));
}

#[test]
fn cache_evicts_the_oldest_entry_when_full() {
    let now = Instant::now();
    let mut cache = ResponseCache::new(2);
    cache.insert_at("oldest", serde_json::json!(1), now);
    cache.insert_at(
        "middle",
        serde_json::json!(2),
        now + Duration::from_millis(1),
    );
    cache.insert_at(
        "newest",
        serde_json::json!(3),
        now + Duration::from_millis(2),
    );

    assert_eq!(cache.entries.len(), 2);
    assert!(!cache.entries.contains_key("oldest"));
    assert!(cache.entries.contains_key("middle"));
    assert!(cache.entries.contains_key("newest"));
}

#[test]
fn circuit_opens_after_repeated_failures_and_recovers_after_success() {
    let now = Instant::now();
    let mut circuit = CircuitBreaker::new(2, Duration::from_secs(10), Duration::from_secs(20));
    let first = circuit.before_request(now).unwrap();

    circuit.record_failure(first, now);
    let second = circuit.before_request(now).unwrap();
    circuit.record_failure(second, now);
    assert!(circuit.before_request(now).is_err());

    let after_cooldown = now + Duration::from_secs(21);
    let probe = circuit.before_request(after_cooldown).unwrap();
    assert!(circuit.before_request(after_cooldown).is_err());

    circuit.record_success(probe);
    assert!(circuit.before_request(after_cooldown).is_ok());
}

#[test]
fn a_late_success_cannot_close_a_freshly_opened_circuit() {
    let now = Instant::now();
    let mut circuit = CircuitBreaker::new(1, Duration::from_secs(10), Duration::from_secs(20));
    let stale = circuit.before_request(now).unwrap();

    // A newer failure opens the circuit and starts a new epoch.
    let fresh = circuit.before_request(now).unwrap();
    circuit.record_failure(fresh, now);
    assert!(circuit.before_request(now).is_err());

    // The old request finishes late with a success: it must be ignored.
    circuit.record_success(stale);
    assert!(circuit.before_request(now).is_err());
}

#[test]
fn a_cancelled_probe_releases_the_half_open_circuit() {
    let now = Instant::now();
    let mut circuit = CircuitBreaker::new(1, Duration::from_secs(10), Duration::from_secs(20));
    let generation = circuit.before_request(now).unwrap();
    circuit.record_failure(generation, now);

    let after_cooldown = now + Duration::from_secs(11);
    let probe = circuit.before_request(after_cooldown).unwrap();
    assert!(circuit.before_request(after_cooldown).is_err());

    // The probe never reported a result and was cancelled.
    circuit.cancel_probe(probe, after_cooldown);
    // The circuit is open again instead of stuck half-open.
    assert!(circuit.before_request(after_cooldown).is_err());
}

#[test]
fn circuit_cooldown_is_capped() {
    let circuit = CircuitBreaker::new(1, Duration::from_secs(10), Duration::from_secs(15));
    assert_eq!(circuit.cooldown_duration(20), Duration::from_secs(15));
}

#[test]
fn service_policies_use_conservative_documented_rates() {
    assert_eq!(Service::AniList.policy().requests_per_second, 0.5);
    assert_eq!(Service::AniList.policy().burst, 5);
    assert_eq!(Service::Jikan.policy().requests_per_second, 3.0);
    assert_eq!(Service::Jikan.policy().burst, 3);
    assert_eq!(Service::GitHub.policy().requests_per_second, 1.0);
    assert_eq!(Service::GitHub.policy().burst, 1);
}

#[test]
fn url_redaction_removes_query_fragment_and_userinfo() {
    assert_eq!(
        redact_url("https://api.themoviedb.org/3/movie/1?api_key=secret&page=2"),
        "https://api.themoviedb.org/3/movie/1"
    );
    assert_eq!(
        redact_url("https://user:password@example.test/path?token=secret#fragment"),
        "https://example.test/path"
    );
    assert_eq!(redact_url("not-a-url?secret"), "<invalid-url>");
}

#[test]
fn four_xx_responses_are_never_retryable() {
    for status in [400_u16, 401, 403, 404, 408, 429] {
        let error = UpstreamError::new(
            ErrorKind::Http,
            Service::Provider,
            Some(status),
            "https://example.test/data",
            None,
        );
        assert!(!is_retryable_error(&error), "status {status} was retryable");
    }

    let rate_limited = UpstreamError::new(
        ErrorKind::RateLimited,
        Service::Provider,
        Some(429),
        "https://example.test/data",
        Some(Duration::from_secs(30)),
    );
    assert!(!is_retryable_error(&rate_limited));

    let server_error = UpstreamError::new(
        ErrorKind::Http,
        Service::Provider,
        Some(503),
        "https://example.test/data",
        None,
    );
    assert!(is_retryable_error(&server_error));
}

#[test]
fn errors_include_service_and_status_without_leaking_query_secrets() {
    let error = UpstreamError::new(
        ErrorKind::Http,
        Service::Tmdb,
        Some(401),
        "https://api.themoviedb.org/3/movie/1?api_key=super-secret",
        None,
    );
    let rendered = format!("{error} / {error:?}");
    assert!(rendered.contains("TMDB"));
    assert!(rendered.contains("401"));
    assert!(!rendered.contains("super-secret"));
    assert!(!rendered.contains("api_key"));
}
