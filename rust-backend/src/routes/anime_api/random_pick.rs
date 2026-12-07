// The "surprise me" picker.
//
// Builds a pool from the trending / popular / top-rated lists and returns
// one random pick. The underrated pool is preferred about a third of the
// time so the button does not always land on the same mainstream title.

use axum::{
    extract::{Query, State},
    response::IntoResponse,
    Json,
};
use chrono::Utc;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::atomic::{AtomicU64, Ordering};

use crate::anilist;
use crate::catalogue::{self, Listing};
use crate::media_id::MediaKind;
use crate::AppState;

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

/// Identity of a catalogue entry as a plain token.
///
/// TMDB IDs are numbers and the fallback providers use prefixed strings
/// (`imdb:tt0111161`). A JSON string would keep its quotes, so the value is
/// unwrapped before it goes into a URL.
fn entry_id(entry: &Value) -> Option<String> {
    match entry.get("id") {
        Some(Value::String(id)) if !id.is_empty() => Some(id.clone()),
        Some(Value::Number(number)) => Some(number.to_string()),
        _ => None,
    }
}

fn add_movies(seen: &mut HashSet<String>, pool: &mut Vec<String>, list: &[Value], kind: &str) {
    for r in list {
        let Some(id) = entry_id(r) else {
            continue;
        };
        let key = format!("{kind}-{id}");
        if !seen.insert(key) {
            continue;
        }
        if r["vote_average"].as_f64().unwrap_or(0.0) >= MIN_SCORE {
            pool.push(format!("/movies/{id}?type={kind}"));
        }
    }
}

async fn movie_pool(state: &AppState) -> Result<String, String> {
    // The catalogue falls back to the independent providers, so the pool keeps
    // working while TMDB is unreachable.
    let (trending, trending_tv, top, top_tv) = tokio::join!(
        catalogue::listing_items(state, MediaKind::Movie, Listing::Trending),
        catalogue::listing_items(state, MediaKind::Tv, Listing::Trending),
        catalogue::listing_items(state, MediaKind::Movie, Listing::TopRated),
        catalogue::listing_items(state, MediaKind::Tv, Listing::TopRated),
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
        movie_pool(&state)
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
mod tests;
