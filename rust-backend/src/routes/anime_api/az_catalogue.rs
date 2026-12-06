// The alphabetical catalogue: AniList prefix search plus a local
// starts-with filter (Jikan's letter filter is unreachable from some
// networks).

use axum::{
    extract::{Query, State},
    response::IntoResponse,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::time::Duration;

use crate::anilist;
use crate::AppState;

use super::err_502;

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

#[cfg(test)]
mod tests;
