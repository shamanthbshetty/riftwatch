use serde_json::{json, Value};
use std::time::Duration;

use super::client::anilist_post;
use super::query::AIRING_QUERY;

// ── Weekly airing window (feeds /api/schedule) ──

pub async fn fetch_airing_schedules(
    client: &reqwest::Client,
    start: i64,
    end: i64,
) -> Result<Vec<Value>, String> {
    let mut all: Vec<Value> = Vec::new();
    let mut page: i64 = 1;
    let mut has_next = true;
    while has_next && page <= 10 {
        let result = anilist_post(
            client,
            AIRING_QUERY,
            &json!({ "start": start, "end": end, "page": page }),
            Duration::from_secs(10),
        )
        .await;
        let j = match result {
            Ok(j) => j,
            // A later page failing must not throw away the pages we already
            // have — that would turn a full schedule into an empty one.
            Err(_e) if !all.is_empty() => return Ok(all),
            Err(e) => return Err(e),
        };
        if let Some(arr) = j["data"]["Page"]["airingSchedules"].as_array() {
            // AniList's airingSchedules has no isAdult argument; filtering the
            // returned media keeps hentai out of the schedule and both rails.
            all.extend(
                arr.iter()
                    .filter(|s| s["media"]["isAdult"] != Value::Bool(true))
                    .filter(|s| s["media"]["format"].as_str() != Some("TV_SHORT"))
                    .cloned(),
            );
        }
        has_next = j["data"]["Page"]["pageInfo"]["hasNextPage"]
            .as_bool()
            .unwrap_or(false);
        page += 1;
    }
    if all.is_empty() {
        return Err("AniList returned no airing schedules".into());
    }
    Ok(all)
}
