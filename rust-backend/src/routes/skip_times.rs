// AnimeSkip skip-time lookup.
//
// The browser used to call api.aniskip.com directly. The desktop webview
// cannot reach it reliably from the `riftwatch://` origin, so the request is
// routed through the local sidecar, which also gets the shared pacing,
// caching and circuit breaking for free.

use axum::{
    extract::{Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

use crate::upstream::Service;
use crate::AppState;

// Skip times are crowd-sourced and effectively static per episode.
const FRESH: Duration = Duration::from_secs(6 * 60 * 60);
const STALE: Duration = Duration::from_secs(24 * 60 * 60);

#[derive(Deserialize)]
pub struct QSkip {
    #[serde(rename = "malId")]
    pub mal_id: Option<String>,
    pub episode: Option<String>,
}

/// Only digits are accepted: both values are path segments of the upstream
/// URL, so anything else could smuggle a query string into it.
fn digits(value: &str, max_len: usize) -> Option<&str> {
    let value = value.trim();
    if value.is_empty() || value.len() > max_len || !value.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    Some(value)
}

/// Keep only the fields the player uses.
fn normalize(payload: &Value) -> Value {
    let results: Vec<Value> = payload
        .get("results")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let skip_type = item.get("skipType").and_then(Value::as_str)?;
                    let interval = item.get("interval")?;
                    let start = interval.get("startTime").and_then(Value::as_f64)?;
                    let end = interval.get("endTime").and_then(Value::as_f64)?;
                    Some(json!({
                        "skipType": skip_type,
                        "interval": { "startTime": start, "endTime": end },
                    }))
                })
                .collect()
        })
        .unwrap_or_default();
    let found = payload
        .get("found")
        .and_then(Value::as_bool)
        .unwrap_or(false)
        && !results.is_empty();
    json!({ "found": found, "results": results })
}

fn no_skip_times() -> Response {
    (
        StatusCode::OK,
        Json(json!({ "found": false, "results": [] })),
    )
        .into_response()
}

pub async fn handler(State(state): State<AppState>, Query(q): Query<QSkip>) -> impl IntoResponse {
    let Some(mal_id) = digits(q.mal_id.as_deref().unwrap_or(""), 12) else {
        return no_skip_times();
    };
    let Some(episode) = digits(q.episode.as_deref().unwrap_or(""), 8) else {
        return no_skip_times();
    };

    // AnimeSkip requires `episodeLength`; `0` means "unknown length" and
    // makes the service return the longest known interval for the episode.
    let url = format!(
        "{}/v2/skip-times/{}/{}?types=op&types=ed&episodeLength=0",
        state.providers.aniskip_base, mal_id, episode
    );
    match state
        .upstream
        .get_json_cached(Service::AnimeSkip, &url, FRESH, STALE)
        .await
    {
        Ok(payload) => (StatusCode::OK, Json(normalize(&payload))).into_response(),
        // A missing episode is a normal answer, not a failure: the player
        // simply shows no skip buttons.
        Err(error) => {
            tracing::debug!("aniskip lookup failed: {error}");
            no_skip_times()
        }
    }
}

#[cfg(test)]
#[path = "skip_times_tests.rs"]
mod tests;
