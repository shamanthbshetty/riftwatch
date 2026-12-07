// TVMaze adapter for independent TV metadata and episode data.

use serde_json::{json, Map, Value};
use std::time::Duration;

use crate::genre::tv_genre_ids;
use crate::upstream::{Service, Upstream, UpstreamError};

const SHOW_FRESH: Duration = Duration::from_secs(6 * 60 * 60);
const SHOW_STALE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const EPISODES_FRESH: Duration = Duration::from_secs(60 * 60);
const EPISODES_STALE: Duration = Duration::from_secs(24 * 60 * 60);
const SEARCH_FRESH: Duration = Duration::from_secs(10 * 60);
const SEARCH_STALE: Duration = Duration::from_secs(60 * 60);

fn base(base: &str) -> &str {
    base.trim_end_matches('/')
}

/// Fetch and normalize a TVMaze show, including seasons and episodes when the
/// secondary endpoints are available.
pub async fn details(
    upstream: &Upstream,
    base_url: &str,
    show_id: u32,
) -> Result<Value, UpstreamError> {
    let raw = fetch_show(upstream, base_url, show_id).await?;
    let (episode_values, season_values) = episode_context(upstream, base_url, show_id).await;
    normalize_show(&raw, Some(&episode_values), Some(&season_values))
        .ok_or_else(|| UpstreamError::invalid_json(Service::Tvmaze, base_url))
}

/// Look up a show by IMDb ID and normalize its top-level metadata.
pub async fn by_imdb(
    upstream: &Upstream,
    base_url: &str,
    imdb_id: &str,
) -> Result<Value, UpstreamError> {
    let imdb_id = imdb_id.trim();
    if !imdb_id.starts_with("tt") {
        return Err(UpstreamError::invalid_json(Service::Tvmaze, base_url));
    }
    let url = format!(
        "{}/lookup/shows?imdb={}",
        base(base_url),
        urlencoding::encode(imdb_id)
    );
    let raw = upstream
        .get_json_cached(Service::Tvmaze, &url, SHOW_FRESH, SHOW_STALE)
        .await?;
    let show_id = raw.get("id").and_then(Value::as_u64).unwrap_or(0) as u32;
    let (episode_values, season_values) = episode_context(upstream, base_url, show_id).await;
    normalize_show(&raw, Some(&episode_values), Some(&season_values))
        .ok_or_else(|| UpstreamError::invalid_json(Service::Tvmaze, &url))
}

/// Fetch the episode and season lists of a show. A failing secondary endpoint
/// must not hide the show itself, so both lists degrade to empty.
async fn episode_context(
    upstream: &Upstream,
    base_url: &str,
    show_id: u32,
) -> (Vec<Value>, Vec<Value>) {
    if show_id == 0 {
        return (Vec::new(), Vec::new());
    }
    let (episodes, seasons) = tokio::join!(
        episodes(upstream, base_url, show_id),
        seasons(upstream, base_url, show_id)
    );
    let episode_values = episodes.unwrap_or_default();
    let mut season_values = seasons.unwrap_or_default();
    if season_values.is_empty() {
        season_values = seasons_from_episodes(&episode_values);
    }
    (episode_values, season_values)
}

/// Search TVMaze's catalogue.
pub async fn search(
    upstream: &Upstream,
    base_url: &str,
    query: &str,
) -> Result<Vec<Value>, UpstreamError> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    let url = format!(
        "{}/search/shows?q={}",
        base(base_url),
        urlencoding::encode(query)
    );
    let payload = upstream
        .get_json_cached(Service::Tvmaze, &url, SEARCH_FRESH, SEARCH_STALE)
        .await?;
    let results = payload
        .as_array()
        .ok_or_else(|| UpstreamError::invalid_json(Service::Tvmaze, &url))?;
    Ok(results
        .iter()
        .filter_map(|result| result.get("show"))
        .filter_map(|show| normalize_show(show, None, None))
        .collect())
}

/// Fetch all episodes for a show in the existing TMDB episode shape.
pub async fn episodes(
    upstream: &Upstream,
    base_url: &str,
    show_id: u32,
) -> Result<Vec<Value>, UpstreamError> {
    let url = format!("{}/shows/{}/episodes", base(base_url), show_id);
    let payload = upstream
        .get_json_cached(Service::Tvmaze, &url, EPISODES_FRESH, EPISODES_STALE)
        .await?;
    let episodes = payload
        .as_array()
        .ok_or_else(|| UpstreamError::invalid_json(Service::Tvmaze, &url))?;
    Ok(episodes.iter().filter_map(normalize_episode).collect())
}

/// Fetch season summaries for a show.
pub async fn seasons(
    upstream: &Upstream,
    base_url: &str,
    show_id: u32,
) -> Result<Vec<Value>, UpstreamError> {
    let url = format!("{}/shows/{}/seasons", base(base_url), show_id);
    let payload = upstream
        .get_json_cached(Service::Tvmaze, &url, SHOW_FRESH, SHOW_STALE)
        .await?;
    let seasons = payload
        .as_array()
        .ok_or_else(|| UpstreamError::invalid_json(Service::Tvmaze, &url))?;
    Ok(seasons.iter().filter_map(normalize_season).collect())
}

async fn fetch_show(
    upstream: &Upstream,
    base_url: &str,
    show_id: u32,
) -> Result<Value, UpstreamError> {
    let url = format!("{}/shows/{show_id}", base(base_url));
    upstream
        .get_json_cached(Service::Tvmaze, &url, SHOW_FRESH, SHOW_STALE)
        .await
}

fn num(value: &Value) -> Option<f64> {
    match value {
        Value::Number(number) => number.as_f64(),
        Value::String(text) => text.trim().parse().ok(),
        _ => None,
    }
}

fn number(value: Option<&Value>) -> Option<f64> {
    value.and_then(num)
}

/// Whole numbers are emitted as integers so fallback episode data matches the
/// TMDB contract the frontend already relies on.
fn integer(value: Option<&Value>) -> Option<i64> {
    number(value).and_then(|value| {
        if value.is_finite() && value.fract() == 0.0 {
            Some(value as i64)
        } else {
            None
        }
    })
}

fn text(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string)
}

/// Small HTML summary cleaner. TVMaze descriptions contain trusted markup but
/// the frontend expects plain text.
pub(crate) fn strip_html(value: &str) -> String {
    let mut output = String::with_capacity(value.len());
    let mut inside_tag = false;
    for character in value.chars() {
        match character {
            '<' => {
                inside_tag = true;
                if !output.ends_with(' ') {
                    output.push(' ');
                }
            }
            '>' if inside_tag => {
                inside_tag = false;
                output.push(' ');
            }
            _ if !inside_tag => output.push(character),
            _ => {}
        }
    }
    output.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn normalize_episode(raw: &Value) -> Option<Value> {
    let season = integer(raw.get("season"))?;
    let episode_number = integer(raw.get("number"))?;
    Some(json!({
        "id": raw.get("id").cloned().unwrap_or(Value::Null),
        "name": raw.get("name").and_then(Value::as_str).unwrap_or("Episode"),
        "overview": strip_html(raw.get("summary").and_then(Value::as_str).unwrap_or("")),
        "season_number": season,
        "episode_number": episode_number,
        "air_date": raw.get("airdate").and_then(Value::as_str),
        "still_path": raw.get("image").and_then(|image| image.get("medium")).and_then(Value::as_str),
        "vote_average": raw.get("rating").and_then(|rating| rating.get("average")).and_then(num).unwrap_or(0.0),
        "runtime": raw.get("runtime").and_then(num),
    }))
}

fn normalize_season(raw: &Value) -> Option<Value> {
    let season_number = integer(raw.get("number"))?;
    Some(json!({
        "id": raw.get("id").cloned().unwrap_or(Value::Null),
        "season_number": season_number,
        "episode_count": integer(raw.get("episodeOrder")).unwrap_or(0),
        "name": text(raw.get("name")).unwrap_or_else(|| format!("Season {}", season_number)),
        "air_date": raw.get("premiereDate").and_then(Value::as_str),
        "poster_path": raw.get("image").and_then(|image| image.get("medium")).and_then(Value::as_str),
    }))
}

fn seasons_from_episodes(episodes: &[Value]) -> Vec<Value> {
    let mut counts: Vec<(u64, u64)> = Vec::new();
    for episode in episodes {
        let season = episode["season_number"].as_f64().unwrap_or_default();
        if season < 1.0 {
            continue;
        }
        let season = season as u64;
        if let Some((_, count)) = counts.iter_mut().find(|(number, _)| *number == season) {
            *count += 1;
        } else {
            counts.push((season, 1));
        }
    }
    counts
        .into_iter()
        .map(|(number, count)| {
            json!({
                "season_number": number,
                "episode_count": count,
                "name": format!("Season {number}"),
            })
        })
        .collect()
}

/// Normalize a raw TVMaze show into the existing TMDB-like shape.
pub(crate) fn normalize_show(
    raw: &Value,
    episodes: Option<&[Value]>,
    seasons: Option<&[Value]>,
) -> Option<Value> {
    let id = raw.get("id").and_then(Value::as_u64)?;
    if id == 0 {
        return None;
    }
    let title = text(raw.get("name")).unwrap_or_else(|| "Untitled".into());
    let genre_names: Vec<String> = raw
        .get("genres")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|genre| !genre.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();
    let genre_ids = tv_genre_ids(&genre_names);
    let genres: Vec<Value> = genre_names
        .iter()
        .filter_map(|name| {
            tv_genre_ids(std::slice::from_ref(name))
                .first()
                .map(|id| json!({ "id": id, "name": name }))
        })
        .collect();
    let country = raw
        .get("network")
        .and_then(|network| network.get("country"))
        .or_else(|| {
            raw.get("webChannel")
                .and_then(|channel| channel.get("country"))
        })
        .and_then(|country| country.get("name"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|country| !country.is_empty());
    let imdb = raw
        .get("externals")
        .and_then(|externals| externals.get("imdb"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|imdb| imdb.starts_with("tt"));
    let episode_values = episodes.map(|values| values.to_vec()).unwrap_or_default();
    let season_values = seasons.map(|values| values.to_vec()).unwrap_or_default();
    let regular_episode_count = episode_values
        .iter()
        .filter(|episode| episode["season_number"].as_f64().unwrap_or_default() >= 1.0)
        .count() as u64;

    let mut object = Map::new();
    object.insert("id".into(), Value::String(format!("tvmaze:{id}")));
    object.insert("source".into(), Value::String("tvmaze".into()));
    if let Some(imdb) = imdb {
        object.insert("imdb_id".into(), Value::String(imdb.to_string()));
    }
    object.insert("title".into(), Value::String(title.clone()));
    object.insert("name".into(), Value::String(title));
    object.insert(
        "overview".into(),
        Value::String(strip_html(
            raw.get("summary").and_then(Value::as_str).unwrap_or(""),
        )),
    );
    object.insert(
        "poster_path".into(),
        raw.get("image")
            .and_then(|image| image.get("medium"))
            .and_then(Value::as_str)
            .map(|value| Value::String(value.to_string()))
            .unwrap_or(Value::Null),
    );
    object.insert(
        "backdrop_path".into(),
        raw.get("image")
            .and_then(|image| image.get("original"))
            .and_then(Value::as_str)
            .map(|value| Value::String(value.to_string()))
            .unwrap_or(Value::Null),
    );
    if let Some(premiered) = raw.get("premiered").and_then(Value::as_str) {
        object.insert(
            "first_air_date".into(),
            Value::String(premiered.to_string()),
        );
    }
    object.insert(
        "vote_average".into(),
        json!(raw
            .get("rating")
            .and_then(|rating| rating.get("average"))
            .and_then(num)
            .unwrap_or(0.0)),
    );
    object.insert("media_type".into(), Value::String("tv".into()));
    object.insert("genre_names".into(), json!(genre_names));
    object.insert("genre_ids".into(), json!(genre_ids));
    object.insert("genres".into(), Value::Array(genres));
    object.insert(
        "runtime".into(),
        raw.get("averageRuntime")
            .or_else(|| raw.get("runtime"))
            .and_then(num)
            .map(Value::from)
            .unwrap_or(Value::Null),
    );
    object.insert(
        "status".into(),
        Value::String(
            raw.get("status")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string(),
        ),
    );
    object.insert("tagline".into(), Value::String(String::new()));
    object.insert("belongs_to_collection".into(), Value::Null);
    object.insert(
        "origin_country".into(),
        json!(country.map(|value| vec![value])),
    );
    object.insert("cast".into(), Value::Array(Vec::new()));
    object.insert(
        "number_of_seasons".into(),
        json!(season_values.len() as u64),
    );
    object.insert("number_of_episodes".into(), json!(regular_episode_count));
    object.insert("seasons".into(), Value::Array(season_values));
    object.insert("episodes".into(), Value::Array(episode_values));
    object.insert("trailer".into(), Value::Null);
    Some(Value::Object(object))
}

#[cfg(test)]
#[path = "tvmaze_tests.rs"]
mod tests;
