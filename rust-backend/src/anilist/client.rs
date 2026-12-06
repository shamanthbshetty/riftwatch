use serde_json::{json, Map, Value};
use std::time::Duration;

use super::cache::{memo_get, memo_set, TEN_MIN};
use super::query::ANILIST_URL;

// Matches TS replace(/<[^>]*>?/gm, ""): '<' through the next '>' (or end).

// Shared POST path for every AniList query. Two things matter here:
//   1. AniList rate-limits per IP (30 req/min). A watch page fires episodes,
//      titles, relations, trailer and recommendations at once, so without a
//      cache a second page load starts getting 429s — which used to surface
//      as "anime not found". Cache identical read-only queries, and wait out
//      one Retry-After window before giving up.
//   2. Only successful responses are memoized, so a transient failure never
//      gets pinned.
pub async fn anilist_post(
    client: &reqwest::Client,
    query: &str,
    variables: &Value,
    timeout: Duration,
) -> Result<Value, String> {
    let key = format!("gql:{}:{}", query, variables);
    if let Some(hit) = memo_get(&key, TEN_MIN) {
        return Ok(hit);
    }

    let mut body = Map::new();
    body.insert("query".into(), json!(query));
    if !variables.is_null() {
        body.insert("variables".into(), variables.clone());
    }
    let payload = Value::Object(body);

    let mut last_err = String::new();
    // AniList rate-limits per IP (30 req/min) and its Retry-After is often
    // longer than a second or two. Two quick tries made a 429 drop straight
    // into the caller's fallback; give it a few tries with a real wait.
    for attempt in 0..3 {
        let res = client
            .post(ANILIST_URL)
            .header("Content-Type", "application/json")
            .json(&payload)
            .timeout(timeout)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = res.status();
        if status.is_success() {
            let j = res.json::<Value>().await.map_err(|e| e.to_string())?;
            memo_set(&key, j.clone());
            return Ok(j);
        }
        // AniList answers an unknown id with HTTP 404 + `data.Media: null`.
        // That is a definitive "no such media", not an outage — surface it as
        // a response so callers can 404 instead of showing "try again".
        if status.as_u16() == 404 {
            let j = res
                .json::<Value>()
                .await
                .unwrap_or_else(|_| json!({ "data": null }));
            memo_set(&key, j.clone());
            return Ok(j);
        }
        last_err = format!("AniList {}", status);
        let retryable = status.as_u16() == 429 || status.is_server_error();
        if retryable && attempt + 1 < 3 {
            let wait = if status.as_u16() == 429 {
                res.headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.parse::<u64>().ok())
                    .unwrap_or(1)
                    .clamp(1, 10)
            } else {
                1
            };
            tokio::time::sleep(Duration::from_secs(wait)).await;
            continue;
        }
        break;
    }
    Err(last_err)
}

pub(super) async fn kitsu_get(
    client: &reqwest::Client,
    url: &str,
    timeout: Duration,
) -> Result<Value, String> {
    let res = client
        .get(url)
        .header("Accept", "application/vnd.api+json")
        .timeout(timeout)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("Kitsu {}", res.status()));
    }
    res.json::<Value>().await.map_err(|e| e.to_string())
}
