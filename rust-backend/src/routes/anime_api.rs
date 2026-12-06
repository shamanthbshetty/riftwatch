// Anime discovery JSON routes (ports of src/app/api/{health,jikan-anime,
// relations,titles,schedule,search,spotlight,trending,popular,top-rated,
// random}/route.ts). Owned by the anime migration. Shapes must match TS.

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use chrono::{Datelike, FixedOffset, SecondsFormat, TimeZone, Timelike, Utc};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::allanime_client;
use crate::anilist;
use crate::config;
use crate::title_score;
use crate::tmdb;
use crate::AppState;

const DAYS: [&str; 7] = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
];

// JST = UTC+9 fixed — component formatTimeJST expects it regardless of host TZ.
static JST: LazyLock<FixedOffset> = LazyLock::new(|| FixedOffset::east_opt(9 * 3600).unwrap());

// TS String(e) on an Error yields "Error: <message>".
fn err_502(msg: &str) -> axum::response::Response {
    (
        StatusCode::BAD_GATEWAY,
        Json(json!({ "error": format!("Error: {}", msg) })),
    )
        .into_response()
}

// ── /api/health ──

const CHROME_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

struct Probe {
    ok: bool,
    status: Value,
    latency_ms: u64,
}

async fn probe(client: &reqwest::Client, url: &str) -> Probe {
    let start = Instant::now();
    match client
        .get(url)
        .header("User-Agent", CHROME_UA)
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        // Any HTTP response (even 404/403) proves DNS + TCP + TLS work — only
        // 5xx / network throws count as down.
        Ok(res) => Probe {
            ok: res.status().as_u16() < 500,
            status: json!(res.status().as_u16()),
            latency_ms: start.elapsed().as_millis() as u64,
        },
        Err(e) => Probe {
            ok: false,
            status: json!(e.to_string().chars().take(80).collect::<String>()),
            latency_ms: start.elapsed().as_millis() as u64,
        },
    }
}

async fn probe_group(
    client: &reqwest::Client,
    bases: &[String],
    suffix: &str,
) -> Vec<(String, Probe)> {
    let futs = bases.iter().map(|b| {
        let url = format!("{}{}", b, suffix);
        async move { (b.clone(), probe(client, &url).await) }
    });
    futures::future::join_all(futs).await
}

fn probe_obj(probes: Vec<(String, Probe)>) -> Value {
    let mut m = Map::new();
    for (k, p) in probes {
        m.insert(
            k,
            json!({ "ok": p.ok, "status": p.status, "latencyMs": p.latency_ms }),
        );
    }
    Value::Object(m)
}

fn any_down(probes: &[(String, Probe)]) -> bool {
    probes.iter().all(|(_, p)| !p.ok)
}

pub async fn health(State(state): State<AppState>) -> impl IntoResponse {
    let aniwatch_bases = config::env_list("ANIWATCH_BASES", &["https://aniwatch.co.at"]);
    let anikoto_raw = config::env_list(
        "ANIKOTO_MIRRORS",
        &[
            "https://anikoto.cz",
            "https://anikototv.to",
            "https://anikoto.me",
            "https://anikoto.net",
        ],
    );
    let anikoto_hosts: Vec<String> = anikoto_raw
        .iter()
        .filter_map(|e| e.split('|').next())
        .map(|h| h.trim().to_string())
        .filter(|h| !h.is_empty())
        .collect();
    let kb_default = config::env_str("KENJITSU_BASE", "https://kenjitsu.vercel.app");
    let kenjitsu_bases = config::env_list("KENJITSU_BASES", &[kb_default.as_str()]);
    let backend = config::env_str("ALLANIME_BACKEND", "mkissa.net");
    let backend = backend
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://");
    let allanime_url = format!("https://api.{}/api", backend);
    let vidsrc_domains = config::env_list(
        "VIDSRC_DOMAINS",
        &[
            "https://vidsrc.sh",
            "https://vidsrc2.ru",
            "https://vidsrc.ir",
            "https://vsembed.su",
        ],
    );

    let (aniwatch, anikoto, kenjitsu, allanime, vidsrc) = tokio::join!(
        probe_group(&state.http_safe, &aniwatch_bases, "/"),
        probe_group(&state.http_safe, &anikoto_hosts, "/"),
        probe_group(
            &state.http_safe,
            &kenjitsu_bases,
            "/api/anizone/anime/search?q=naruto"
        ),
        probe(&state.http_safe, &allanime_url),
        probe_group(&state.http_safe, &vidsrc_domains, "/"),
    );

    let ok = !any_down(&aniwatch) || !any_down(&anikoto) || !any_down(&kenjitsu);
    Json(json!({
        "ok": ok,
        "ts": Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
        "upstreams": {
            "aniwatch": probe_obj(aniwatch),
            "anikoto": probe_obj(anikoto),
            "kenjitsu": probe_obj(kenjitsu),
            "allanime": json!({ "ok": allanime.ok, "status": allanime.status, "latencyMs": allanime.latency_ms }),
            "vidsrc": probe_obj(vidsrc),
        },
        "hint": "A group counts as down only when EVERY domain in it fails. If one domain is down, override via ANIWATCH_BASES / ANIKOTO_MIRRORS / KENJITSU_BASES / ALLANIME_BACKEND / VIDSRC_DOMAINS (see .env.example) and restart.",
    }))
}

// ── /api/jikan-anime ──

#[derive(Deserialize)]
pub struct MalQ {
    #[serde(rename = "malId")]
    pub mal_id: Option<String>,
}

pub async fn jikan_anime(
    State(state): State<AppState>,
    Query(q): Query<MalQ>,
) -> impl IntoResponse {
    let mal_id = match q.mal_id {
        Some(v) if !v.is_empty() => v,
        _ => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "malId required" })),
            )
                .into_response()
        }
    };
    match anilist::get_anime_schedule(&state.http, &mal_id).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/anime/ep-date ──
#[derive(Deserialize)]
pub struct EpDateQ {
    #[serde(rename = "malId")]
    pub mal_id: Option<String>,
    pub ep: Option<String>,
}

/// `{ "airDate": "2026-11-14" }` — the UTC calendar date an episode airs, or
/// `{}` when AniList has no schedule for it. Called only when a notification
/// is created; never on the poll itself, so it cannot burn the rate limit.
pub async fn ep_date(State(state): State<AppState>, Query(q): Query<EpDateQ>) -> impl IntoResponse {
    let mal_id = q.mal_id.unwrap_or_default();
    let ep: i64 = q.ep.as_deref().and_then(|v| v.parse().ok()).unwrap_or(0);
    if mal_id.trim().is_empty() || ep <= 0 {
        return Json(json!({})).into_response();
    }
    match anilist::episode_airing_at(&state.http, mal_id.trim(), ep).await {
        Ok(Some(ts)) => {
            let date = Utc
                .timestamp_opt(ts, 0)
                .single()
                .map(|d| d.format("%Y-%m-%d").to_string())
                .unwrap_or_default();
            if date.is_empty() {
                Json(json!({})).into_response()
            } else {
                Json(json!({ "airDate": date })).into_response()
            }
        }
        Ok(None) | Err(_) => Json(json!({})).into_response(),
    }
}

// ── /api/relations ──

#[derive(Deserialize)]
pub struct RelQ {
    pub id: Option<String>,
    #[serde(rename = "malId")]
    pub mal_id: Option<String>,
}

// /^\d+$/ then Number() — matches the TS route's id parsing.
fn parse_id(s: &Option<String>) -> Option<u64> {
    s.as_deref()
        .filter(|v| !v.is_empty() && v.chars().all(|c| c.is_ascii_digit()))
        .and_then(|v| v.parse().ok())
}

pub async fn relations(State(state): State<AppState>, Query(q): Query<RelQ>) -> impl IntoResponse {
    let id = parse_id(&q.id);
    let mal_id = parse_id(&q.mal_id);
    let provided = |v: Option<u64>| matches!(v, Some(x) if x > 0);
    if !provided(id) && !provided(mal_id) {
        return Json(json!({ "relations": [] })).into_response();
    }
    let rels = anilist::get_ani_relations(&state.http, id, mal_id)
        .await
        .unwrap_or_default();
    Json(json!({ "relations": rels })).into_response()
}

// ── /api/anime/trailer ──
#[derive(Deserialize)]
pub struct TrailerQ {
    pub id: Option<String>,
    #[serde(rename = "malId")]
    pub mal_id: Option<String>,
    pub title: Option<String>,
}

pub async fn trailer(
    State(state): State<AppState>,
    Query(q): Query<TrailerQ>,
) -> impl IntoResponse {
    let id = parse_id(&q.id);
    let mal_id = parse_id(&q.mal_id);
    let title = q.title.as_deref().map(str::trim).filter(|t| !t.is_empty());
    match anilist::get_ani_trailer(&state.http, id, mal_id, title).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("Error: {e}") })),
        )
            .into_response(),
    }
}

// ── /api/anime/recommendations ──
pub async fn recommendations(
    State(state): State<AppState>,
    Query(q): Query<RelQ>,
) -> impl IntoResponse {
    let id = parse_id(&q.id);
    let mal_id = parse_id(&q.mal_id);
    match anilist::get_ani_recommendations(&state.http, id, mal_id).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(json!({ "error": format!("Error: {e}") })),
        )
            .into_response(),
    }
}

// ── /api/titles ──

#[derive(Deserialize)]
pub struct TitlesQ {
    #[serde(rename = "malId")]
    pub mal_id: Option<String>,
    pub title: Option<String>,
}

pub async fn titles(State(state): State<AppState>, Query(q): Query<TitlesQ>) -> impl IntoResponse {
    let mal_id = q.mal_id.as_deref().filter(|v| !v.is_empty());
    let title = q.title.as_deref().filter(|v| !v.is_empty());
    if mal_id.is_none() && title.is_none() {
        return (
            StatusCode::BAD_REQUEST,
            Json(json!({ "error": "malId or title required" })),
        )
            .into_response();
    }
    match anilist::get_episode_titles(&state.http, mal_id.unwrap_or(""), title).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/schedule ──

#[derive(Deserialize)]
pub struct SchedQ {
    pub page: Option<String>,
}

// The complete AniList weekly window, cached 30 min. A last-good copy is kept
// past expiry so a transient AniList failure serves the full previous week
// instead of the sparse Kitsu fallback (which only ever had a few entries).
type AiringCache = LazyLock<Mutex<Option<(Instant, Vec<Value>)>>>;

static SCHEDULE_CACHE: AiringCache = LazyLock::new(|| Mutex::new(None));
const SCHEDULE_TTL: Duration = Duration::from_secs(30 * 60);
const SCHEDULE_MAX_STALE: Duration = Duration::from_secs(6 * 60 * 60);

fn format_jst(ts: i64) -> String {
    let dt = chrono::DateTime::from_timestamp(ts, 0)
        .unwrap_or_else(|| chrono::DateTime::from_timestamp(0, 0).unwrap())
        .with_timezone(&*JST);
    format!("{:02}:{:02}", dt.hour(), dt.minute())
}

// JST day-of-week, mon..sun. Times are rendered in JST and the UI highlights
// "today" in JST too — bucketing by UTC pushed anything airing 00:00–08:59 JST
// into the previous day's tab, leaving that tab with a single card.
fn day_index(ts: i64) -> usize {
    chrono::DateTime::from_timestamp(ts, 0)
        .map(|d| d.with_timezone(&*JST).weekday().num_days_from_monday() as usize)
        .unwrap_or(0)
}

fn score_or_null(v: &Value) -> Value {
    match v.as_f64() {
        Some(x) => json!(x.round() / 10.0),
        None => Value::Null,
    }
}

fn sort_entries(entries: &mut [Value]) {
    entries.sort_by(|a, b| {
        let sa = a["score"].as_f64().unwrap_or(0.0);
        let sb = b["score"].as_f64().unwrap_or(0.0);
        sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
    });
}

/// Serves the last good window when AniList fails so a brief 429 never blanks
/// the rails. Each window gets its own cache so the 14-day upcoming view does
/// not overwrite the weekly schedule's copy.
async fn cached_airing_window(
    state: &AppState,
    cache: &'static AiringCache,
    days_before: i64,
    days_after: i64,
) -> Result<Vec<Value>, String> {
    let cached: Option<(Duration, Vec<Value>)> = {
        let guard = cache.lock().unwrap();
        guard.as_ref().map(|(ts, v)| (ts.elapsed(), v.clone()))
    };
    match cached {
        Some((age, s)) if age < SCHEDULE_TTL => Ok(s),
        Some((age, s)) => {
            let now = Utc::now().timestamp();
            match anilist::fetch_airing_schedules(
                &state.http,
                now - days_before * 86400,
                now + days_after * 86400,
            )
            .await
            {
                Ok(fresh) => {
                    *cache.lock().unwrap() = Some((Instant::now(), fresh.clone()));
                    Ok(fresh)
                }
                Err(_) if age < SCHEDULE_MAX_STALE => Ok(s),
                Err(e) => Err(e),
            }
        }
        None => {
            let now = Utc::now().timestamp();
            let fresh = anilist::fetch_airing_schedules(
                &state.http,
                now - days_before * 86400,
                now + days_after * 86400,
            )
            .await?;
            *cache.lock().unwrap() = Some((Instant::now(), fresh.clone()));
            Ok(fresh)
        }
    }
}

/// Weekly window used by the schedule rail and the recent-episodes rail.
async fn airing_schedules(state: &AppState) -> Result<Vec<Value>, String> {
    cached_airing_window(state, &SCHEDULE_CACHE, 4, 4).await
}

/// A two-week forward window for the "Upcoming Anime" rail.
static UPCOMING_CACHE: AiringCache = LazyLock::new(|| Mutex::new(None));
async fn upcoming_schedules(state: &AppState) -> Result<Vec<Value>, String> {
    let mut rows = cached_airing_window(state, &UPCOMING_CACHE, 0, 14).await?;
    let now = Utc::now();
    let start = (now + chrono::Duration::days(1))
        .format("%Y%m%d")
        .to_string()
        .parse::<i64>()
        .unwrap_or(0);
    let end = (now + chrono::Duration::days(14))
        .format("%Y%m%d")
        .to_string()
        .parse::<i64>()
        .unwrap_or(0);
    if start > 0 && end > 0 {
        for m in anilist::upcoming_media(&state.http, start, end).await {
            let (y, mo, d) = (
                m["startDate"]["year"].as_i64().unwrap_or(0),
                m["startDate"]["month"].as_u64().unwrap_or(0) as u32,
                m["startDate"]["day"].as_u64().unwrap_or(0) as u32,
            );
            if y <= 0 || mo == 0 || d == 0 {
                continue;
            }
            let ts = Utc
                .with_ymd_and_hms(y as i32, mo, d, 9, 0, 0)
                .single()
                .map(|dt| dt.timestamp())
                .unwrap_or_else(|| now.timestamp() + 3600);
            rows.push(json!({
                "airingAt": ts.max(now.timestamp() + 60),
                "episode": 1,
                "media": {
                    "idMal": m["idMal"],
                    "title": m["title"],
                    "coverImage": m["coverImage"],
                    "averageScore": m["averageScore"],
                    "genres": m["genres"],
                },
            }));
        }
    }
    Ok(rows)
}

fn parse_schedule_page(raw: Option<&str>) -> u64 {
    raw.unwrap_or("1")
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v >= 1.0)
        .map(|v| v.floor() as u64)
        .unwrap_or(1)
}

pub async fn schedule(State(state): State<AppState>, Query(q): Query<SchedQ>) -> impl IntoResponse {
    // Number("abc") is NaN → page 1 for anything malformed.
    let page = parse_schedule_page(q.page.as_deref());

    let schedules = match airing_schedules(&state).await {
        Ok(s) => s,
        Err(e) => return err_502(&format!("airing schedule unavailable: {}", e)),
    };

    if schedules.is_empty() {
        return err_502("airing schedule unavailable (AniList returned no airings)");
    }

    let mut grouped: Vec<Vec<Value>> = vec![Vec::new(); 7];
    // The ±4d window contains the same weekday twice. Without deduping, a
    // show's two airings eat two of the 15 page-1 slots and push other titles
    // off the tab entirely. AniList returns nodes in TIME order, so replacing
    // an existing key keeps the newer (upcoming) airing.
    let mut index: Vec<HashMap<String, usize>> = (0..7).map(|_| HashMap::new()).collect();
    for s in &schedules {
        let ts = s["airingAt"].as_i64().unwrap_or(0);
        let media = &s["media"];
        let title = media["title"]["english"]
            .as_str()
            .filter(|t| !t.is_empty())
            .or_else(|| media["title"]["romaji"].as_str())
            .unwrap_or("");
        let mal_id = media["idMal"].as_i64().unwrap_or(0);
        let key = if mal_id > 0 {
            format!("mal:{}", mal_id)
        } else {
            format!("title:{}", title)
        };
        let idx = day_index(ts);
        let entry = json!({
            "title": title,
            "time": format_jst(ts),
            "malId": mal_id,
            "thumbnail": media["coverImage"]["large"].as_str().unwrap_or(""),
            "score": score_or_null(&media["averageScore"]),
            "genres": media["genres"].as_array().cloned().unwrap_or_default(),
        });
        match index[idx].get(&key) {
            Some(&pos) => grouped[idx][pos] = entry,
            None => {
                index[idx].insert(key, grouped[idx].len());
                grouped[idx].push(entry);
            }
        }
    }

    // Cap pagination: 10 pages x 15 = 150 entries per day is far beyond any
    // real day, and unbounded page values were only ever an abuse vector.
    let limit = page.saturating_mul(15).min(150) as usize;
    let mut result = Map::new();
    for (i, day) in DAYS.iter().enumerate() {
        let mut entries = std::mem::take(&mut grouped[i]);
        sort_entries(&mut entries);
        let total = entries.len();
        entries.truncate(limit);
        result.insert(
            day.to_string(),
            json!({ "entries": entries, "hasMore": total > limit }),
        );
    }
    Json(Value::Object(result)).into_response()
}

// ── /api/az ── (alphabetical catalogue; AniList prefix search + local filter)

#[derive(Deserialize)]
pub struct AzQ {
    pub letter: Option<String>,
    pub page: Option<String>,
}

fn normalize_az_letter(raw: Option<&str>) -> String {
    match raw.unwrap_or("A") {
        "other" => "#".to_string(),
        "0-9" => "0".to_string(),
        s if s.len() == 1 && s.chars().all(|c| c.is_ascii_alphabetic()) => s.to_ascii_uppercase(),
        _ => "A".to_string(),
    }
}

pub async fn az_list(State(state): State<AppState>, Query(q): Query<AzQ>) -> impl IntoResponse {
    let letter = normalize_az_letter(q.letter.as_deref());
    let page = q
        .page
        .as_deref()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1)
        .clamp(1, 100);

    // Jikan's letter filter is unreachable from some networks; AniList's
    // full-text search plus a local starts-with check gives the same list.
    let search = if letter.len() == 1 && letter.chars().all(|c| c.is_ascii_alphabetic()) {
        letter.clone()
    } else {
        String::new()
    };
    let query = "query($search: String, $page: Int) { Page(page: $page, perPage: 50) { pageInfo { hasNextPage } media(search: $search, type: ANIME, isAdult: false, sort: SEARCH_MATCH) { id idMal title { romaji english } coverImage { large } averageScore status genres episodes } } }";

    let starts_with_letter = |title: &str| {
        let first = title.trim_start().chars().next().unwrap_or(' ');
        match letter.as_str() {
            "#" => !first.is_ascii_alphabetic(),
            "0" => first.is_ascii_digit(),
            _ => first.to_ascii_uppercase() == letter.chars().next().unwrap_or(' '),
        }
    };

    let mut items: Vec<Value> = Vec::new();
    let mut seen = HashSet::new();
    let mut has_next = false;
    // AniList's fuzzy search returns many non-prefix hits, so scan four pages
    // per UI page to fill a grid of 24 actual matches.
    for ap in (0..4).map(|i| (page - 1) * 4 + 1 + i) {
        let j = match anilist::anilist_post(
            &state.http,
            query,
            &json!({ "search": search, "page": ap }),
            Duration::from_secs(10),
        )
        .await
        {
            Ok(j) => j,
            Err(e) => return err_502(&format!("AniList {}", e)),
        };
        has_next = j["data"]["Page"]["pageInfo"]["hasNextPage"]
            .as_bool()
            .unwrap_or(false);
        let media = j["data"]["Page"]["media"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        for m in media {
            let english = m["title"]["english"].as_str().filter(|s| !s.is_empty());
            let title = english
                .or_else(|| m["title"]["romaji"].as_str())
                .unwrap_or("");
            if !starts_with_letter(title) {
                continue;
            }
            let mal = m["idMal"].as_i64().unwrap_or(0);
            let id = if mal > 0 {
                format!("mal-{}", mal)
            } else {
                m["id"].to_string()
            };
            if !seen.insert(id.clone()) {
                continue;
            }
            items.push(json!({
                "_id": id,
                "name": title,
                "englishName": english,
                "thumbnail": m["coverImage"]["large"].as_str().unwrap_or(""),
                "score": m["averageScore"].as_f64().map(|x| x / 10.0),
                "status": m["status"],
                "genres": m["genres"].as_array().cloned().unwrap_or_default(),
                "availableEpisodes": { "sub": m["episodes"].as_i64().unwrap_or(0), "dub": 0 },
            }));
            if items.len() >= 24 {
                break;
            }
        }
        if items.len() >= 24 {
            break;
        }
    }
    let has_more = items.len() >= 24 && has_next;
    Json(json!({ "items": items, "hasMore": has_more, "page": page })).into_response()
}

// ── /api/anime/airing ── (recent + upcoming episode rails)

#[derive(Deserialize)]
pub struct AiringRailQ {
    pub kind: Option<String>,
}

pub async fn airing_rail(
    State(state): State<AppState>,
    Query(q): Query<AiringRailQ>,
) -> impl IntoResponse {
    let upcoming = q.kind.as_deref() == Some("upcoming");
    let schedules = match if upcoming {
        upcoming_schedules(&state).await
    } else {
        airing_schedules(&state).await
    } {
        Ok(s) => s,
        Err(e) => return err_502(&format!("airing schedule unavailable: {}", e)),
    };
    let now = Utc::now().timestamp();

    let mut rows: Vec<(i64, &Value)> = schedules
        .iter()
        .map(|s| (s["airingAt"].as_i64().unwrap_or(0), s))
        // Upcoming = new series only: future premiere episodes, excluding
        // shows that are already airing (episode 2+).
        .filter(|(ts, s)| {
            if upcoming {
                *ts >= now && s["episode"].as_i64().unwrap_or(1) <= 1
            } else {
                *ts <= now
            }
        })
        .collect();
    rows.sort_by(|a, b| {
        if upcoming {
            a.0.cmp(&b.0)
        } else {
            b.0.cmp(&a.0)
        }
    });

    let mut seen = HashSet::new();
    let mut out: Vec<Value> = Vec::new();
    for (ts, s) in rows {
        let media = &s["media"];
        let mal_id = media["idMal"].as_i64().unwrap_or(0);
        if mal_id <= 0 || !seen.insert(mal_id) {
            continue;
        }
        let english = media["title"]["english"].as_str().filter(|t| !t.is_empty());
        let title = english
            .or_else(|| media["title"]["romaji"].as_str())
            .unwrap_or("");
        out.push(json!({
            "_id": mal_id.to_string(),
            "name": title,
            "englishName": english,
            "romajiName": media["title"]["romaji"].as_str().unwrap_or(""),
            "thumbnail": media["coverImage"]["large"].as_str().unwrap_or(""),
            "score": score_or_null(&media["averageScore"]),
            "episode": s["episode"].as_i64().unwrap_or(0),
            "airingAt": ts,
        }));
        if out.len() >= 20 {
            break;
        }
    }
    Json(json!(out)).into_response()
}

// ── /api/browse ──

#[derive(Deserialize)]
pub struct BrowseQ {
    pub genres: Option<String>,
    pub season: Option<String>,
    pub year: Option<String>,
    pub format: Option<String>,
    pub status: Option<String>,
    pub source: Option<String>,
    pub rating: Option<String>,
    #[serde(rename = "minEpisodes")]
    pub min_episodes: Option<String>,
    #[serde(rename = "maxEpisodes")]
    pub max_episodes: Option<String>,
    pub sort: Option<String>,
    pub page: Option<String>,
    pub q: Option<String>,
}

fn csv(value: Option<String>) -> Vec<Value> {
    value
        .unwrap_or_default()
        .split(',')
        .map(|s| json!(s.trim()))
        .filter(|v| !v.as_str().unwrap_or("").is_empty())
        .take(50)
        .collect()
}

pub async fn browse(State(state): State<AppState>, Query(q): Query<BrowseQ>) -> impl IntoResponse {
    let page = q
        .page
        .as_deref()
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(1)
        .clamp(1, 100);

    let mut filters = Map::new();
    if let Some(term) = q.q.filter(|s| !s.trim().is_empty()) {
        filters.insert("search".into(), json!(term));
    }
    filters.insert("genres".into(), json!(csv(q.genres)));
    filters.insert("formats".into(), json!(csv(q.format)));
    filters.insert("sources".into(), json!(csv(q.source)));
    if let Some(v) = q.season {
        filters.insert("season".into(), json!(v));
    }
    if let Some(v) = q.year.and_then(|s| s.parse::<i64>().ok()) {
        filters.insert("seasonYear".into(), json!(v));
    }
    if let Some(v) = q.status {
        filters.insert("status".into(), json!(v));
    }
    if let Some(v) = q
        .rating
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|v| (0..=10).contains(v))
    {
        filters.insert("scoreMin".into(), json!(v * 10));
    }
    if let Some(v) = q
        .min_episodes
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|v| *v >= 0)
    {
        filters.insert("episodesMin".into(), json!(v));
    }
    if let Some(v) = q
        .max_episodes
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|v| *v >= 0)
    {
        filters.insert("episodesMax".into(), json!(v));
    }
    if let Some(v) = q.sort {
        filters.insert("sort".into(), json!(v));
    }

    match anilist::browse_anime(&state.http, &Value::Object(filters), page).await {
        Ok((items, has_more)) => {
            Json(json!({ "items": items, "hasMore": has_more, "page": page })).into_response()
        }
        Err(e) => err_502(&e),
    }
}

// ── /api/search ──

#[derive(Deserialize)]
pub struct SearchQ {
    pub q: Option<String>,
}

pub async fn search(State(state): State<AppState>, Query(q): Query<SearchQ>) -> impl IntoResponse {
    let q = match q.q {
        Some(v) if !v.is_empty() => v,
        _ => {
            return (
                StatusCode::BAD_REQUEST,
                Json(json!({ "error": "q required" })),
            )
                .into_response()
        }
    };

    // allanime first (its rows carry episodes); AniList fills the gaps —
    // upcoming shows and finished titles allanime never catalogued.
    let (aa, al) = tokio::join!(
        allanime_client::search_anime(&q),
        anilist::search_ani_list(&state.http, &q),
    );
    if let (Err(aa_err), Err(_)) = (&aa, &al) {
        return err_502(aa_err);
    }
    // Listings only show what's released — NOT_YET_RELEASED rows are dropped
    // here; the Schedule section is where upcoming titles still appear.
    let not_released = |r: &Value| r["status"].as_str() == Some("NOT_YET_RELEASED");
    let base: Vec<Value> = match &aa {
        Ok(v) => v.iter().filter(|r| !not_released(r)).cloned().collect(),
        Err(_) => Vec::new(),
    };
    let extra: Vec<Value> = match &al {
        Ok(v) => v.iter().filter(|r| !not_released(r)).cloned().collect(),
        Err(_) => Vec::new(),
    };

    let mut seen: HashSet<String> = HashSet::new();
    for b in &base {
        seen.insert(title_score::normalize(b["name"].as_str().unwrap_or("")));
        if let Some(en) = b["englishName"].as_str().filter(|s| !s.is_empty()) {
            seen.insert(title_score::normalize(en));
        }
    }

    let mut merged = base.clone();
    for e in &extra {
        let n = title_score::normalize(e["name"].as_str().unwrap_or(""));
        if seen.contains(&n) {
            continue;
        }
        // starts-with-level match against any allanime row = same show
        if base.iter().any(|b| {
            title_score::score_title(
                e["name"].as_str().unwrap_or(""),
                b["name"].as_str().unwrap_or(""),
            ) >= 700
        }) {
            continue;
        }
        seen.insert(n);
        merged.push(e.clone());
    }
    Json(merged).into_response()
}

// ── /api/spotlight ──

pub async fn spotlight(State(state): State<AppState>) -> impl IntoResponse {
    match anilist::get_ani_spotlight(&state.http).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/trending ──

pub async fn trending(State(state): State<AppState>) -> impl IntoResponse {
    match anilist::get_ani_trending(&state.http).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/popular ──

pub async fn popular(State(state): State<AppState>) -> impl IntoResponse {
    match anilist::get_ani_popular(&state.http).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/top-rated ──

pub async fn top_rated(State(state): State<AppState>) -> impl IntoResponse {
    match anilist::get_ani_top_rated(&state.http).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/random ──

#[derive(Deserialize)]
pub struct RandomQ {
    #[serde(rename = "type")]
    pub kind: Option<String>,
}

// Minimum average score (0-10 anime / TMDB scale).
const MIN_SCORE: f64 = 7.0;
// Share of shuffles that surface an underrated pick instead of a mainstream one.
const GEMS_SHARE_NUMERATOR: usize = 3;

static RAND_COUNTER: AtomicU64 = AtomicU64::new(0);

fn rand_below(n: usize) -> usize {
    if n <= 1 {
        return 0;
    }
    use std::collections::hash_map::RandomState;
    use std::hash::BuildHasher;
    let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0) as u64;
    let c = RAND_COUNTER.fetch_add(1, Ordering::Relaxed);
    (RandomState::new().hash_one((nanos, c)) as usize) % n
}

fn add_movies(seen: &mut HashSet<String>, pool: &mut Vec<String>, list: &[Value], kind: &str) {
    for r in list {
        if r["id"].is_null() {
            continue;
        }
        let key = format!("{}-{}", kind, r["id"]);
        if !seen.insert(key) {
            continue;
        }
        if r["vote_average"].as_f64().unwrap_or(0.0) >= MIN_SCORE {
            pool.push(format!("/movies/{}?type={}", r["id"], kind));
        }
    }
}

async fn movie_pool() -> Result<String, String> {
    let (trending, trending_tv, top, top_tv) = tokio::join!(
        tmdb::get_trending(),
        tmdb::get_trending_tv(),
        tmdb::get_top_rated_movies(),
        tmdb::get_top_rated_tv(),
    );
    let mut seen: HashSet<String> = HashSet::new();
    let mut pool: Vec<String> = Vec::new();
    add_movies(&mut seen, &mut pool, &trending.unwrap_or_default(), "movie");
    add_movies(&mut seen, &mut pool, &trending_tv.unwrap_or_default(), "tv");
    add_movies(&mut seen, &mut pool, &top.unwrap_or_default(), "movie");
    add_movies(&mut seen, &mut pool, &top_tv.unwrap_or_default(), "tv");
    if pool.is_empty() {
        return Ok("/".into());
    }
    Ok(pool[rand_below(pool.len())].clone())
}

fn collect_ids(groups: &[&Vec<Value>], out: &mut Vec<String>) {
    let mut seen: HashSet<String> = HashSet::new();
    for g in groups {
        for item in *g {
            let id = item["_id"]
                .as_str()
                .filter(|s| !s.is_empty())
                .map(String::from)
                .or_else(|| {
                    item["malId"]
                        .as_str()
                        .filter(|s| !s.is_empty())
                        .map(String::from)
                });
            let id = match id {
                Some(i) => i,
                None => continue,
            };
            if !seen.insert(id.clone()) {
                continue;
            }
            let score = &item["score"];
            if !score.is_null() && score.as_f64().map(|s| s >= MIN_SCORE).unwrap_or(false) {
                out.push(id);
            }
        }
    }
}

async fn anime_pool(client: &reqwest::Client) -> Result<String, String> {
    let (trending, popular, top, gems) = tokio::join!(
        anilist::get_ani_trending(client),
        anilist::get_ani_popular(client),
        anilist::get_ani_top_rated(client),
        anilist::get_ani_hidden_gems(client),
    );
    let trending = trending.unwrap_or_default();
    let popular = popular.unwrap_or_default();
    let top = top.unwrap_or_default();
    let gems = gems.unwrap_or_default();

    let mut main: Vec<String> = Vec::new();
    collect_ids(&[&trending, &popular, &top], &mut main);
    let mut gem_ids: Vec<String> = Vec::new();
    collect_ids(&[&gems], &mut gem_ids);

    // Prefer the underrated pool ~1/3 of the time (when it loaded).
    let pool = if !gem_ids.is_empty() && (main.is_empty() || rand_below(GEMS_SHARE_NUMERATOR) == 0)
    {
        gem_ids
    } else {
        main
    };
    if pool.is_empty() {
        return Ok("/".into());
    }
    Ok(format!("/anime/{}", pool[rand_below(pool.len())]))
}

pub async fn random(State(state): State<AppState>, Query(q): Query<RandomQ>) -> impl IntoResponse {
    let wants_movies = q.kind.as_deref() == Some("movie");
    // JSON (not a redirect): the client pushes one history entry per shuffle,
    // so Back lands on the previous pick instead of re-rolling.
    let url = if wants_movies {
        movie_pool()
            .await
            .unwrap_or_else(|_| "/?tab=movies".to_string())
    } else {
        anime_pool(&state.http)
            .await
            .unwrap_or_else(|_| "/".to_string())
    };
    Json(json!({ "url": url })).into_response()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numeric_id_parser_accepts_digits() {
        assert_eq!(parse_id(&Some("123".into())), Some(123));
        assert_eq!(parse_id(&Some("0".into())), Some(0));
    }

    #[test]
    fn numeric_id_parser_rejects_non_numeric_values() {
        assert_eq!(parse_id(&Some("12a".into())), None);
        assert_eq!(parse_id(&Some("-1".into())), None);
        assert_eq!(parse_id(&Some(String::new())), None);
        assert_eq!(parse_id(&None), None);
    }

    #[test]
    fn schedule_page_defaults_to_one() {
        assert_eq!(parse_schedule_page(None), 1);
        assert_eq!(parse_schedule_page(Some("abc")), 1);
        assert_eq!(parse_schedule_page(Some("0")), 1);
    }

    #[test]
    fn schedule_page_floors_fractional_values() {
        assert_eq!(parse_schedule_page(Some("2.9")), 2);
        assert_eq!(parse_schedule_page(Some("3")), 3);
    }

    #[test]
    fn az_letter_defaults_to_a() {
        assert_eq!(normalize_az_letter(None), "A");
        assert_eq!(normalize_az_letter(Some("bad")), "A");
    }

    #[test]
    fn az_letter_uppercases_single_letters() {
        assert_eq!(normalize_az_letter(Some("b")), "B");
        assert_eq!(normalize_az_letter(Some("Z")), "Z");
    }

    #[test]
    fn az_letter_maps_special_categories() {
        assert_eq!(normalize_az_letter(Some("other")), "#");
        assert_eq!(normalize_az_letter(Some("0-9")), "0");
    }

    #[test]
    fn csv_splits_and_trims_values() {
        assert_eq!(
            csv(Some("Action, Drama".into())),
            vec![json!("Action"), json!("Drama")]
        );
    }

    #[test]
    fn csv_ignores_empty_values() {
        assert_eq!(csv(Some("Action,, ".into())), vec![json!("Action")]);
        assert!(csv(None).is_empty());
    }

    #[test]
    fn jst_time_is_formatted_in_japan_timezone() {
        assert_eq!(format_jst(1_704_067_200), "09:00");
    }

    #[test]
    fn schedule_day_index_is_monday_first() {
        assert_eq!(day_index(1_704_067_200), 0);
    }

    #[test]
    fn schedule_entries_sort_by_descending_score() {
        let mut entries = vec![json!({"score": 7.0}), json!({"score": 9.0})];
        sort_entries(&mut entries);
        assert_eq!(entries[0]["score"], 9.0);
    }

    #[test]
    fn score_conversion_rounds_to_one_decimal() {
        assert_eq!(score_or_null(&json!(86)), json!(8.6));
        assert!(score_or_null(&Value::Null).is_null());
    }
}
