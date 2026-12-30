// Catalogue orchestration for movie/TV metadata.
//
// TMDB stays the primary source. When it is unconfigured, blocked, rate
// limited, or simply has nothing to return, the request is retried against
// independent providers: Cinemeta for movies and series, TVMaze for TV, and
// Wikidata purely as the TMDB <-> IMDb identity bridge.
//
// Identities are source-aware. A bare decimal ID is always TMDB, while a
// provider-native ID carries an explicit prefix (`imdb:tt0111161`,
// `tvmaze:169`) so it can never collide with a legacy numeric ID. Playback
// still needs a numeric TMDB ID, so alternative identities are resolved
// through the alias cache before any stream provider is contacted.

use serde_json::{json, Value};

use crate::config;
use crate::media_alias;
use crate::media_id::{MediaId, MediaKind};
use crate::providers::{cinemeta, tvmaze, wikidata};
use crate::tmdb;
use crate::upstream::UpstreamError;
use crate::AppState;

/// Failure of a catalogue lookup.
#[derive(Debug)]
pub enum Error {
    /// The identity is unknown to every configured source.
    NotFound,
    /// Every configured source failed.
    Unavailable(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::NotFound => f.write_str("title not found"),
            Error::Unavailable(message) => write!(f, "no metadata source available: {message}"),
        }
    }
}

impl std::error::Error for Error {}

pub type Result<T> = std::result::Result<T, Error>;

/// Which listing a fallback catalogue should stand in for.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Listing {
    Popular,
    TopRated,
    Trending,
}

/// TMDB is optional: without a key every call would fail with 401, so the
/// fallback providers are used directly instead of wasting requests.
fn tmdb_configured() -> bool {
    !config::env_str("TMDB_API_KEY", "").is_empty()
}

fn provider_error(name: &str, error: UpstreamError) -> Error {
    Error::Unavailable(format!("{name}: {error}"))
}

fn inner_results(data: &Value) -> Vec<Value> {
    data.get("results")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

fn is_tv(kind: MediaKind) -> bool {
    kind == MediaKind::Tv
}

/// Keep the identity the caller asked for. The UI stores watchlist, history and
/// resume entries under this key, so a fallback response must not silently
/// swap it for the provider's own ID.
fn apply_identity(value: &mut Value, id: &MediaId) {
    let Some(object) = value.as_object_mut() else {
        return;
    };
    object.insert("id".into(), id.to_json());
}

fn set_tmdb_id(value: &mut Value, tmdb_id: u32) {
    if let Some(object) = value.as_object_mut() {
        object.insert("tmdb_id".into(), Value::from(tmdb_id));
    }
}

/// IMDb identity for a numeric TMDB ID, using the local alias cache first.
pub(crate) async fn imdb_for_tmdb(
    state: &AppState,
    kind: MediaKind,
    tmdb_id: u32,
) -> Option<String> {
    if let Some(imdb) = media_alias::imdb_for_tmdb(kind, tmdb_id) {
        return Some(imdb);
    }
    let imdb = wikidata::imdb_for_tmdb(
        &state.upstream,
        &state.providers.wikidata_base,
        kind,
        tmdb_id,
    )
    .await
    .ok()
    .flatten()?;
    media_alias::link_tmdb_imdb(kind, tmdb_id, &imdb);
    Some(imdb)
}

/// Resolve an IMDb identity to the numeric TMDB ID the stream providers need.
async fn resolve_imdb_to_tmdb(state: &AppState, kind: MediaKind, imdb: &str) -> Result<u32> {
    if let Some(tmdb_id) = media_alias::tmdb_for_imdb(kind, imdb) {
        return Ok(tmdb_id);
    }
    if let Some(tmdb_id) =
        wikidata::tmdb_for_imdb(&state.upstream, &state.providers.wikidata_base, kind, imdb)
            .await
            .ok()
            .flatten()
    {
        media_alias::link_tmdb_imdb(kind, tmdb_id, imdb);
        return Ok(tmdb_id);
    }
    // Cinemeta carries the TMDB bridge for most IMDb titles.
    let details = cinemeta::details(&state.upstream, &state.providers.cinemeta_base, kind, imdb)
        .await
        .map_err(|error| provider_error("Cinemeta", error))?;
    let tmdb_id = details
        .get("tmdb_id")
        .and_then(Value::as_u64)
        .filter(|id| *id > 0)
        .ok_or(Error::NotFound)? as u32;
    media_alias::link_tmdb_imdb(kind, tmdb_id, imdb);
    Ok(tmdb_id)
}

/// Resolve any catalogue identity to the numeric TMDB ID the stream providers
/// require. An alternative ID is never handed to VidLink or VidSrc directly.
pub async fn resolve_tmdb_id(state: &AppState, kind: MediaKind, id: &MediaId) -> Result<u32> {
    match id {
        MediaId::Tmdb(tmdb_id) => Ok(*tmdb_id),
        MediaId::Imdb(imdb) => resolve_imdb_to_tmdb(state, kind, imdb).await,
        MediaId::Tvmaze(show_id) => {
            let show = tvmaze::details(&state.upstream, &state.providers.tvmaze_base, *show_id)
                .await
                .map_err(|error| provider_error("TVMaze", error))?;
            let imdb = show
                .get("imdb_id")
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or(Error::NotFound)?;
            resolve_imdb_to_tmdb(state, kind, &imdb).await
        }
    }
}

/// TMDB details with the first ten cast members attached.
async fn tmdb_details(state: &AppState, kind: MediaKind, tmdb_id: u32) -> Option<Value> {
    if !tmdb_configured() {
        return None;
    }
    let path_id = tmdb_id.to_string();
    let (details, credits) = tokio::join!(
        tmdb::details(&state.http, is_tv(kind), &path_id),
        tmdb::credits(&state.http, is_tv(kind), &path_id),
    );
    let mut details = details.ok()?;
    // Credits are decoration: a failed credits call must not hide the title.
    let cast = credits
        .ok()
        .and_then(|credits| {
            credits
                .get("cast")
                .and_then(Value::as_array)
                .cloned()
                .map(|cast| cast.into_iter().take(10).collect::<Vec<Value>>())
        })
        .unwrap_or_default();
    if !details.is_object() {
        details = json!({});
    }
    if let Some(object) = details.as_object_mut() {
        object.insert("cast".into(), Value::Array(cast));
    }
    Some(details)
}

/// Fallback details for an IMDb identity.
async fn fallback_details_by_imdb(state: &AppState, kind: MediaKind, imdb: &str) -> Result<Value> {
    let cinemeta_result =
        cinemeta::details(&state.upstream, &state.providers.cinemeta_base, kind, imdb).await;
    match cinemeta_result {
        Ok(mut value) => {
            if is_tv(kind) {
                enrich_tv_episodes(state, &mut value, imdb).await;
            }
            Ok(value)
        }
        Err(cinemeta_error) => {
            if is_tv(kind) {
                match tvmaze::by_imdb(&state.upstream, &state.providers.tvmaze_base, imdb).await {
                    Ok(value) => Ok(value),
                    Err(tvmaze_error) => Err(Error::Unavailable(format!(
                        "Cinemeta: {cinemeta_error}; TVMaze: {tvmaze_error}"
                    ))),
                }
            } else {
                Err(provider_error("Cinemeta", cinemeta_error))
            }
        }
    }
}

/// TVMaze carries the complete episode list, so use it to fill the gaps of a
/// series payload that has no episodes of its own.
async fn enrich_tv_episodes(state: &AppState, value: &mut Value, imdb: &str) {
    let has_episodes = value
        .get("episodes")
        .and_then(Value::as_array)
        .is_some_and(|episodes| !episodes.is_empty());
    if has_episodes {
        return;
    }
    let Ok(show) = tvmaze::by_imdb(&state.upstream, &state.providers.tvmaze_base, imdb).await
    else {
        return;
    };
    let Some(object) = value.as_object_mut() else {
        return;
    };
    for key in [
        "episodes",
        "seasons",
        "number_of_episodes",
        "number_of_seasons",
    ] {
        if let Some(source_value) = show.get(key) {
            if !source_value.is_null() {
                object.insert(key.into(), source_value.clone());
            }
        }
    }
}

/// Full detail payload for any catalogue identity.
pub async fn details(state: &AppState, kind: MediaKind, id: &MediaId) -> Result<Value> {
    let mut value = match id {
        MediaId::Tmdb(tmdb_id) => {
            match tmdb_details(state, kind, *tmdb_id).await {
                Some(value) => value,
                None => {
                    // TMDB is unreachable or unconfigured: bridge the identity
                    // through Wikidata and answer from an independent source.
                    let Some(imdb) = imdb_for_tmdb(state, kind, *tmdb_id).await else {
                        return Err(Error::NotFound);
                    };
                    fallback_details_by_imdb(state, kind, &imdb).await?
                }
            }
        }
        MediaId::Imdb(imdb) => fallback_details_by_imdb(state, kind, imdb).await?,
        MediaId::Tvmaze(show_id) => {
            let mut value =
                tvmaze::details(&state.upstream, &state.providers.tvmaze_base, *show_id)
                    .await
                    .map_err(|error| provider_error("TVMaze", error))?;
            if let Some(imdb) = value.get("imdb_id").and_then(Value::as_str) {
                if let Some(tmdb_id) = media_alias::tmdb_for_imdb(kind, imdb) {
                    set_tmdb_id(&mut value, tmdb_id);
                }
            }
            value
        }
    };

    apply_identity(&mut value, id);
    if let MediaId::Tmdb(tmdb_id) = id {
        set_tmdb_id(&mut value, *tmdb_id);
    }
    Ok(value)
}

/// Search movies and series. TMDB is preferred; Cinemeta answers when TMDB
/// fails or has no match.
pub async fn search(state: &AppState, query: &str, page: &str) -> Result<Value> {
    if tmdb_configured() {
        if let Ok(data) = tmdb::search(&state.http, query, page).await {
            if !inner_results(&data).is_empty() {
                return Ok(data);
            }
        }
    }

    let (movies, series) = tokio::join!(
        cinemeta::search(
            &state.upstream,
            &state.providers.cinemeta_base,
            MediaKind::Movie,
            query
        ),
        // TVMaze is the second independent source for series: it is used when
        // Cinemeta has no match.
        async {
            let series = cinemeta::search(
                &state.upstream,
                &state.providers.cinemeta_base,
                MediaKind::Tv,
                query,
            )
            .await
            .unwrap_or_default();
            if !series.is_empty() {
                return series;
            }
            tvmaze::search(&state.upstream, &state.providers.tvmaze_base, query)
                .await
                .unwrap_or_default()
        },
    );
    let mut results = Vec::new();
    results.extend(movies.unwrap_or_default());
    results.extend(series);
    if results.is_empty() {
        return Err(Error::NotFound);
    }
    Ok(json!({
        "page": 1,
        "results": results,
        "total_pages": 1,
        "total_results": results.len(),
    }))
}

/// Popular / top-rated / trending listing for one media kind, in the TMDB
/// listing envelope (`{ page, results, total_pages, total_results }`).
pub async fn listing(state: &AppState, kind: MediaKind, sort: Listing) -> Result<Value> {
    if tmdb_configured() {
        let fetched = match (sort, kind) {
            (Listing::Popular, MediaKind::Movie) => tmdb::popular(&state.http, "movie").await.ok(),
            (Listing::Popular, MediaKind::Tv) => tmdb::popular(&state.http, "tv").await.ok(),
            (Listing::TopRated, MediaKind::Movie) => {
                tmdb::top_rated(&state.http, "movie").await.ok()
            }
            (Listing::TopRated, MediaKind::Tv) => tmdb::top_rated(&state.http, "tv").await.ok(),
            (Listing::Trending, MediaKind::Movie) => {
                tmdb::trending(&state.http).await.ok().map(listing_envelope)
            }
            (Listing::Trending, MediaKind::Tv) => tmdb::trending_tv(&state.http)
                .await
                .ok()
                .map(listing_envelope),
        };
        if let Some(data) = fetched {
            if !inner_results(&data).is_empty() {
                return Ok(data);
            }
        }
    }

    let items = cinemeta::top(&state.upstream, &state.providers.cinemeta_base, kind)
        .await
        .map_err(|error| provider_error("Cinemeta", error))?;
    if items.is_empty() {
        return Err(Error::NotFound);
    }
    Ok(listing_envelope(items))
}

/// The inner result array of a listing.
pub async fn listing_items(state: &AppState, kind: MediaKind, sort: Listing) -> Result<Vec<Value>> {
    Ok(inner_results(&listing(state, kind, sort).await?))
}
fn listing_envelope(items: Vec<Value>) -> Value {
    json!({
        "page": 1,
        "results": items,
        "total_pages": 1,
        "total_results": items.len(),
    })
}

/// Episodes of one season.
pub async fn season_episodes(
    state: &AppState,
    kind: MediaKind,
    id: &MediaId,
    season: u32,
) -> Result<Vec<Value>> {
    if !is_tv(kind) {
        return Err(Error::NotFound);
    }
    if let Some(tmdb_id) = id.as_tmdb() {
        if tmdb_configured() {
            if let Ok(data) =
                tmdb::tv_season(&state.http, &tmdb_id.to_string(), &season.to_string()).await
            {
                let episodes = inner_results(&data);
                if !episodes.is_empty() {
                    return Ok(episodes);
                }
            }
        }
    }

    let details = details(state, kind, id).await?;
    let episodes = details
        .get("episodes")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    Ok(episodes
        .into_iter()
        .filter(|episode| {
            episode
                .get("season_number")
                .and_then(Value::as_f64)
                .map(|number| number as u32 == season)
                .unwrap_or(false)
        })
        .collect())
}

/// Total number of regular episodes (specials excluded).
pub async fn total_episodes(state: &AppState, id: &MediaId) -> Result<u64> {
    if let Some(tmdb_id) = id.as_tmdb() {
        if tmdb_configured() {
            if let Ok(total) = tmdb::tv_total_episodes(&state.http, &tmdb_id.to_string()).await {
                if total > 0 {
                    return Ok(total);
                }
            }
        }
    }

    let details = details(state, MediaKind::Tv, id).await?;
    let seasons = details
        .get("seasons")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut total = 0u64;
    for season in seasons {
        let number = season
            .get("season_number")
            .and_then(Value::as_f64)
            .unwrap_or(0.0);
        if number < 1.0 {
            continue;
        }
        total += season
            .get("episode_count")
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            .max(0.0) as u64;
    }
    if total > 0 {
        return Ok(total);
    }

    let episodes = details
        .get("episodes")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    Ok(episodes
        .iter()
        .filter(|episode| {
            episode
                .get("season_number")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
                >= 1.0
        })
        .count() as u64)
}

/// "More like this" list.
pub async fn recommendations(
    state: &AppState,
    kind: MediaKind,
    id: &MediaId,
) -> Result<Vec<Value>> {
    if let Some(tmdb_id) = id.as_tmdb() {
        if tmdb_configured() {
            if let Ok(items) =
                tmdb::recommendations(&state.http, kind.as_str(), &tmdb_id.to_string()).await
            {
                if !items.is_empty() {
                    return Ok(items);
                }
            }
        }
    }

    // Independent providers have no "more like this" endpoint, so search the
    // fallback catalogue for the requested title and offer its neighbours.
    let details = details(state, kind, id).await?;
    let title = details
        .get("title")
        .and_then(Value::as_str)
        .or_else(|| details.get("name").and_then(Value::as_str))
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .ok_or(Error::NotFound)?;
    let results = cinemeta::search(&state.upstream, &state.providers.cinemeta_base, kind, title)
        .await
        .map_err(|error| provider_error("Cinemeta", error))?;
    Ok(results
        .into_iter()
        .filter(|item| !same_title(item, &details))
        .take(20)
        .collect())
}

/// Whether two catalogue entries describe the same title.
///
/// The identity keys differ between sources (a numeric TMDB ID vs. a
/// prefixed IMDb ID), so the cross-provider aliases are compared instead.
fn same_title(a: &Value, b: &Value) -> bool {
    let imdb = |value: &Value| {
        value
            .get("imdb_id")
            .and_then(Value::as_str)
            .map(str::to_string)
    };
    if let (Some(a), Some(b)) = (imdb(a), imdb(b)) {
        if a == b {
            return true;
        }
    }
    let tmdb = |value: &Value| value.get("tmdb_id").and_then(Value::as_u64);
    if let (Some(a), Some(b)) = (tmdb(a), tmdb(b)) {
        if a == b {
            return true;
        }
    }
    match (a.get("id"), b.get("id")) {
        (Some(a), Some(b)) => a == b,
        _ => false,
    }
}

/// Embeddable trailer, if any source knows one.
pub async fn trailer(state: &AppState, kind: MediaKind, id: &MediaId) -> Result<Option<Value>> {
    if let Some(tmdb_id) = id.as_tmdb() {
        if tmdb_configured() {
            if let Ok(videos) = tmdb::videos(&state.http, is_tv(kind), &tmdb_id.to_string()).await {
                if let Some(trailer) = tmdb::pick_youtube_trailer(&videos) {
                    return Ok(Some(trailer));
                }
            }
        }
    }

    let details = details(state, kind, id).await?;
    Ok(details
        .get("trailer")
        .cloned()
        .filter(|trailer| !trailer.is_null()))
}

#[cfg(test)]
#[path = "catalogue_tests.rs"]
mod tests;
