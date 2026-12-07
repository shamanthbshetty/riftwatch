//! Shared, conservative HTTP client for public metadata providers.
//!
//! Provider APIs fail in different ways, but the handling should be uniform:
//! pace each service independently, retry only transient failures, and never
//! expose an upstream response body (it may contain account or provider data).
//! This module is deliberately independent of the web routes so it can be
//! shared by anime, movie, and stream metadata clients later.

use serde_json::Value;
use std::collections::HashMap;
use std::fmt;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use chrono::{DateTime, NaiveDateTime, Utc};
use tokio::sync::{Mutex as AsyncMutex, OnceCell, Semaphore};

const MAX_ATTEMPTS: usize = 3;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(15);
const QUEUE_TIMEOUT: Duration = Duration::from_secs(15);
const CACHE_MAX_ENTRIES: usize = 512;
const DEFAULT_RETRY_AFTER: Duration = Duration::from_secs(60);
/// A provider may ask for a very long pause. The service-wide block is capped
/// so one header cannot freeze a provider for hours.
const MAX_RATE_LIMIT_BLOCK: Duration = Duration::from_secs(5 * 60);
const CIRCUIT_FAILURE_THRESHOLD: u32 = 4;
const CIRCUIT_BASE_COOLDOWN: Duration = Duration::from_secs(5);
const CIRCUIT_MAX_COOLDOWN: Duration = Duration::from_secs(60);
const HALF_OPEN_TIMEOUT: Duration = Duration::from_secs(60);
const MIN_START_GAP: Duration = Duration::from_millis(1);

/// Identifying user agent for services that refuse generic browser agents.
const PROJECT_USER_AGENT: &str = "RiftWatch/0.3.16 (https://github.com/shamanthbshetty/riftwatch)";

/// An upstream service with its own rate-limit and circuit-breaker state.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Service {
    AniList,
    Kitsu,
    Jikan,
    AnimeSkip,
    AllAnime,
    Tmdb,
    Tvmaze,
    Cinemeta,
    Imdb,
    Omdb,
    Wikidata,
    GitHub,
    /// A non-RiftWatch-specific provider selected by an integration.
    Provider,
}

impl fmt::Display for Service {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let name = match self {
            Service::AniList => "AniList",
            Service::Kitsu => "Kitsu",
            Service::Jikan => "Jikan",
            Service::AnimeSkip => "AnimeSkip",
            Service::AllAnime => "AllAnime",
            Service::Tmdb => "TMDB",
            Service::Tvmaze => "TVMaze",
            Service::Cinemeta => "Cinemeta",
            Service::Imdb => "IMDb",
            Service::Omdb => "OMDb",
            Service::Wikidata => "Wikidata",
            Service::GitHub => "GitHub",
            Service::Provider => "Provider",
        };
        f.write_str(name)
    }
}

impl Service {
    /// Extra headers a service expects.
    ///
    /// Wikimedia rejects a generic browser user agent ("we suspect this
    /// request is automated") and answers 429, so the query service gets a
    /// descriptive agent that names the project.
    fn headers(self) -> &'static [(&'static str, &'static str)] {
        match self {
            Service::Wikidata => &[
                ("User-Agent", PROJECT_USER_AGENT),
                ("Accept", "application/sparql-results+json"),
            ],
            Service::GitHub => &[
                ("User-Agent", PROJECT_USER_AGENT),
                ("Accept", "application/vnd.github+json"),
            ],
            _ => &[],
        }
    }

    fn policy(self) -> ServicePolicy {
        match self {
            // AniList documents 30 requests/minute per IP. Keep a small burst
            // for a cold page load, but refill at the documented rate.
            Service::AniList => ServicePolicy {
                requests_per_second: 30.0 / 60.0,
                burst: 5,
                concurrency: 2,
            },
            Service::Jikan => ServicePolicy {
                requests_per_second: 3.0,
                burst: 3,
                concurrency: 2,
            },
            Service::GitHub | Service::Wikidata => ServicePolicy {
                requests_per_second: 1.0,
                burst: 1,
                concurrency: 2,
            },
            Service::Kitsu
            | Service::AnimeSkip
            | Service::AllAnime
            | Service::Imdb
            | Service::Omdb
            | Service::Provider => ServicePolicy {
                requests_per_second: 2.0,
                burst: 2,
                concurrency: 2,
            },
            Service::Tmdb | Service::Tvmaze => ServicePolicy {
                requests_per_second: 5.0,
                burst: 3,
                concurrency: 3,
            },
            Service::Cinemeta => ServicePolicy {
                requests_per_second: 10.0,
                burst: 4,
                concurrency: 4,
            },
        }
    }
}

#[derive(Debug, Clone, Copy)]
struct ServicePolicy {
    requests_per_second: f64,
    burst: usize,
    concurrency: usize,
}

/// The class of an upstream failure, suitable for callers that need to make a
/// fallback decision without parsing an error string.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    Http,
    RateLimited,
    CircuitOpen,
    Network,
    InvalidJson,
    Timeout,
    NoTargets,
}

/// A sanitized upstream error.
///
/// The endpoint is always redacted before it enters this type. Response bodies
/// and raw transport errors are deliberately discarded because either can
/// contain credentials, account identifiers, or provider-specific user data.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpstreamError {
    kind: ErrorKind,
    service: Service,
    status: Option<u16>,
    endpoint: String,
    retry_after: Option<Duration>,
}

impl UpstreamError {
    fn new(
        kind: ErrorKind,
        service: Service,
        status: Option<u16>,
        endpoint: &str,
        retry_after: Option<Duration>,
    ) -> Self {
        Self {
            kind,
            service,
            status,
            endpoint: redact_url(endpoint),
            retry_after,
        }
    }

    /// Construct a sanitized invalid-payload error for a provider adapter.
    pub fn invalid_json(service: Service, endpoint: &str) -> Self {
        Self::new(ErrorKind::InvalidJson, service, None, endpoint, None)
    }

    /// Construct a sanitized error for an empty failover list.
    pub fn no_targets() -> Self {
        Self::new(
            ErrorKind::NoTargets,
            Service::Provider,
            None,
            "<none>",
            None,
        )
    }

    pub fn kind(&self) -> ErrorKind {
        self.kind
    }

    pub fn service(&self) -> Service {
        self.service
    }

    pub fn status(&self) -> Option<u16> {
        self.status
    }

    pub fn retry_after(&self) -> Option<Duration> {
        self.retry_after
    }

    /// The redacted endpoint associated with the failure.
    pub fn endpoint(&self) -> &str {
        &self.endpoint
    }
}

impl fmt::Display for UpstreamError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.service)?;
        match self.kind {
            ErrorKind::Http => write!(f, " HTTP {}", self.status.unwrap_or_default())?,
            ErrorKind::RateLimited => write!(f, " HTTP 429 rate limited")?,
            ErrorKind::CircuitOpen => f.write_str(" circuit open")?,
            ErrorKind::Network => f.write_str(" network error")?,
            ErrorKind::InvalidJson => {
                if let Some(status) = self.status {
                    write!(f, " HTTP {status} invalid JSON response")?;
                } else {
                    f.write_str(" invalid JSON response")?;
                }
            }
            ErrorKind::Timeout => f.write_str(" request timed out")?,
            ErrorKind::NoTargets => f.write_str(" no failover targets")?,
        }
        if let Some(retry_after) = self.retry_after {
            write!(f, "; retry after {}s", retry_after.as_secs_f64())?;
        }
        write!(f, " ({})", self.endpoint)
    }
}

impl std::error::Error for UpstreamError {}

fn is_retryable_error(error: &UpstreamError) -> bool {
    match error.kind() {
        ErrorKind::Network | ErrorKind::InvalidJson | ErrorKind::Timeout => true,
        // Only server errors are retryable. In particular, every 4xx is a
        // definitive response and must not consume another provider attempt.
        ErrorKind::Http => error.status().is_some_and(|status| status >= 500),
        ErrorKind::RateLimited | ErrorKind::CircuitOpen | ErrorKind::NoTargets => false,
    }
}

/// Failures that may be answered from a stale cache entry.
///
/// A definitive answer (404, 401, 403) must never be masked by an old
/// payload: the caller asked for something that does not exist, and serving
/// stale data would silently show the wrong title.
fn is_transient_error(error: &UpstreamError) -> bool {
    match error.kind() {
        ErrorKind::Network
        | ErrorKind::InvalidJson
        | ErrorKind::Timeout
        | ErrorKind::RateLimited
        | ErrorKind::CircuitOpen => true,
        ErrorKind::Http => error.status().is_some_and(|status| status >= 500),
        ErrorKind::NoTargets => false,
    }
}

/// Whether the provider proved it is reachable by answering at all.
///
/// A 4xx (including 401 and 403) is still a response: it must not count as a
/// transport failure and trip the circuit breaker.
fn is_healthy_provider_response(error: &UpstreamError) -> bool {
    match error.kind() {
        ErrorKind::Http => error.status().is_some_and(|status| status < 500),
        ErrorKind::Network
        | ErrorKind::InvalidJson
        | ErrorKind::Timeout
        | ErrorKind::RateLimited
        | ErrorKind::CircuitOpen
        | ErrorKind::NoTargets => false,
    }
}

/// Remove query parameters, fragments, and userinfo from a URL.
///
/// TMDB's legacy API accepts `api_key` in the query string. Keeping such a URL
/// out of errors and logs is safer than relying on every future caller to
/// remember to sanitize it.
pub fn redact_url(raw: &str) -> String {
    let raw = raw.trim();
    let Some((scheme, rest)) = raw.split_once("://") else {
        return "<invalid-url>".to_string();
    };
    if !scheme.eq_ignore_ascii_case("http") && !scheme.eq_ignore_ascii_case("https") {
        return "<invalid-url>".to_string();
    }

    let without_query = rest.split(['?', '#']).next().unwrap_or_default();
    let (authority, path) = match without_query.find('/') {
        Some(index) => (&without_query[..index], &without_query[index..]),
        None => (without_query, ""),
    };
    let host = authority
        .rsplit_once('@')
        .map(|(_, host)| host)
        .unwrap_or(authority);
    if host.is_empty() {
        return "<invalid-url>".to_string();
    }

    format!("{}://{}{}", scheme.to_ascii_lowercase(), host, path)
}

/// One failover destination. Its URL is kept private so accidental logging of
/// the whole target cannot expose a query-string credential.
#[derive(Clone)]
pub struct UpstreamTarget {
    service: Service,
    url: String,
}

impl UpstreamTarget {
    pub fn new(service: Service, url: impl Into<String>) -> Self {
        Self {
            service,
            url: url.into(),
        }
    }

    pub fn service(&self) -> Service {
        self.service
    }

    pub fn url(&self) -> &str {
        &self.url
    }
}

impl From<(Service, String)> for UpstreamTarget {
    fn from((service, url): (Service, String)) -> Self {
        Self::new(service, url)
    }
}

impl From<(Service, &str)> for UpstreamTarget {
    fn from((service, url): (Service, &str)) -> Self {
        Self::new(service, url)
    }
}

impl fmt::Debug for UpstreamTarget {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("UpstreamTarget")
            .field("service", &self.service)
            .field("url", &"<redacted>")
            .finish()
    }
}

/// A cloneable upstream client. Clones share pacing, circuit, and cache state
/// so all routes using this client honor the same provider-wide limits.
#[derive(Clone)]
pub struct Upstream {
    inner: Arc<Inner>,
}

struct Inner {
    client: reqwest::Client,
    services: HashMap<Service, ServiceState>,
    cache: Mutex<ResponseCache>,
    /// Shared in-flight requests. The map is only held for the short time it
    /// takes to look up or insert an entry, so a plain mutex is enough.
    inflight: Mutex<HashMap<String, Arc<OnceCell<CacheOutcome>>>>,
}

type CacheOutcome = Result<Value, UpstreamError>;

impl Upstream {
    pub fn new(client: reqwest::Client) -> Self {
        let mut services = HashMap::new();
        for service in [
            Service::AniList,
            Service::Kitsu,
            Service::Jikan,
            Service::AnimeSkip,
            Service::AllAnime,
            Service::Tmdb,
            Service::Tvmaze,
            Service::Cinemeta,
            Service::Imdb,
            Service::Omdb,
            Service::Wikidata,
            Service::GitHub,
            Service::Provider,
        ] {
            services.insert(service, ServiceState::new(service.policy()));
        }

        Self {
            inner: Arc::new(Inner {
                client,
                services,
                cache: Mutex::new(ResponseCache::new(CACHE_MAX_ENTRIES)),
                inflight: Mutex::new(HashMap::new()),
            }),
        }
    }

    /// Fetch and decode a JSON object with bounded retries.
    pub async fn get_json(&self, service: Service, url: &str) -> Result<Value, UpstreamError> {
        self.request_json(service, RequestMethod::Get, url, None, true)
            .await
    }

    /// Fetch JSON while using a fresh cache first and stale data as a fallback.
    ///
    /// `fresh_ttl` controls when data must be refreshed. `stale_ttl` is the
    /// maximum age at which data may still be returned after an upstream
    /// failure. Simultaneous misses for the same service and URL share one
    /// upstream request.
    pub async fn get_json_cached(
        &self,
        service: Service,
        url: &str,
        fresh_ttl: Duration,
        stale_ttl: Duration,
    ) -> Result<Value, UpstreamError> {
        let key = cache_key(service, url);
        let stale = {
            let cache = self.inner.cache.lock().unwrap();
            match cache.lookup_at(&key, Instant::now(), fresh_ttl, stale_ttl) {
                CacheLookup::Fresh(value) => return Ok(value),
                CacheLookup::Stale(value) => Some(value),
                CacheLookup::Expired => None,
            }
        };

        // OnceCell shares both successful and failed outcomes, so a burst of
        // identical misses cannot fan out into multiple upstream requests.
        let cell = {
            let mut inflight = self.inner.inflight.lock().unwrap();
            if let Some(cell) = inflight.get(&key) {
                Arc::clone(cell)
            } else {
                let cell = Arc::new(OnceCell::new());
                inflight.insert(key.clone(), Arc::clone(&cell));
                cell
            }
        };

        // The guard removes the shared entry even when the caller is
        // cancelled, so an abandoned request cannot leak forever.
        let guard = InflightGuard {
            inner: Arc::clone(&self.inner),
            key: key.clone(),
            cell: Arc::clone(&cell),
        };

        let outcome = cell
            .get_or_init(|| async {
                let result = self.get_json(service, url).await;
                if let Ok(value) = &result {
                    self.inner.cache.lock().unwrap().insert_at(
                        &cache_key(service, url),
                        value.clone(),
                        Instant::now(),
                    );
                }
                result
            })
            .await
            .clone();
        drop(guard);

        match outcome {
            Ok(value) => Ok(value),
            Err(error) => {
                // A definitive answer must not be masked by an old payload.
                if !is_transient_error(&error) {
                    return Err(error);
                }
                // A waiter that joined an already-running request may not have
                // observed the stale entry itself. Check the shared cache again
                // so every coalesced waiter gets the same stale-if-error
                // behaviour as the request that initiated the fetch.
                let cached = self.inner.cache.lock().unwrap().lookup_at(
                    &key,
                    Instant::now(),
                    Duration::ZERO,
                    stale_ttl,
                );
                match cached {
                    CacheLookup::Fresh(value) | CacheLookup::Stale(value) => Ok(value),
                    CacheLookup::Expired => match stale {
                        Some(value) => Ok(value),
                        None => Err(error),
                    },
                }
            }
        }
    }

    /// POST a JSON payload and decode the JSON response.
    ///
    /// A POST is never replayed automatically: the request may not be
    /// idempotent, and repeating it could duplicate a side effect.
    pub async fn post_json(
        &self,
        service: Service,
        url: &str,
        payload: &Value,
    ) -> Result<Value, UpstreamError> {
        self.request_json(service, RequestMethod::Post, url, Some(payload), false)
            .await
    }

    /// Try failover destinations in order until one returns valid JSON.
    ///
    /// A 429 is not retried: it blocks that service immediately and the next
    /// destination (often a different provider) is tried without waiting.
    pub async fn get_json_failover(
        &self,
        targets: &[UpstreamTarget],
    ) -> Result<Value, UpstreamError> {
        let mut last_error = None;
        for target in targets {
            match self.get_json(target.service, &target.url).await {
                Ok(value) => return Ok(value),
                Err(error) => last_error = Some(error),
            }
        }

        Err(last_error.unwrap_or_else(UpstreamError::no_targets))
    }

    /// Try multiple URLs that belong to the same service in order.
    pub async fn get_json_failover_urls(
        &self,
        service: Service,
        urls: &[&str],
    ) -> Result<Value, UpstreamError> {
        let mut last_error = None;
        for url in urls {
            match self.get_json(service, url).await {
                Ok(value) => return Ok(value),
                Err(error) => last_error = Some(error),
            }
        }

        Err(last_error.unwrap_or_else(|| {
            UpstreamError::new(ErrorKind::NoTargets, service, None, "<none>", None)
        }))
    }

    async fn request_json(
        &self,
        service: Service,
        method: RequestMethod,
        url: &str,
        payload: Option<&Value>,
        retry_allowed: bool,
    ) -> Result<Value, UpstreamError> {
        let state = self
            .inner
            .services
            .get(&service)
            .expect("all upstream services have state");
        let endpoint = redact_url(url);
        let mut attempt = 0;

        // Reserve a circuit probe once. Retries belong to the same logical
        // request and must not be rejected merely because the probe is now
        // half-open.
        let generation = self.begin_request(service, &endpoint)?;
        let mut probe = ProbeGuard {
            inner: Arc::clone(&self.inner),
            service,
            generation,
            settled: false,
        };

        loop {
            // Pace before taking a concurrency slot: waiting for a token must
            // not occupy one of the few permits the service is allowed.
            let start = {
                let mut limiter = state.limiter.lock().await;
                limiter.reserve_at(Instant::now())
            };
            if start > Instant::now() {
                tokio::time::sleep_until(start.into()).await;
            }

            let permit =
                match tokio::time::timeout(QUEUE_TIMEOUT, state.concurrency.acquire()).await {
                    Ok(Ok(permit)) => permit,
                    Ok(Err(_)) | Err(_) => {
                        return Err(UpstreamError::new(
                            ErrorKind::Timeout,
                            service,
                            None,
                            &endpoint,
                            None,
                        ))
                    }
                };

            // A different request may have received a 429 while this request
            // waited in the queue. Check again immediately before starting it.
            if let Err(error) = self.check_rate_limit(service, &endpoint) {
                drop(permit);
                return Err(error);
            }

            let result = self
                .send_once(service, method, url, payload, &endpoint)
                .await;
            drop(permit);

            match result {
                Ok(value) => {
                    self.record_success(service, generation);
                    probe.settle();
                    return Ok(value);
                }
                Err(error) => {
                    if error.kind() == ErrorKind::RateLimited {
                        // The provider answered and asked us to slow down. It
                        // is reachable, so the circuit must neither be closed
                        // nor opened because of it.
                        return Err(error);
                    }

                    let transient = is_retryable_error(&error);
                    let provider_responded = is_healthy_provider_response(&error);

                    if provider_responded {
                        // A normal 4xx still proves the provider is
                        // reachable, so it must not leave the circuit stuck open.
                        self.record_success(service, generation);
                        probe.settle();
                        return Err(error);
                    }

                    if transient && retry_allowed && attempt + 1 < MAX_ATTEMPTS {
                        let delay = error
                            .retry_after()
                            .filter(|delay| *delay <= Duration::from_secs(30))
                            .unwrap_or_else(|| retry_backoff(attempt));
                        tokio::time::sleep(delay).await;
                        attempt += 1;
                        continue;
                    }

                    self.record_failure(service, generation);
                    probe.settle();
                    return Err(error);
                }
            }
        }
    }

    async fn send_once(
        &self,
        service: Service,
        method: RequestMethod,
        url: &str,
        payload: Option<&Value>,
        endpoint: &str,
    ) -> Result<Value, UpstreamError> {
        let mut request = match method {
            RequestMethod::Get => self.inner.client.get(url),
            RequestMethod::Post => {
                let payload = payload.expect("POST requests require a JSON payload");
                self.inner.client.post(url).json(payload)
            }
        };
        for (name, value) in service.headers() {
            request = request.header(*name, *value);
        }
        let request = request.timeout(REQUEST_TIMEOUT);

        let response = match tokio::time::timeout(REQUEST_TIMEOUT, request.send()).await {
            Ok(Ok(response)) => response,
            Ok(Err(error)) => {
                let kind = if error.is_timeout() {
                    ErrorKind::Timeout
                } else {
                    ErrorKind::Network
                };
                return Err(UpstreamError::new(kind, service, None, endpoint, None));
            }
            Err(_) => {
                return Err(UpstreamError::new(
                    ErrorKind::Timeout,
                    service,
                    None,
                    endpoint,
                    None,
                ))
            }
        };

        let status = response.status().as_u16();
        let retry_after_header = response
            .headers()
            .get("retry-after")
            .and_then(|value| value.to_str().ok())
            .and_then(parse_retry_after);
        if status == 429 {
            let retry_after = retry_after_header.unwrap_or(DEFAULT_RETRY_AFTER);
            self.block_service(service, retry_after);
            return Err(UpstreamError::new(
                ErrorKind::RateLimited,
                service,
                Some(status),
                endpoint,
                Some(retry_after),
            ));
        }

        if !(200..300).contains(&status) {
            // A provider may use Retry-After with a temporary failure (for
            // example, GitHub's anonymous API quota or a 503 maintenance
            // notice). Respect it without treating a normal 404 as a
            // transport failure.
            if matches!(status, 403 | 502 | 503) {
                if let Some(retry_after) = retry_after_header {
                    self.block_service(service, retry_after);
                }
            }
            return Err(UpstreamError::new(
                ErrorKind::Http,
                service,
                Some(status),
                endpoint,
                retry_after_header,
            ));
        }

        match tokio::time::timeout(REQUEST_TIMEOUT, response.json::<Value>()).await {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(error)) => {
                let kind = if error.is_timeout() {
                    ErrorKind::Timeout
                } else {
                    ErrorKind::InvalidJson
                };
                Err(UpstreamError::new(
                    kind,
                    service,
                    Some(status),
                    endpoint,
                    None,
                ))
            }
            Err(_) => Err(UpstreamError::new(
                ErrorKind::Timeout,
                service,
                Some(status),
                endpoint,
                None,
            )),
        }
    }

    /// Reserve the right to make one request and return the generation the
    /// result must be reported against.
    fn begin_request(&self, service: Service, endpoint: &str) -> Result<u64, UpstreamError> {
        let state = self
            .inner
            .services
            .get(&service)
            .expect("all upstream services have state");
        let mut control = lock_control(state);
        let now = Instant::now();

        if let Some(block) = control.rate_limit {
            let elapsed = now.saturating_duration_since(block.started_at);
            if elapsed < block.duration {
                let retry_after = block.duration - elapsed;
                return Err(UpstreamError::new(
                    ErrorKind::RateLimited,
                    service,
                    Some(429),
                    endpoint,
                    Some(retry_after),
                ));
            }
            control.rate_limit = None;
        }

        control
            .circuit
            .before_request(now)
            .map_err(|_| UpstreamError::new(ErrorKind::CircuitOpen, service, None, endpoint, None))
    }

    fn check_rate_limit(&self, service: Service, endpoint: &str) -> Result<(), UpstreamError> {
        let state = self
            .inner
            .services
            .get(&service)
            .expect("all upstream services have state");
        let mut control = lock_control(state);
        let now = Instant::now();
        if let Some(block) = control.rate_limit {
            let elapsed = now.saturating_duration_since(block.started_at);
            if elapsed < block.duration {
                let retry_after = block.duration - elapsed;
                return Err(UpstreamError::new(
                    ErrorKind::RateLimited,
                    service,
                    Some(429),
                    endpoint,
                    Some(retry_after),
                ));
            }
            control.rate_limit = None;
        }
        Ok(())
    }

    /// Block every URL for a service, not just the endpoint that returned 429.
    /// Provider limits are normally applied per source IP across all paths.
    fn block_service(&self, service: Service, duration: Duration) {
        let state = self
            .inner
            .services
            .get(&service)
            .expect("all upstream services have state");
        let duration = duration.min(MAX_RATE_LIMIT_BLOCK);
        let mut control = lock_control(state);
        let now = Instant::now();
        let should_replace = control.rate_limit.is_none_or(|block| {
            let elapsed = now.saturating_duration_since(block.started_at);
            block.duration.saturating_sub(elapsed) <= duration
        });
        if should_replace {
            control.rate_limit = Some(RateLimitBlock {
                started_at: now,
                duration,
            });
        }
    }

    fn record_success(&self, service: Service, generation: u64) {
        let state = self
            .inner
            .services
            .get(&service)
            .expect("all upstream services have state");
        lock_control(state).circuit.record_success(generation);
    }

    fn record_failure(&self, service: Service, generation: u64) {
        let state = self
            .inner
            .services
            .get(&service)
            .expect("all upstream services have state");
        lock_control(state)
            .circuit
            .record_failure(generation, Instant::now());
    }
}

/// Lock the per-service control state. The critical sections are tiny and
/// never await, so a plain mutex is both safe and fast.
fn lock_control(state: &ServiceState) -> std::sync::MutexGuard<'_, ServiceControl> {
    state
        .control
        .lock()
        .unwrap_or_else(|error| error.into_inner())
}

/// Releases a reserved circuit probe when the request never reported a
/// result (cancelled by the caller or dropped early).
struct ProbeGuard {
    inner: Arc<Inner>,
    service: Service,
    generation: u64,
    settled: bool,
}

impl ProbeGuard {
    fn settle(&mut self) {
        self.settled = true;
    }
}

impl Drop for ProbeGuard {
    fn drop(&mut self) {
        if self.settled {
            return;
        }
        let Some(state) = self.inner.services.get(&self.service) else {
            return;
        };
        lock_control(state)
            .circuit
            .cancel_probe(self.generation, Instant::now());
    }
}

/// Removes a shared in-flight entry, even when the caller was cancelled.
struct InflightGuard {
    inner: Arc<Inner>,
    key: String,
    cell: Arc<OnceCell<CacheOutcome>>,
}

impl Drop for InflightGuard {
    fn drop(&mut self) {
        let mut inflight = self
            .inner
            .inflight
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if inflight
            .get(&self.key)
            .is_some_and(|current| Arc::ptr_eq(current, &self.cell))
        {
            inflight.remove(&self.key);
        }
    }
}

impl Default for Upstream {
    fn default() -> Self {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .timeout(REQUEST_TIMEOUT)
            .build()
            .expect("build upstream HTTP client");
        Self::new(client)
    }
}

#[derive(Debug, Clone, Copy)]
enum RequestMethod {
    Get,
    Post,
}

struct ServiceState {
    limiter: AsyncMutex<TokenBucket>,
    concurrency: Semaphore,
    control: std::sync::Mutex<ServiceControl>,
}

impl ServiceState {
    fn new(policy: ServicePolicy) -> Self {
        Self {
            limiter: AsyncMutex::new(TokenBucket::new(
                policy.requests_per_second,
                policy.burst as f64,
                Instant::now(),
            )),
            concurrency: Semaphore::new(policy.concurrency),
            control: std::sync::Mutex::new(ServiceControl::new()),
        }
    }
}

struct ServiceControl {
    rate_limit: Option<RateLimitBlock>,
    circuit: CircuitBreaker,
}

#[derive(Debug, Clone, Copy)]
struct RateLimitBlock {
    started_at: Instant,
    duration: Duration,
}

impl ServiceControl {
    fn new() -> Self {
        Self {
            rate_limit: None,
            circuit: CircuitBreaker::new(
                CIRCUIT_FAILURE_THRESHOLD,
                CIRCUIT_BASE_COOLDOWN,
                CIRCUIT_MAX_COOLDOWN,
            ),
        }
    }
}

/// A floating-point token bucket. Refill is based on elapsed time rather than
/// a background task, so an idle client does no work.
#[derive(Debug, Clone, Copy)]
struct TokenBucket {
    rate: f64,
    capacity: f64,
    tokens: f64,
    last_refill: Instant,
    last_start: Option<Instant>,
}

impl TokenBucket {
    fn new(rate: f64, capacity: f64, now: Instant) -> Self {
        Self {
            rate,
            capacity,
            tokens: capacity,
            last_refill: now,
            last_start: None,
        }
    }

    fn refill_at(&mut self, now: Instant) {
        let elapsed = now
            .saturating_duration_since(self.last_refill)
            .as_secs_f64();
        self.tokens = (self.tokens + elapsed * self.rate).min(self.capacity);
        self.last_refill = now;
    }

    #[cfg(test)]
    fn try_take(&mut self, now: Instant) -> bool {
        self.refill_at(now);
        if self.tokens >= 1.0 {
            self.tokens -= 1.0;
            true
        } else {
            false
        }
    }

    fn time_to_token(&self) -> Duration {
        if self.tokens >= 1.0 {
            return Duration::ZERO;
        }
        let missing = (1.0 - self.tokens).max(0.0);
        Duration::from_secs_f64(missing / self.rate)
    }

    /// Reserve the next slot and return the instant the request may start.
    ///
    /// The reservation is taken while the lock is held but the wait happens
    /// outside it, so a slow request never blocks the other callers of the
    /// same service.
    fn reserve_at(&mut self, now: Instant) -> Instant {
        self.refill_at(now);
        let token_at = if self.tokens >= 1.0 {
            now
        } else {
            now.checked_add(self.time_to_token()).unwrap_or(now)
        };
        // The token is spent now; the bucket may go into debt while other
        // requests wait for their slot.
        self.tokens -= 1.0;

        // Even burst requests are started at distinct instants. This avoids a
        // thundering herd against providers that punish simultaneous
        // connections more than their request rate.
        let earliest = self
            .last_start
            .map(|last| last.checked_add(MIN_START_GAP).unwrap_or(last))
            .unwrap_or(now);
        let start = token_at.max(earliest);
        self.last_start = Some(start);
        start
    }

    #[cfg(test)]
    async fn wait_for_slot(&mut self) {
        let start = self.reserve_at(Instant::now());
        if start > Instant::now() {
            tokio::time::sleep_until(start.into()).await;
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CircuitState {
    Closed,
    Open { until: Instant },
    HalfOpen { deadline: Instant, generation: u64 },
}

#[derive(Debug, Clone, Copy)]
struct CircuitBreaker {
    state: CircuitState,
    consecutive_failures: u32,
    failure_threshold: u32,
    base_cooldown: Duration,
    max_cooldown: Duration,
    /// Bumped whenever the circuit changes epoch (it opens, or a new probe is
    /// reserved). A result from an older epoch is ignored so a late success
    /// cannot close a circuit that newer failures opened.
    generation: u64,
}

impl CircuitBreaker {
    fn new(failure_threshold: u32, base_cooldown: Duration, max_cooldown: Duration) -> Self {
        Self {
            state: CircuitState::Closed,
            consecutive_failures: 0,
            failure_threshold: failure_threshold.max(1),
            base_cooldown,
            max_cooldown,
            generation: 0,
        }
    }

    /// Reserve the right to make one request. The returned generation must be
    /// passed back to `record_success` / `record_failure`.
    fn before_request(&mut self, now: Instant) -> Result<u64, ()> {
        match self.state {
            CircuitState::Closed => Ok(self.generation),
            CircuitState::Open { until } if now >= until => {
                self.generation += 1;
                self.state = CircuitState::HalfOpen {
                    deadline: now.checked_add(HALF_OPEN_TIMEOUT).unwrap_or(now),
                    generation: self.generation,
                };
                Ok(self.generation)
            }
            CircuitState::Open { .. } => Err(()),
            CircuitState::HalfOpen { deadline, .. } if now >= deadline => {
                // A probe may have been cancelled before recording a result.
                // Permit a replacement probe after a bounded grace period.
                self.generation += 1;
                self.state = CircuitState::HalfOpen {
                    deadline: now.checked_add(HALF_OPEN_TIMEOUT).unwrap_or(now),
                    generation: self.generation,
                };
                Ok(self.generation)
            }
            CircuitState::HalfOpen { .. } => Err(()),
        }
    }

    fn record_success(&mut self, generation: u64) {
        if generation != self.generation {
            // The result belongs to an older epoch and must not revive a
            // circuit that newer failures opened.
            return;
        }
        self.state = CircuitState::Closed;
        self.consecutive_failures = 0;
    }

    fn record_failure(&mut self, generation: u64, now: Instant) {
        if generation != self.generation {
            return;
        }
        self.consecutive_failures = self.consecutive_failures.saturating_add(1);
        let should_open = matches!(self.state, CircuitState::HalfOpen { .. })
            || self.consecutive_failures >= self.failure_threshold;
        if should_open {
            let cooldown = self.cooldown_duration(self.consecutive_failures);
            self.generation += 1;
            self.state = CircuitState::Open {
                until: now.checked_add(cooldown).unwrap_or(now),
            };
        }
    }

    /// Release a probe whose request never reported a result. Without this the
    /// circuit would stay half-open until the grace period expires and every
    /// request in that window would fail.
    fn cancel_probe(&mut self, generation: u64, now: Instant) {
        if let CircuitState::HalfOpen {
            generation: current,
            ..
        } = self.state
        {
            if current == generation {
                let cooldown = self.base_cooldown;
                self.generation += 1;
                self.state = CircuitState::Open {
                    until: now.checked_add(cooldown).unwrap_or(now),
                };
            }
        }
    }

    fn cooldown_duration(&self, failures: u32) -> Duration {
        let exponent = failures.saturating_sub(1).min(16);
        let factor = 1_u32 << exponent;
        self.base_cooldown
            .saturating_mul(factor)
            .min(self.max_cooldown)
    }
}

#[derive(Debug)]
struct CacheEntry {
    value: Value,
    inserted_at: Instant,
    sequence: u64,
}

#[derive(Debug)]
struct ResponseCache {
    entries: HashMap<String, CacheEntry>,
    max_entries: usize,
    next_sequence: u64,
}

#[derive(Debug)]
enum CacheLookup {
    Fresh(Value),
    Stale(Value),
    Expired,
}

impl ResponseCache {
    fn new(max_entries: usize) -> Self {
        Self {
            entries: HashMap::new(),
            max_entries,
            next_sequence: 0,
        }
    }

    fn insert_at(&mut self, key: &str, value: Value, now: Instant) {
        if self.max_entries == 0 {
            return;
        }
        self.entries.remove(key);
        while self.entries.len() >= self.max_entries {
            let Some(oldest_key) = self
                .entries
                .iter()
                .min_by_key(|(_, entry)| entry.sequence)
                .map(|(key, _)| key.clone())
            else {
                break;
            };
            self.entries.remove(&oldest_key);
        }
        let sequence = self.next_sequence;
        self.next_sequence = self.next_sequence.wrapping_add(1);
        self.entries.insert(
            key.to_string(),
            CacheEntry {
                value,
                inserted_at: now,
                sequence,
            },
        );
    }

    fn lookup_at(
        &self,
        key: &str,
        now: Instant,
        fresh_ttl: Duration,
        stale_ttl: Duration,
    ) -> CacheLookup {
        let Some(entry) = self.entries.get(key) else {
            return CacheLookup::Expired;
        };
        let age = now.saturating_duration_since(entry.inserted_at);
        if age < fresh_ttl {
            CacheLookup::Fresh(entry.value.clone())
        } else if age < stale_ttl.max(fresh_ttl) {
            CacheLookup::Stale(entry.value.clone())
        } else {
            CacheLookup::Expired
        }
    }
}

fn cache_key(service: Service, url: &str) -> String {
    format!("{service:?}:{url}")
}

/// Parse a `Retry-After` value as either delay-seconds or an HTTP date.
pub fn parse_retry_after(value: &str) -> Option<Duration> {
    parse_retry_after_at(value, Utc::now())
}

fn parse_retry_after_at(value: &str, now: DateTime<Utc>) -> Option<Duration> {
    let value = value.trim();
    if value.is_empty() {
        return None;
    }
    if let Ok(seconds) = value.parse::<u64>() {
        return Some(Duration::from_secs(seconds));
    }

    let date = parse_http_date(value)?;
    let seconds = (date - now).num_seconds().max(0) as u64;
    Some(Duration::from_secs(seconds))
}

fn parse_http_date(value: &str) -> Option<DateTime<Utc>> {
    if let Ok(date) = DateTime::parse_from_rfc2822(value) {
        return Some(date.with_timezone(&Utc));
    }
    if let Ok(date) = NaiveDateTime::parse_from_str(value, "%A, %d-%b-%y %H:%M:%S GMT") {
        return Some(date.and_utc());
    }
    if let Ok(date) = NaiveDateTime::parse_from_str(value, "%a %b %e %H:%M:%S %Y") {
        return Some(date.and_utc());
    }
    None
}

fn retry_backoff(attempt: usize) -> Duration {
    let exponent = attempt.min(4);
    let base_ms = (250_u64 << exponent).min(4_000);
    let jitter_max = base_ms / 2;
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .subsec_nanos() as u64;
    let jitter = if jitter_max == 0 {
        0
    } else {
        nanos % (jitter_max + 1)
    };
    Duration::from_millis(base_ms + jitter)
}

#[cfg(test)]
#[path = "upstream_tests.rs"]
mod tests;
