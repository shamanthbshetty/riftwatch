// Per-title lookups: the MAL id bridge, the episode air date, relations,
// trailers, recommendations and episode titles.

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use chrono::{TimeZone, Utc};
use serde::Deserialize;
use serde_json::json;

use crate::anilist;
use crate::AppState;

use super::err_502;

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

#[cfg(test)]
mod tests;
