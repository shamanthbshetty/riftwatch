// Wikidata SPARQL adapter used only as an identity bridge between TMDB and
// IMDb. It is not used as the primary metadata source.

use serde_json::Value;
use std::time::Duration;

use crate::media_id::MediaKind;
use crate::upstream::{Service, Upstream, UpstreamError};

const FRESH: Duration = Duration::from_secs(24 * 60 * 60);
const STALE: Duration = Duration::from_secs(7 * 24 * 60 * 60);

fn tmdb_property(kind: MediaKind) -> &'static str {
    match kind {
        MediaKind::Movie => "P4947",
        MediaKind::Tv => "P4983",
    }
}

/// Resolve a numeric TMDB ID to an IMDb ID.
pub async fn imdb_for_tmdb(
    upstream: &Upstream,
    base_url: &str,
    kind: MediaKind,
    tmdb_id: u32,
) -> Result<Option<String>, UpstreamError> {
    if tmdb_id == 0 {
        return Ok(None);
    }
    let query = format!(
        "SELECT ?imdb WHERE {{ ?item wdt:{} \"{}\" . ?item wdt:P345 ?imdb . }} LIMIT 10",
        tmdb_property(kind),
        tmdb_id
    );
    lookup(upstream, base_url, &query, "imdb").await
}

/// Resolve an IMDb ID to a numeric TMDB ID.
pub async fn tmdb_for_imdb(
    upstream: &Upstream,
    base_url: &str,
    kind: MediaKind,
    imdb_id: &str,
) -> Result<Option<u32>, UpstreamError> {
    let imdb_id = imdb_id.trim();
    if !imdb_id.starts_with("tt") {
        return Ok(None);
    }
    let query = format!(
        "SELECT ?tmdb WHERE {{ ?item wdt:P345 \"{}\" . ?item wdt:{} ?tmdb . }} LIMIT 10",
        imdb_id,
        tmdb_property(kind)
    );
    let value = lookup(upstream, base_url, &query, "tmdb").await?;
    Ok(value.and_then(|value| value.parse::<u32>().ok()))
}

async fn lookup(
    upstream: &Upstream,
    base_url: &str,
    query: &str,
    variable: &str,
) -> Result<Option<String>, UpstreamError> {
    let base = base_url.trim_end_matches('/');
    let url = format!("{base}?query={}&format=json", urlencoding::encode(query));
    let payload = upstream
        .get_json_cached(Service::Wikidata, &url, FRESH, STALE)
        .await?;
    Ok(extract_literal(&payload, variable))
}

/// Extract the first valid scalar from a SPARQL JSON response.
pub(crate) fn extract_literal(payload: &Value, variable: &str) -> Option<String> {
    payload
        .get("results")
        .and_then(|results| results.get("bindings"))
        .and_then(Value::as_array)?
        .iter()
        .find_map(|binding| {
            binding
                .get(variable)
                .and_then(|value| value.get("value"))
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .map(str::to_string)
        })
}

#[cfg(test)]
#[path = "wikidata_tests.rs"]
mod tests;
