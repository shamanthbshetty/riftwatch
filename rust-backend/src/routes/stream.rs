// Anime stream resolution route (port of src/app/api/stream/route.ts).
// Owned by the stream migration. Shape must match the TS route.

use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;

use regex::Regex;
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::allanime_client::get_show;
use crate::anilist::anilist_post;
use crate::scrapers::anikoto::get_anikoto_embeds;
use crate::scrapers::aniwatch::get_aniwatch_embed;
use crate::scrapers::kenjitsu::get_kenjitsu_stream;
use crate::title_score::search_ready;
use crate::AppState;

#[derive(Deserialize)]
pub struct Q {
    id: Option<String>,
    ep: Option<String>,
    mode: Option<String>,
    title: Option<String>,
    retry: Option<String>,
}

static RE_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^[A-Za-z0-9._-]{1,100}$").unwrap());
static RE_EP: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^\d{1,4}(\.\d{1,2})?$").unwrap());

// Negative cache: when every provider fails for a (show, episode, mode) — often
// because an upstream search times out (Anizone has been seen hanging 15s+ on
// specific queries) — remember it briefly so repeat requests fail instantly
// instead of re-waiting every provider timeout on each page load.
const FAIL_TTL: Duration = Duration::from_secs(60);
const FAIL_MAX: usize = 500;

static FAIL_CACHE: LazyLock<Mutex<HashMap<String, Instant>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

// Positive cache: a resolved source list barely changes between visits, but
// re-running every provider (plus the health probe) costs several seconds on
// each episode switch. Entries expire on their own so a provider that recovers
// after an outage is picked up again.
const STREAM_TTL: Duration = Duration::from_secs(600);
const STREAM_MAX: usize = 200;

type StreamCache = LazyLock<Mutex<HashMap<String, (Instant, Vec<Value>)>>>;

static STREAM_CACHE: StreamCache = LazyLock::new(|| Mutex::new(HashMap::new()));

fn stream_cache_get(key: &str) -> Option<Vec<Value>> {
    let mut cache = STREAM_CACHE.lock().unwrap_or_else(|p| p.into_inner());
    let (at, sources) = cache.get(key)?;
    if at.elapsed() < STREAM_TTL {
        return Some(sources.clone());
    }
    cache.remove(key);
    None
}

fn stream_cache_set(key: &str, sources: &[Value]) {
    let mut cache = STREAM_CACHE.lock().unwrap_or_else(|p| p.into_inner());
    if cache.len() >= STREAM_MAX {
        if let Some(oldest) = cache
            .iter()
            .min_by_key(|(_, (ts, _))| *ts)
            .map(|(k, _)| k.clone())
        {
            cache.remove(&oldest);
        }
    }
    cache.insert(key.to_string(), (Instant::now(), sources.to_vec()));
}

fn stream_cache_key(id: &str, ep: &str, mode: &str) -> String {
    format!("{}|{}|{}", id, ep, mode)
}

fn note_failure(key: &str) {
    let mut c = FAIL_CACHE.lock().unwrap_or_else(|p| p.into_inner());
    if c.len() >= FAIL_MAX {
        if let Some(oldest) = c.iter().min_by_key(|(_, ts)| **ts).map(|(k, _)| k.clone()) {
            c.remove(&oldest);
        }
    }
    c.insert(key.to_string(), Instant::now());
}

// Per-provider timeout: one hanging upstream (Anizone has been seen hanging
// 15s+ on specific queries) must not stall the whole server list — the
// negative cache above already guards repeat visits.
const PROVIDER_TIMEOUT: Duration = Duration::from_secs(20);

async fn with_provider_timeout<F, T>(fut: F, label: &str, fallback: T) -> T
where
    F: std::future::Future<Output = Result<T, String>>,
{
    match tokio::time::timeout(PROVIDER_TIMEOUT, fut).await {
        Ok(Ok(v)) => v,
        Ok(Err(e)) => {
            tracing::warn!(
                "[stream] {} failed: {}",
                label,
                e.chars().take(200).collect::<String>()
            );
            fallback
        }
        Err(_) => {
            tracing::warn!("[stream] {} timed out after 10000ms", label);
            fallback
        }
    }
}

fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0).unwrap_or(true),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

struct Resolved {
    name: String,
    english_name: Option<String>,
}

async fn resolve_show_name(
    client: &reqwest::Client,
    id: &str,
    fallback_title: Option<&str>,
) -> Result<Resolved, ResolveErr> {
    let mut upstream_err: Option<String> = None;

    if let Some(kitsu_id) = id.strip_prefix("kitsu-") {
        let kitsu = async {
            let res = client
                .get(format!(
                    "https://kitsu.io/api/edge/anime/{}",
                    urlencoding::encode(kitsu_id)
                ))
                .header("Accept", "application/vnd.api+json")
                .timeout(Duration::from_secs(8))
                .send()
                .await
                .ok()?;
            if !res.status().is_success() {
                return None;
            }
            let j = res.json::<Value>().await.ok()?;
            let attrs = &j["data"]["attributes"];
            if attrs.is_null() {
                return None;
            }
            let name = attrs["titles"]["en"]
                .as_str()
                .filter(|s| !s.is_empty())
                .or_else(|| attrs["titles"]["en_jp"].as_str().filter(|s| !s.is_empty()))
                .or_else(|| attrs["canonicalTitle"].as_str().filter(|s| !s.is_empty()))
                .unwrap_or("");
            Some(Resolved {
                name: search_ready(name),
                english_name: attrs["titles"]["en"]
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .map(String::from),
            })
        }
        .await;
        return kitsu
            .or_else(|| {
                fallback_title.map(|f| Resolved {
                    name: search_ready(f),
                    english_name: None,
                })
            })
            .ok_or_else(|| ResolveErr::Upstream("Kitsu lookup failed".into()));
    }

    // AllAnime API may be down — remember that so a failed lookup is not
    // mistaken for a non-existent show.
    match get_show(id).await {
        Ok(show) => {
            return Ok(Resolved {
                name: search_ready(&show.name),
                english_name: show.english_name,
            })
        }
        // Keep the first failure — it names the service that actually broke.
        Err(e) => upstream_err.get_or_insert(e),
    };

    // The id may be a MAL id (e.g. from the airing schedule) or an AniList id
    // rather than an AllAnime hash. Try AniList before giving up so a dead
    // AllAnime mirror doesn't 404 the whole request.
    if !id.is_empty() && id.chars().all(|c| c.is_ascii_digit()) {
        let mut definitive_miss = false;
        for field in ["id", "idMal"] {
            let query = format!(
                "query($id: Int!) {{ Media({}: $id, type: ANIME) {{ title {{ english romaji }} }} }}",
                field
            );
            let j = match anilist_post(
                client,
                &query,
                &json!({ "id": id.parse::<i64>().unwrap_or(0) }),
                Duration::from_secs(8),
            )
            .await
            {
                Ok(j) => j,
                Err(e) => {
                    upstream_err.get_or_insert(e);
                    continue;
                }
            };
            let title = &j["data"]["Media"]["title"];
            let name = title["english"]
                .as_str()
                .filter(|s| !s.is_empty())
                .or_else(|| title["romaji"].as_str().filter(|s| !s.is_empty()));
            if let Some(name) = name {
                return Ok(Resolved {
                    name: search_ready(name),
                    english_name: title["english"]
                        .as_str()
                        .filter(|s| !s.is_empty())
                        .map(String::from),
                });
            }
            definitive_miss = true;
        }
        if definitive_miss {
            return Err(ResolveErr::NotFound);
        }
    }

    if let Some(f) = fallback_title {
        return Ok(Resolved {
            name: search_ready(f),
            english_name: None,
        });
    }

    match upstream_err {
        Some(e) => Err(ResolveErr::Upstream(e)),
        None => Err(ResolveErr::NotFound),
    }
}

enum ResolveErr {
    NotFound,
    // An upstream lookup (AllAnime/AniList/Kitsu) failed — retryable, and must
    // not be reported to the user as "anime not found".
    Upstream(String),
    // Sources came back empty — message already carries the sub/dub wording.
    NoSources(String),
}

fn push_source(r: &Value, wants_dub: bool, seen: &mut HashSet<String>, out: &mut Vec<Value>) {
    // Providers that ignore the requested audio variant (Anizone, Animeheaven)
    // would hand back Japanese audio under a DUB request, so drop them there.
    if wants_dub && r["dubCapable"] != Value::Bool(true) {
        return;
    }
    // Anikoto and Aniwatch routinely resolve to the identical Megaplay
    // player — listing both is fake failover (one dies, so does the other).
    // Dedupe on the actual media being served; name/url variants of the
    // same file collapse to the higher-priority server.
    let media_key = r["streamUrl"]
        .as_str()
        .filter(|s| !s.is_empty())
        .or_else(|| r["embedUrl"].as_str().filter(|s| !s.is_empty()))
        .unwrap_or("")
        .to_string();
    if !seen.insert(media_key) {
        return;
    }
    let has_stream = r["streamUrl"]
        .as_str()
        .map(|s| !s.is_empty())
        .unwrap_or(false);
    let mut obj = Map::new();
    obj.insert("sourceName".into(), r["serverName"].clone());
    obj.insert("sourceUrl".into(), r["embedUrl"].clone());
    obj.insert("type".into(), json!("text/html"));
    obj.insert("isEmbed".into(), json!(!has_stream));
    if has_stream {
        obj.insert("streamUrl".into(), r["streamUrl"].clone());
        if r.get("subtitles").map(|v| !v.is_null()).unwrap_or(false) {
            obj.insert("subtitles".into(), r["subtitles"].clone());
        }
    }
    // Providers that already probed their media (Megaplay) carry the marker so
    // the route does not repeat the same three requests.
    if r["healthChecked"] == Value::Bool(true) {
        obj.insert("healthChecked".into(), json!(true));
    }
    if truthy(r.get("intro")) {
        obj.insert("intro".into(), r["intro"].clone());
    }
    if truthy(r.get("outro")) {
        obj.insert("outro".into(), r["outro"].clone());
    }
    if let Some(track) = r["audioTrack"].as_str() {
        obj.insert("audioTrack".into(), json!(track));
    }
    out.push(Value::Object(obj));
}

/// Probe the first media segment of a source before handing it to the player.
///
/// Some Megaplay providers still serve a valid master + variant playlist while
/// their segment host has been blocked by Cloudflare. Without this check the
/// player spends ~30s retrying before moving to another server. Sources we
/// cannot probe (embed links) are kept — they are the last resort.
/// Probe the first media segment of a source before handing it to the player.
///
/// Some Megaplay providers still serve a valid master + variant playlist while
/// their segment host has been blocked by Cloudflare. Without this check the
/// player spends ~30s retrying before moving to another server. Only a source
/// that is *provably* dead is rejected — a flaky connection is kept.
async fn source_is_playable(client: &reqwest::Client, source: &Value) -> bool {
    let health = crate::media_probe::probe_source(client, source).await;
    tracing::debug!(
        source = source["sourceName"].as_str().unwrap_or("?"),
        ?health,
        "source health probe"
    );
    health != crate::media_probe::Health::Dead
}

fn source_media_key(r: &Value) -> String {
    r["streamUrl"]
        .as_str()
        .filter(|s| !s.is_empty())
        .or_else(|| r["embedUrl"].as_str().filter(|s| !s.is_empty()))
        .unwrap_or("")
        .to_string()
}

/// True when the embed points at the dub variant (".../dub").
///
/// The path has to be inspected instead of the raw URL: Megaplay servers carry
/// a CDN selector ("?s=bcdn"), so the URL ends with "?s=bcdn" and a plain
/// string comparison never sees the "/dub" segment.
fn embed_is_dub(embed: &str) -> bool {
    let path = url::Url::parse(embed)
        .map(|u| u.path().to_string())
        .unwrap_or_else(|_| embed.to_string());
    path.trim_end_matches('/').ends_with("/dub")
}

async fn resolve_sources(
    state: &AppState,
    id: &str,
    ep: &str,
    mode: &str,
    fallback_title: Option<&str>,
) -> Result<Vec<Value>, ResolveErr> {
    let started = Instant::now();
    let resolved = resolve_show_name(&state.http, id, fallback_title).await?;
    tracing::info!(
        "[stream] show name resolved in {}ms",
        started.elapsed().as_millis()
    );
    let providers_started = Instant::now();
    // Upstream sites (aniwatch/anikoto) index by English titles, so prefer the
    // English name for searching; fall back to the romaji name when missing.
    let show_name = resolved
        .english_name
        .as_deref()
        .map(search_ready)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| resolved.name.clone());

    // Kenjitsu's providers are sub-only (version param is a no-op) — skip the
    // 3 upstream round-trips entirely on dub requests instead of filtering later.
    let anikoto = with_provider_timeout(
        get_anikoto_embeds(&state.http, &show_name, ep, mode),
        "anikoto",
        Vec::new(),
    );
    let aniwatch = with_provider_timeout(
        get_aniwatch_embed(&state.http, &show_name, ep, mode),
        "aniwatch",
        None,
    );
    let kenjitsu = async {
        if mode == "dub" {
            Vec::new()
        } else {
            with_provider_timeout(
                get_kenjitsu_stream(&state.http, &show_name, ep, mode),
                "kenjitsu",
                Vec::new(),
            )
            .await
        }
    };
    let (anikoto, aniwatch, kenjitsu) = tokio::join!(anikoto, aniwatch, kenjitsu);
    tracing::info!(
        "[stream] providers answered in {}ms (anikoto={}, aniwatch={}, kenjitsu={})",
        providers_started.elapsed().as_millis(),
        anikoto.len(),
        aniwatch.is_some(),
        kenjitsu.len()
    );

    let mut seen_media: HashSet<String> = HashSet::new();
    let mut sources: Vec<Value> = Vec::new();
    let wants_dub = mode == "dub";

    // Some providers label a URL "/dub" but serve the exact same media file as
    // the sub URL (e.g. Overgeared ep 9 on Anikoto). Resolve the sub variants
    // too and drop any "dub" source whose media URL is identical — otherwise
    // the player silently plays Japanese under a DUB selection.
    let (sub_media, sub_sources): (HashSet<String>, Vec<Value>) = if wants_dub {
        let sub_anikoto = with_provider_timeout(
            get_anikoto_embeds(&state.http, &show_name, ep, "sub"),
            "anikoto",
            Vec::new(),
        );
        let sub_aniwatch = with_provider_timeout(
            get_aniwatch_embed(&state.http, &show_name, ep, "sub"),
            "aniwatch",
            None,
        );
        let (sub_anikoto, sub_aniwatch) = tokio::join!(sub_anikoto, sub_aniwatch);
        let sources = sub_anikoto
            .iter()
            .chain(sub_aniwatch.iter())
            .cloned()
            .collect::<Vec<Value>>();
        let media = sources
            .iter()
            .map(source_media_key)
            .filter(|key| !key.is_empty())
            .collect();
        (media, sources)
    } else {
        (HashSet::new(), Vec::new())
    };

    // Sources whose "dub" URL points at the exact same media as the sub URL
    // are skipped entirely below: they play Japanese under a DUB selection.

    // Anikoto first (user preference — its extracted "Vidstream-1" HLS carries
    // the most subtitle tracks and skip windows), Aniwatch second as failover.
    for k in &anikoto {
        let key = source_media_key(k);
        let embed = k["embedUrl"]
            .as_str()
            .unwrap_or("")
            .trim_end_matches('/')
            .to_string();
        if wants_dub && sub_media.contains(&key) {
            // Providers like Anikoto use ONE m3u8 with separate Japanese and
            // English audio renditions for sub/dub. The shared media key is not
            // a fake dub when the embed is explicitly labelled /dub — keep it
            // and tell the player to select the English audio track.
            if embed_is_dub(&embed) {
                let mut tagged = k.clone();
                tagged["audioTrack"] = json!("en");
                push_source(&tagged, wants_dub, &mut seen_media, &mut sources);
            }
            continue;
        }
        push_source(k, wants_dub, &mut seen_media, &mut sources);
    }
    // Aniwatch sometimes lists the SAME dub media id for a run of episodes
    // (The Ramparts of Ice S2 eps 4-9 all point at one file). A real dub file
    // is episode-specific, so if a neighbour resolves to the same media the
    // source is an upstream placeholder and must not be played.
    let aniwatch_placeholder = if wants_dub {
        let mut neighbours: Vec<String> = Vec::new();
        if let Ok(n) = ep.parse::<i64>() {
            if n > 1 {
                neighbours.push((n - 1).to_string());
            }
            neighbours.push((n + 1).to_string());
        }
        let mut shared = false;
        for neighbour in neighbours {
            let other = with_provider_timeout(
                get_aniwatch_embed(&state.http, &show_name, &neighbour, "dub"),
                "aniwatch",
                None,
            )
            .await;
            if let Some(a) = &aniwatch {
                if other.as_ref().map(source_media_key).as_deref()
                    == Some(source_media_key(a).as_str())
                {
                    shared = true;
                    break;
                }
            }
        }
        shared
    } else {
        false
    };
    if let Some(a) = &aniwatch {
        let key = source_media_key(a);
        if wants_dub && sub_media.contains(&key) {
            // same file as the sub variant — not a dub.
        } else if wants_dub && aniwatch_placeholder {
            // same dub file as a neighbouring episode — upstream placeholder.
        } else {
            push_source(a, wants_dub, &mut seen_media, &mut sources);
        }
    }
    for k in &kenjitsu {
        push_source(k, wants_dub, &mut seen_media, &mut sources);
    }
    // No verified dub exists. Offer the sub streams instead, but label them
    // unmistakably — the player shows a "Japanese audio" banner for these.
    if sources.is_empty() && wants_dub {
        for k in &sub_sources {
            let before = sources.len();
            push_source(k, false, &mut seen_media, &mut sources);
            if let Some(s) = sources.get_mut(before) {
                let name = s["sourceName"].as_str().unwrap_or("Sub").to_string();
                s["sourceName"] = json!(format!("{} · Japanese (sub)", name));
                s["note"] = json!("Japanese audio — no verified dub is available for this episode");
            }
        }
    }
    if sources.is_empty() {
        let msg = if wants_dub {
            "No dubbed sources available for this episode."
        } else {
            "No sources found"
        };
        return Err(ResolveErr::NoSources(msg.to_string()));
    }

    // Drop sources whose media is actually unreachable. A blocked Megaplay
    // segment host otherwise makes the player retry for ~30s before failing
    // over. If every source fails the probe, keep them all — an empty list is
    // worse than letting the player try.
    let checks = futures::future::join_all(sources.iter().map(|s| async {
        if s["healthChecked"] == Value::Bool(true) {
            true
        } else {
            source_is_playable(&state.http, s).await
        }
    }))
    .await;
    let healthy: Vec<Value> = sources
        .iter()
        .zip(checks)
        .filter_map(|(s, ok)| ok.then_some(s.clone()))
        .collect();
    if !healthy.is_empty() {
        sources = healthy;
    }
    Ok(sources)
}

#[axum::debug_handler]
pub async fn handler(State(state): State<AppState>, Query(q): Query<Q>) -> Response {
    let id = q.id.unwrap_or_default();
    let ep_raw = q.ep.unwrap_or_default();
    let mode_raw = q.mode.unwrap_or_else(|| "sub".to_string()).to_lowercase();
    let fallback_title = q.title.filter(|t| !t.is_empty());

    if id.is_empty() || ep_raw.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "id and ep required"})),
        )
            .into_response();
    }
    // id reaches downstream fetch URLs (kitsu path segment) — same shape gate as
    // /api/episodes so garbage ids can't be interpolated into request paths.
    if !RE_ID.is_match(&id) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "invalid id"})),
        )
            .into_response();
    }
    // Validate before any provider call: ep lands inside an attribute selector
    // downstream, and an arbitrary mode string would silently disable the
    // sub/dub filter (mode === "dub" would be false for "DUB").
    if !RE_EP.is_match(&ep_raw) {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "ep must be a number"})),
        )
            .into_response();
    }
    if mode_raw != "sub" && mode_raw != "dub" {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({"error": "mode must be sub or dub"})),
        )
            .into_response();
    }
    let ep = ep_raw;
    let mode = mode_raw;

    let fail_key = stream_cache_key(&id, &ep, &mode);
    // The user's Retry must actually re-run the providers, not replay the
    // negative cache that got it here.
    let is_retry = q
        .retry
        .as_deref()
        .map(|s| s.trim().parse::<f64>().map(|n| n >= 1.0).unwrap_or(false))
        .unwrap_or(false);
    if !is_retry {
        let mut cache = FAIL_CACHE.lock().unwrap_or_else(|p| p.into_inner());
        if let Some(&failed_at) = cache.get(&fail_key) {
            if failed_at.elapsed() < FAIL_TTL {
                drop(cache);
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({"error": "No sources found"})),
                )
                    .into_response();
            }
            cache.remove(&fail_key);
        }
        // A recently resolved list is reused as-is — Retry bypasses it so the
        // user can always force a fresh scrape.
        if let Some(sources) = stream_cache_get(&fail_key) {
            tracing::debug!("[stream] cache hit for {}", fail_key);
            return Json(json!({"sourceUrls": sources})).into_response();
        }
    }

    let started = Instant::now();
    match resolve_sources(&state, &id, &ep, &mode, fallback_title.as_deref()).await {
        Ok(sources) => {
            tracing::info!(
                "[stream] resolved {} source(s) for {} in {}ms",
                sources.len(),
                fail_key,
                started.elapsed().as_millis()
            );
            if !is_retry {
                stream_cache_set(&fail_key, &sources);
            }
            Json(json!({"sourceUrls": sources})).into_response()
        }
        Err(ResolveErr::NotFound) => (
            StatusCode::NOT_FOUND,
            Json(json!({"error": "Anime not found"})),
        )
            .into_response(),
        Err(ResolveErr::Upstream(e)) => (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(json!({ "error": format!("Anime lookup temporarily unavailable ({e})") })),
        )
            .into_response(),
        Err(ResolveErr::NoSources(msg)) => {
            note_failure(&fail_key);
            (StatusCode::BAD_GATEWAY, Json(json!({ "error": msg }))).into_response()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embed_dub_detection_uses_the_url_path() {
        assert!(embed_is_dub("https://player.test/watch/dub"));
        assert!(embed_is_dub("https://player.test/watch/dub/?s=bcdn"));
        assert!(embed_is_dub("https://player.test/watch/dub/"));
    }

    #[test]
    fn embed_dub_detection_ignores_query_text() {
        assert!(!embed_is_dub("https://player.test/watch?audio=dub"));
        assert!(!embed_is_dub("https://player.test/watch/sub?s=dub"));
    }

    #[test]
    fn embed_dub_detection_handles_malformed_urls() {
        assert!(embed_is_dub("https://player.test/dub"));
        assert!(embed_is_dub("not a url/dub"));
        assert!(!embed_is_dub("not a url/sub"));
    }

    #[test]
    fn source_cache_key_contains_all_dimensions() {
        assert_eq!(stream_cache_key("abc", "2", "dub"), "abc|2|dub");
        assert_ne!(
            stream_cache_key("abc", "2", "sub"),
            stream_cache_key("abc", "2", "dub")
        );
    }

    #[test]
    fn source_media_key_prefers_the_stream_url() {
        let source = json!({"streamUrl": "stream", "embedUrl": "embed"});
        assert_eq!(source_media_key(&source), "stream");
    }

    #[test]
    fn source_media_key_falls_back_to_the_embed_url() {
        let source = json!({"streamUrl": "", "embedUrl": "embed"});
        assert_eq!(source_media_key(&source), "embed");
    }

    #[test]
    fn source_media_key_is_empty_without_urls() {
        assert_eq!(source_media_key(&json!({})), "");
    }

    #[test]
    fn dub_sources_must_be_explicitly_dub_capable() {
        let source = json!({
            "serverName": "Server",
            "embedUrl": "embed",
            "streamUrl": "stream",
            "dubCapable": false
        });
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        push_source(&source, true, &mut seen, &mut out);
        assert!(out.is_empty());
    }

    #[test]
    fn dub_capable_sources_are_included() {
        let source = json!({
            "serverName": "Server",
            "embedUrl": "embed",
            "streamUrl": "stream",
            "dubCapable": true
        });
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        push_source(&source, true, &mut seen, &mut out);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["sourceName"], "Server");
    }

    #[test]
    fn duplicate_media_is_removed_keeping_the_first_source() {
        let first = json!({"serverName": "First", "embedUrl": "embed", "streamUrl": "same"});
        let second = json!({"serverName": "Second", "embedUrl": "other", "streamUrl": "same"});
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        push_source(&first, false, &mut seen, &mut out);
        push_source(&second, false, &mut seen, &mut out);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0]["sourceName"], "First");
    }

    #[test]
    fn source_order_is_preserved() {
        let first = json!({"serverName": "First", "streamUrl": "one"});
        let second = json!({"serverName": "Second", "streamUrl": "two"});
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        push_source(&first, false, &mut seen, &mut out);
        push_source(&second, false, &mut seen, &mut out);
        assert_eq!(out[0]["sourceName"], "First");
        assert_eq!(out[1]["sourceName"], "Second");
    }

    #[test]
    fn embed_sources_are_marked_as_embeds() {
        let source = json!({"serverName": "Server", "embedUrl": "embed"});
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        push_source(&source, false, &mut seen, &mut out);
        assert_eq!(out[0]["isEmbed"], true);
        assert!(out[0].get("streamUrl").is_none());
    }

    #[test]
    fn stream_sources_are_not_marked_as_embeds() {
        let source = json!({"serverName": "Server", "streamUrl": "stream"});
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        push_source(&source, false, &mut seen, &mut out);
        assert_eq!(out[0]["isEmbed"], false);
    }

    #[test]
    fn source_metadata_is_copied_when_present() {
        let source = json!({
            "serverName": "Server",
            "streamUrl": "stream",
            "healthChecked": true,
            "intro": 1,
            "outro": 2,
            "audioTrack": "en",
            "subtitles": [{"label": "English"}]
        });
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        push_source(&source, false, &mut seen, &mut out);
        assert_eq!(out[0]["healthChecked"], true);
        assert_eq!(out[0]["intro"], 1);
        assert_eq!(out[0]["outro"], 2);
        assert_eq!(out[0]["audioTrack"], "en");
        assert_eq!(out[0]["subtitles"][0]["label"], "English");
    }

    #[test]
    fn truthy_handles_supported_json_values() {
        assert!(!truthy(None));
        assert!(!truthy(Some(&Value::Null)));
        assert!(truthy(Some(&json!(true))));
        assert!(truthy(Some(&json!(1))));
        assert!(!truthy(Some(&json!(0))));
        assert!(truthy(Some(&json!("text"))));
    }

    #[test]
    fn id_validation_accepts_provider_ids() {
        assert!(RE_ID.is_match("abc-123"));
        assert!(RE_ID.is_match("kitsu-abc"));
        assert!(!RE_ID.is_match("abc/123"));
        assert!(!RE_ID.is_match(""));
    }

    #[test]
    fn episode_validation_accepts_numbers_only() {
        assert!(RE_EP.is_match("12"));
        assert!(RE_EP.is_match("12.5"));
        assert!(!RE_EP.is_match("12.345"));
        assert!(!RE_EP.is_match("episode-12"));
    }
}
