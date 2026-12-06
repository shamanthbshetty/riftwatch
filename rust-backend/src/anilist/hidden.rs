use serde_json::{json, Value};
use std::time::Duration;

use super::cache::{memo_get, memo_set, SIX_HOURS};
use super::client::anilist_post;
use super::parse::score_of;
use super::query::HIDDEN_GEMS_QUERY;

// ── Hidden gems: highly rated but not widely watched (feeds /api/random) ──

pub async fn get_ani_hidden_gems(client: &reqwest::Client) -> Result<Vec<Value>, String> {
    if let Some(hit) = memo_get("ani:gems", SIX_HOURS) {
        if let Some(arr) = hit.as_array() {
            return Ok(arr.clone());
        }
    }
    match anilist_post(
        client,
        HIDDEN_GEMS_QUERY,
        &Value::Null,
        Duration::from_secs(8),
    )
    .await
    {
        Ok(j) => {
            let media = j["data"]["Page"]["media"]
                .as_array()
                .cloned()
                .unwrap_or_default();
            let out: Vec<Value> = media
                .iter()
                .map(|a| {
                    json!({
                        "_id": a["id"].as_i64().unwrap_or(0).to_string(),
                        "malId": a["idMal"].as_i64().filter(|v| *v != 0)
                            .map(|v| v.to_string()).unwrap_or_default(),
                        "score": score_of(&a["averageScore"]),
                    })
                })
                .collect();
            memo_set("ani:gems", Value::Array(out.clone()));
            Ok(out)
        }
        Err(_) => Ok(vec![]),
    }
}
