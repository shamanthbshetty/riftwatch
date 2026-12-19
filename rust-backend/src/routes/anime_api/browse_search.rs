// The filter browser and the search endpoint.
//
// Search merges allanime (its rows carry episodes) with AniList (which
// knows about upcoming and finished titles allanime never catalogued).

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::HashSet;

use crate::allanime_client;
use crate::anilist;
use crate::title_score;
use crate::AppState;

use super::err_502;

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
        Ok((items, has_more, total)) => {
            Json(json!({ "items": items, "hasMore": has_more, "page": page, "total": total }))
                .into_response()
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

#[cfg(test)]
mod tests;
