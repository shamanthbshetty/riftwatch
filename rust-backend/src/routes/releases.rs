// GitHub release feed.
//
// The browser used to call api.github.com directly, which fails from the
// `riftwatch://` origin and burns the anonymous rate limit on every app
// start. The local sidecar fetches the release once and caches it.

use axum::{extract::State, http::StatusCode, response::IntoResponse, Json};
use serde_json::{json, Value};
use std::time::Duration;

use crate::upstream::Service;
use crate::AppState;

// A release feed changes rarely; one hour keeps the update banner fresh
// without spending the anonymous GitHub quota.
const FRESH: Duration = Duration::from_secs(60 * 60);
const STALE: Duration = Duration::from_secs(24 * 60 * 60);

/// The release fields the UI reads, plus the tag as a fallback name.
fn normalize(payload: &Value) -> Option<Value> {
    let tag = payload
        .get("tag_name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|tag| !tag.is_empty())?;
    Some(json!({
        "tag_name": tag,
        "name": payload
            .get("name")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|name| !name.is_empty())
            .unwrap_or(tag),
        "body": payload
            .get("body")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        "html_url": payload
            .get("html_url")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        "published_at": payload
            .get("published_at")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
    }))
}

pub async fn handler(State(state): State<AppState>) -> impl IntoResponse {
    let url = format!(
        "{}/repos/{}/releases/latest",
        state.providers.github_api_base, state.providers.github_repo
    );
    match state
        .upstream
        .get_json_cached(Service::GitHub, &url, FRESH, STALE)
        .await
    {
        Ok(payload) => match normalize(&payload) {
            Some(release) => (StatusCode::OK, Json(release)).into_response(),
            None => (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": "release feed unavailable" })),
            )
                .into_response(),
        },
        Err(error) => {
            tracing::debug!("github release lookup failed: {error}");
            (
                StatusCode::BAD_GATEWAY,
                Json(json!({ "error": "release feed unavailable" })),
            )
                .into_response()
        }
    }
}

#[cfg(test)]
#[path = "releases_tests.rs"]
mod tests;
