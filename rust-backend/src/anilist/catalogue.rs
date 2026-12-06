use serde_json::{json, Value};
use std::time::Duration;

use super::cache::{memo_get, memo_set, SIX_HOURS};
use super::client::{anilist_post, kitsu_get};
use super::parse::{map_ani_media, map_kitsu_media, top_kitsu_row, top_row};
use super::query::{KITSU_ANIME_URL, TOP_RATED_QUERY, TRENDING_POPULAR_QUERY};

// ── Trending & Popular (for homepage sections) ──

async fn kitsu_media(
    client: &reqwest::Client,
    sort: &str,
    timeout: Duration,
) -> Result<Vec<Value>, String> {
    let url = format!("{}?page[limit]=20&sort={}", KITSU_ANIME_URL, sort);
    let j = kitsu_get(client, &url, timeout).await?;
    let data = j["data"].as_array().cloned().unwrap_or_default();
    Ok(data.iter().map(map_kitsu_media).collect())
}

async fn ani_trending_popular(client: &reqwest::Client, sort: &str) -> Result<Vec<Value>, String> {
    let j = anilist_post(
        client,
        TRENDING_POPULAR_QUERY,
        &json!({ "sort": [sort] }),
        Duration::from_secs(8),
    )
    .await?;
    let media = j["data"]["Page"]["media"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    Ok(media.iter().map(map_ani_media).collect())
}

pub async fn get_ani_trending(client: &reqwest::Client) -> Result<Vec<Value>, String> {
    if let Some(hit) = memo_get("ani:trending", SIX_HOURS) {
        if let Some(arr) = hit.as_array() {
            return Ok(arr.clone());
        }
    }
    match ani_trending_popular(client, "TRENDING_DESC").await {
        Ok(out) => {
            memo_set("ani:trending", Value::Array(out.clone()));
            Ok(out)
        }
        Err(_) => kitsu_media(client, "-favoritesCount", Duration::from_secs(8)).await,
    }
}

pub async fn get_ani_popular(client: &reqwest::Client) -> Result<Vec<Value>, String> {
    if let Some(hit) = memo_get("ani:popular", SIX_HOURS) {
        if let Some(arr) = hit.as_array() {
            return Ok(arr.clone());
        }
    }
    match ani_trending_popular(client, "POPULARITY_DESC").await {
        Ok(out) => {
            memo_set("ani:popular", Value::Array(out.clone()));
            Ok(out)
        }
        Err(_) => kitsu_media(client, "-userCount", Duration::from_secs(8)).await,
    }
}

pub async fn get_ani_top_rated(client: &reqwest::Client) -> Result<Vec<Value>, String> {
    if let Some(hit) = memo_get("ani:top", SIX_HOURS) {
        if let Some(arr) = hit.as_array() {
            return Ok(arr.clone());
        }
    }
    match anilist_post(
        client,
        TOP_RATED_QUERY,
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
            let out: Vec<Value> = media.iter().map(top_row).collect();
            memo_set("ani:top", Value::Array(out.clone()));
            Ok(out)
        }
        Err(_) => {
            let url = format!("{}?page[limit]=20&sort=ratingRank", KITSU_ANIME_URL);
            let j = kitsu_get(client, &url, Duration::from_secs(8)).await?;
            let data = j["data"].as_array().cloned().unwrap_or_default();
            Ok(data.iter().map(top_kitsu_row).collect())
        }
    }
}
