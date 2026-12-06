use serde_json::{json, Value};
use std::time::Duration;

use super::cache::{memo_get, memo_set, HOUR};
use super::client::anilist_post;
use super::query::{EP_AIR_QUERY, SCHEDULE_QUERY};

// ── Schedule (replaces jikan getAnimeSchedule) ──

pub async fn get_anime_schedule(client: &reqwest::Client, mal_id: &str) -> Result<Value, String> {
    let memo_key = format!("sched:{}", mal_id);
    if let Some(hit) = memo_get(&memo_key, HOUR) {
        return Ok(hit);
    }
    let default = json!({ "broadcast": "", "status": "", "nextEpisode": Value::Null });
    let id: i64 = match mal_id.parse() {
        Ok(v) => v,
        // TS Number(malId) -> NaN -> serialized null -> Media resolves nothing.
        Err(_) => return Ok(default),
    };
    let j = match anilist_post(
        client,
        SCHEDULE_QUERY,
        &json!({ "idMal": id }),
        Duration::from_secs(8),
    )
    .await
    {
        Ok(j) => j,
        Err(_) => return Ok(default),
    };
    if j["data"]["Media"].is_null() {
        return Ok(default);
    }
    let out = parse_schedule(&j);
    memo_set(&memo_key, out.clone());
    Ok(out)
}

fn parse_schedule(j: &Value) -> Value {
    let default = json!({ "broadcast": "", "status": "", "nextEpisode": Value::Null });
    let media = &j["data"]["Media"];
    if media.is_null() {
        return default;
    }
    let next = &media["nextAiringEpisode"];
    json!({
        "broadcast": "",
        "status": media["status"].as_str().unwrap_or(""),
        "nextEpisode": if next.is_null() {
            Value::Null
        } else {
            json!({ "episode": next["episode"].as_i64().unwrap_or(0), "title": "" })
        },
    })
}

// ── Episode air date (feeds the "released" line on episode notifications) ──
// Only the *schedule* nodes are needed, and only when a notification is actually
// created, so this stays out of the per-poll /api/episodes path.

/// Unix seconds at which `episode` is scheduled to air, or None when AniList
/// has no schedule entry for it (un-scheduled shows, or long runners past the
/// first 50 nodes). The whole schedule is memoized per show for an hour so a
/// notification sweep costs at most one AniList call per title.
pub async fn episode_airing_at(
    client: &reqwest::Client,
    mal_id: &str,
    episode: i64,
) -> Result<Option<i64>, String> {
    let id: i64 = match mal_id.parse() {
        Ok(v) if v > 0 => v,
        _ => return Ok(None),
    };
    let memo_key = format!("airing:{id}");
    let nodes = match memo_get(&memo_key, HOUR) {
        Some(v) => v,
        None => {
            let j = anilist_post(
                client,
                EP_AIR_QUERY,
                &json!({ "idMal": id }),
                Duration::from_secs(8),
            )
            .await?;
            let nodes = j["data"]["Media"]["airingSchedule"]["nodes"].clone();
            if !nodes.is_array() {
                return Ok(None);
            }
            memo_set(&memo_key, nodes.clone());
            nodes
        }
    };
    Ok(parse_airing_at(&nodes, episode))
}

fn parse_airing_at(nodes: &Value, episode: i64) -> Option<i64> {
    nodes
        .as_array()
        .into_iter()
        .flatten()
        .find(|n| n["episode"].as_i64() == Some(episode))
        .and_then(|n| n["airingAt"].as_i64())
        .filter(|at| *at > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schedule_defaults_for_missing_media() {
        let out = parse_schedule(&json!({"data": {"Media": null}}));
        assert_eq!(out["status"], "");
        assert!(out["nextEpisode"].is_null());
    }

    #[test]
    fn schedule_maps_the_next_episode() {
        let response = json!({"data": {"Media": {
            "status": "RELEASING",
            "nextAiringEpisode": {"episode": 12}
        }}});
        let out = parse_schedule(&response);
        assert_eq!(out["status"], "RELEASING");
        assert_eq!(out["nextEpisode"]["episode"], 12);
    }

    #[test]
    fn airing_lookup_finds_the_requested_episode() {
        let nodes = json!([
            {"episode": 1, "airingAt": 100},
            {"episode": 2, "airingAt": 200}
        ]);
        assert_eq!(parse_airing_at(&nodes, 2), Some(200));
    }

    #[test]
    fn airing_lookup_ignores_missing_and_invalid_timestamps() {
        let nodes = json!([
            {"episode": 1, "airingAt": 0},
            {"episode": 2}
        ]);
        assert_eq!(parse_airing_at(&nodes, 1), None);
        assert_eq!(parse_airing_at(&nodes, 2), None);
    }
}
