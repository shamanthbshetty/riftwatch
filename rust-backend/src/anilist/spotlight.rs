use serde_json::Value;
use std::time::Duration;

use super::cache::{memo_get, memo_set, SIX_HOURS};
use super::client::{anilist_post, kitsu_get};
use super::parse::{kitsu_spotlight_row, spotlight_row};
use super::query::{KITSU_ANIME_URL, SPOTLIGHT_QUERY};

// ── Spotlight (ongoing/new anime with descriptions) ──

pub async fn get_ani_spotlight(client: &reqwest::Client) -> Result<Vec<Value>, String> {
    if let Some(hit) = memo_get("ani:spotlight:v3", SIX_HOURS) {
        if let Some(arr) = hit.as_array() {
            return Ok(arr.clone());
        }
    }
    match anilist_post(
        client,
        SPOTLIGHT_QUERY,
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
            let out: Vec<Value> = media.iter().map(spotlight_row).collect();
            memo_set("ani:spotlight:v3", Value::Array(out.clone()));
            Ok(out)
        }
        Err(_) => {
            // AniList down — use Kitsu ongoing anime.
            let url = format!(
                "{}?filter[status]=current&page[limit]=10&sort=-favoritesCount",
                KITSU_ANIME_URL
            );
            match kitsu_get(client, &url, Duration::from_secs(8)).await {
                Ok(j) => {
                    let data = j["data"].as_array().cloned().unwrap_or_default();
                    Ok(data.iter().map(kitsu_spotlight_row).collect())
                }
                Err(_) => Ok(vec![]),
            }
        }
    }
}
