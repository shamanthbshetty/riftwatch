// Movie/TV JSON routes (ports of src/app/api/movies/**/route.ts).
//
// TMDB is the primary metadata source. Every handler falls back to the
// independent providers in `crate::catalogue` when TMDB is unconfigured,
// blocked, rate limited, or empty. Response shapes must match the TS routes.

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::cmp::Ordering;

use crate::anilist;
use crate::catalogue::{self, Listing};
use crate::media_id::{MediaId, MediaKind};
use crate::movie_providers::get_movie_stream;
use crate::tmdb;
use crate::AppState;

#[derive(Deserialize)]
pub struct QDetails {
    pub id: Option<String>,
    #[serde(rename = "type")]
    pub typ: Option<String>,
}

#[derive(Deserialize)]
pub struct QEpisodes {
    pub id: Option<String>,
    pub season: Option<String>,
}

#[derive(Deserialize)]
pub struct QType {
    #[serde(rename = "type")]
    pub typ: Option<String>,
}

#[derive(Deserialize)]
pub struct QRecommendations {
    pub id: Option<String>,
    #[serde(rename = "type")]
    pub typ: Option<String>,
}

#[derive(Deserialize)]
pub struct QSearch {
    pub q: Option<String>,
    pub page: Option<String>,
}

#[derive(Deserialize)]
pub struct QId {
    pub id: Option<String>,
}

#[derive(Deserialize)]
pub struct QStream {
    pub id: Option<String>,
    #[serde(rename = "type")]
    pub typ: Option<String>,
    pub season: Option<String>,
    pub episode: Option<String>,
}

/// JS `Number()` on a query-param string: "" and whitespace are 0, unparsable is NaN.
fn js_number(s: &str) -> f64 {
    let t = s.trim();
    if t.is_empty() {
        0.0
    } else {
        t.parse::<f64>().unwrap_or(f64::NAN)
    }
}

/// JS `String(n)` for integer-valued numbers used in URL paths.
fn js_int_str(v: f64) -> String {
    if v.is_finite() && v.fract() == 0.0 {
        format!("{}", v as i64)
    } else {
        format!("{}", v)
    }
}

/// TS routes answer failures with `String(e)` on an Error, i.e. "Error: <msg>".
fn upstream_err(e: impl std::fmt::Display) -> Response {
    (
        StatusCode::BAD_GATEWAY,
        Json(json!({ "error": format!("Error: {e}") })),
    )
        .into_response()
}

fn bad_request(msg: &str) -> Response {
    (StatusCode::BAD_REQUEST, Json(json!({ "error": msg }))).into_response()
}

fn media_kind(typ: Option<&str>) -> MediaKind {
    if typ == Some("tv") {
        MediaKind::Tv
    } else {
        MediaKind::Movie
    }
}

/// Parse a source-aware catalogue identity. Bare numbers stay TMDB, prefixed
/// values select the matching fallback provider.
fn parse_media_id(raw: Option<&str>, message: &'static str) -> Result<MediaId, &'static str> {
    let raw = raw.unwrap_or("").trim();
    MediaId::parse(raw).map_err(|_| message)
}

pub async fn details(
    State(state): State<AppState>,
    Query(q): Query<QDetails>,
) -> impl IntoResponse {
    let id = match parse_media_id(q.id.as_deref(), "id required") {
        Ok(id) => id,
        Err(message) => return bad_request(message),
    };
    let kind = media_kind(q.typ.as_deref());
    match catalogue::details(&state, kind, &id).await {
        Ok(details) => (StatusCode::OK, Json(details)).into_response(),
        Err(e) => upstream_err(e),
    }
}

pub async fn episodes(
    State(state): State<AppState>,
    Query(q): Query<QEpisodes>,
) -> impl IntoResponse {
    let id = match parse_media_id(q.id.as_deref(), "id and season required") {
        Ok(id) => id,
        Err(message) => return bad_request(message),
    };
    let season = js_number(q.season.as_deref().unwrap_or(""));
    if !season.is_finite() || season.fract() != 0.0 || season < 1.0 {
        return bad_request("id and season required");
    }
    match catalogue::season_episodes(&state, MediaKind::Tv, &id, season as u32).await {
        Ok(episodes) => (StatusCode::OK, Json(Value::Array(episodes))).into_response(),
        Err(e) => upstream_err(e),
    }
}

pub async fn popular(State(state): State<AppState>, Query(q): Query<QType>) -> impl IntoResponse {
    let kind = media_kind(q.typ.as_deref());
    match catalogue::listing(&state, kind, Listing::Popular).await {
        Ok(data) => (StatusCode::OK, Json(data)).into_response(),
        Err(e) => upstream_err(e),
    }
}

pub async fn recommendations(
    State(state): State<AppState>,
    Query(q): Query<QRecommendations>,
) -> impl IntoResponse {
    let id = match parse_media_id(q.id.as_deref(), "id required") {
        Ok(id) => id,
        Err(message) => return bad_request(message),
    };
    let kind = media_kind(q.typ.as_deref());
    match catalogue::recommendations(&state, kind, &id).await {
        Ok(results) => (StatusCode::OK, Json(json!({ "results": results }))).into_response(),
        Err(e) => upstream_err(e),
    }
}

/// TMDB trailer listing. Kept as the raw TMDB shape; the UI uses
/// `/api/movies/trailer` instead.
pub async fn videos(State(state): State<AppState>, Query(q): Query<QDetails>) -> impl IntoResponse {
    let id = match parse_media_id(q.id.as_deref(), "id required") {
        Ok(id) => id,
        Err(message) => return bad_request(message),
    };
    let kind = media_kind(q.typ.as_deref());
    let Some(tmdb_id) = id.as_tmdb() else {
        return (StatusCode::OK, Json(json!({ "results": [] }))).into_response();
    };
    match tmdb::videos(&state.http, kind == MediaKind::Tv, &tmdb_id.to_string()).await {
        Ok(v) => (StatusCode::OK, Json(v)).into_response(),
        Err(_) => (StatusCode::OK, Json(json!({ "results": [] }))).into_response(),
    }
}

/// TMDB trailer first; when TMDB has no embeddable YouTube video, look the
/// title up on AniList (many anime films/series only carry a trailer there).
/// The independent providers carry their own YouTube trailer as a middle step.
pub async fn trailer(
    State(state): State<AppState>,
    Query(q): Query<QDetails>,
) -> impl IntoResponse {
    let id = match parse_media_id(q.id.as_deref(), "id required") {
        Ok(id) => id,
        Err(message) => return bad_request(message),
    };
    let kind = media_kind(q.typ.as_deref());

    if let Ok(Some(trailer)) = catalogue::trailer(&state, kind, &id).await {
        return (StatusCode::OK, Json(trailer)).into_response();
    }

    let mut titles: Vec<String> = Vec::new();
    let mut year = None;
    if let Ok(d) = catalogue::details(&state, kind, &id).await {
        for key in ["title", "name", "original_title", "original_name"] {
            if let Some(title) = d
                .get(key)
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|t| !t.is_empty())
            {
                if !titles.iter().any(|t| t.eq_ignore_ascii_case(title)) {
                    titles.push(title.to_string());
                }
            }
        }
        for key in ["release_date", "first_air_date"] {
            if let Some(y) = d
                .get(key)
                .and_then(|v| v.as_str())
                .and_then(|s| s.split('-').next())
                .and_then(|y| y.parse::<i64>().ok())
                .filter(|y| *y > 0)
            {
                year = Some(y);
                break;
            }
        }
    }

    match anilist::trailer_by_title(&state.http, &titles, year, kind != MediaKind::Tv).await {
        Some(trailer) => (StatusCode::OK, Json(trailer)).into_response(),
        None => (StatusCode::OK, Json(Value::Null)).into_response(),
    }
}

pub async fn search(State(state): State<AppState>, Query(q): Query<QSearch>) -> impl IntoResponse {
    let query = match q.q {
        Some(s) if !s.is_empty() => s,
        _ => return bad_request("q required"),
    };
    let page = js_int_str(q.page.as_deref().map_or(1.0, js_number));
    let mut data = match catalogue::search(&state, &query, &page).await {
        Ok(d) => d,
        Err(e) => return upstream_err(e),
    };
    let ql = query.to_lowercase();
    let mut items: Vec<Value> = data
        .get("results")
        .and_then(|r| r.as_array())
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|r| matches!(r["media_type"].as_str(), Some("movie") | Some("tv")))
        .filter(tmdb::is_released)
        .collect();
    items.sort_by(|a, b| rank_cmp(&title_of(a), &title_of(b), &ql));
    if !data.is_object() {
        data = json!({});
    }
    if let Some(obj) = data.as_object_mut() {
        obj.insert("results".into(), Value::Array(items));
    }
    (StatusCode::OK, Json(data)).into_response()
}

pub async fn top_rated(State(state): State<AppState>) -> impl IntoResponse {
    let (movies, tv) = tokio::join!(
        catalogue::listing(&state, MediaKind::Movie, Listing::TopRated),
        catalogue::listing(&state, MediaKind::Tv, Listing::TopRated),
    );
    let (movies, tv) = match (movies, tv) {
        (Ok(movies), Ok(tv)) => (movies, tv),
        (Err(e), _) => return upstream_err(e),
        (_, Err(e)) => return upstream_err(e),
    };
    (StatusCode::OK, Json(json!({ "movies": movies, "tv": tv }))).into_response()
}

pub async fn trending(State(state): State<AppState>) -> impl IntoResponse {
    let (movies, tv) = tokio::join!(
        catalogue::listing_items(&state, MediaKind::Movie, Listing::Trending),
        catalogue::listing_items(&state, MediaKind::Tv, Listing::Trending),
    );
    // One medium failing must not empty the whole page: the other rail still
    // has usable data.
    let (movies, tv, error) = match (movies, tv) {
        (Ok(movies), Ok(tv)) => (movies, tv, None),
        (Err(e), Ok(tv)) => (Vec::new(), tv, Some(e)),
        (Ok(movies), Err(e)) => (movies, Vec::new(), Some(e)),
        (Err(e), Err(_)) => return upstream_err(e),
    };
    if let Some(error) = error {
        if movies.is_empty() && tv.is_empty() {
            return upstream_err(error);
        }
        tracing::warn!("trending fallback partially failed: {error}");
    }
    (StatusCode::OK, Json(json!({ "movies": movies, "tv": tv }))).into_response()
}

pub async fn tv_episodes(State(state): State<AppState>, Query(q): Query<QId>) -> impl IntoResponse {
    let id = match parse_media_id(q.id.as_deref(), "id required") {
        Ok(id) => id,
        Err(message) => return bad_request(message),
    };
    match catalogue::total_episodes(&state, &id).await {
        Ok(total) => (StatusCode::OK, Json(json!({ "total": total }))).into_response(),
        Err(e) => upstream_err(e),
    }
}

pub async fn stream(State(state): State<AppState>, Query(q): Query<QStream>) -> impl IntoResponse {
    let id = match parse_media_id(q.id.as_deref(), "invalid params") {
        Ok(id) => id,
        Err(message) => return bad_request(message),
    };
    let kind = media_kind(q.typ.as_deref());
    let season = q.season.as_deref().filter(|s| !s.is_empty()).map(js_number);
    let episode = q
        .episode
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(js_number);
    let is_int = |v: f64| v.is_finite() && v.fract() == 0.0;
    if kind == MediaKind::Tv {
        match (season, episode) {
            (Some(s), Some(e)) if is_int(s) && is_int(e) && s >= 1.0 && e >= 1.0 => {}
            _ => return bad_request("invalid params"),
        }
    } else if season.is_some_and(|v| !is_int(v)) || episode.is_some_and(|v| !is_int(v)) {
        return bad_request("invalid params");
    }

    // Stream providers only understand numeric TMDB IDs, so an alternative
    // identity is bridged to one before playback is attempted.
    let tmdb_id = match catalogue::resolve_tmdb_id(&state, kind, &id).await {
        Ok(tmdb_id) => tmdb_id,
        Err(e) => return upstream_err(e),
    };

    let typ = if kind == MediaKind::Tv { "tv" } else { "movie" };
    // Best-effort title/poster — not found just means fallback values.
    let mut title = String::new();
    let mut poster = Value::Null;
    if let Ok(d) = catalogue::details(&state, kind, &id).await {
        title = d["title"]
            .as_str()
            .filter(|s| !s.is_empty())
            .or_else(|| d["name"].as_str().filter(|s| !s.is_empty()))
            .unwrap_or("")
            .to_string();
        poster = d["poster_path"].clone();
    }

    match get_movie_stream(
        &state.http,
        tmdb_id,
        typ,
        season.map(|v| v as i64),
        episode.map(|v| v as i64),
    )
    .await
    {
        Ok(stream) => {
            let sources = stream
                .get("sources")
                .and_then(|s| s.as_array())
                .cloned()
                .unwrap_or_default();
            if sources.is_empty() {
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(json!({ "error": "no sources found" })),
                )
                    .into_response();
            }
            let subtitles = stream
                .get("subtitles")
                .and_then(|s| s.as_array())
                .cloned()
                .unwrap_or_default();
            (
                StatusCode::OK,
                Json(json!({
                    "title": title,
                    "poster": poster,
                    "sources": sources,
                    "subtitles": subtitles,
                })),
            )
                .into_response()
        }
        Err(e) => upstream_err(e),
    }
}

fn title_of(r: &Value) -> String {
    r["title"]
        .as_str()
        .filter(|s| !s.is_empty())
        .or_else(|| r["name"].as_str().filter(|s| !s.is_empty()))
        .unwrap_or("")
        .to_lowercase()
}

/// Exact-title match first, then prefix match, then shorter title wins.
fn rank_cmp(a: &str, b: &str, ql: &str) -> Ordering {
    let (a_exact, b_exact) = (a == ql, b == ql);
    if a_exact != b_exact {
        return if a_exact {
            Ordering::Less
        } else {
            Ordering::Greater
        };
    }
    let (a_starts, b_starts) = (a.starts_with(ql), b.starts_with(ql));
    if a_starts != b_starts {
        return if a_starts {
            Ordering::Less
        } else {
            Ordering::Greater
        };
    }
    if a_starts {
        return a.chars().count().cmp(&b.chars().count());
    }
    Ordering::Equal
}
