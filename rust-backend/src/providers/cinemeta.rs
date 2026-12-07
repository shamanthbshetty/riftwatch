// Stremio Cinemeta adapter.
//
// Cinemeta is intentionally used as an independent metadata source rather
// than as a stream source. It exposes IMDb and TMDB IDs, artwork, trailers and
// (for series) episode metadata.

use serde_json::{json, Map, Value};
use std::time::Duration;

use crate::genre::{movie_genre_ids, tv_genre_ids};
use crate::media_id::MediaKind;
use crate::upstream::{Service, Upstream, UpstreamError};

const DETAILS_FRESH: Duration = Duration::from_secs(6 * 60 * 60);
const DETAILS_STALE: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const SEARCH_FRESH: Duration = Duration::from_secs(10 * 60);
const SEARCH_STALE: Duration = Duration::from_secs(60 * 60);
const TOP_FRESH: Duration = Duration::from_secs(30 * 60);
const TOP_STALE: Duration = Duration::from_secs(6 * 60 * 60);

fn catalog_name(kind: MediaKind) -> &'static str {
    match kind {
        MediaKind::Movie => "movie",
        MediaKind::Tv => "series",
    }
}

fn base(base: &str) -> &str {
    base.trim_end_matches('/')
}

/// Fetch one title by IMDb ID.
pub async fn details(
    upstream: &Upstream,
    base_url: &str,
    kind: MediaKind,
    imdb_id: &str,
) -> Result<Value, UpstreamError> {
    let imdb_id = imdb_id.trim();
    if !imdb_id.starts_with("tt") {
        return Err(UpstreamError::invalid_json(Service::Cinemeta, base_url));
    }
    let url = format!(
        "{}/meta/{}/{}.json",
        base(base_url),
        catalog_name(kind),
        urlencoding::encode(imdb_id)
    );
    let payload = upstream
        .get_json_cached(Service::Cinemeta, &url, DETAILS_FRESH, DETAILS_STALE)
        .await?;
    let raw = payload
        .get("meta")
        .filter(|meta| meta.is_object())
        .ok_or_else(|| UpstreamError::invalid_json(Service::Cinemeta, &url))?;
    normalize_meta(raw, kind).ok_or_else(|| UpstreamError::invalid_json(Service::Cinemeta, &url))
}

/// Search Cinemeta's movie or series catalogue.
pub async fn search(
    upstream: &Upstream,
    base_url: &str,
    kind: MediaKind,
    query: &str,
) -> Result<Vec<Value>, UpstreamError> {
    let query = query.trim();
    if query.is_empty() {
        return Ok(Vec::new());
    }
    let url = format!(
        "{}/catalog/{}/top/search={}.json",
        base(base_url),
        catalog_name(kind),
        urlencoding::encode(query)
    );
    let payload = upstream
        .get_json_cached(Service::Cinemeta, &url, SEARCH_FRESH, SEARCH_STALE)
        .await?;
    let metas = payload
        .get("metas")
        .and_then(Value::as_array)
        .ok_or_else(|| UpstreamError::invalid_json(Service::Cinemeta, &url))?;
    Ok(metas
        .iter()
        .filter_map(|meta| normalize_meta(meta, kind))
        .collect())
}

/// Fetch Cinemeta's current top catalogue.
pub async fn top(
    upstream: &Upstream,
    base_url: &str,
    kind: MediaKind,
) -> Result<Vec<Value>, UpstreamError> {
    let url = format!("{}/catalog/{}/top.json", base(base_url), catalog_name(kind));
    let payload = upstream
        .get_json_cached(Service::Cinemeta, &url, TOP_FRESH, TOP_STALE)
        .await?;
    let metas = payload
        .get("metas")
        .and_then(Value::as_array)
        .ok_or_else(|| UpstreamError::invalid_json(Service::Cinemeta, &url))?;
    Ok(metas
        .iter()
        .filter_map(|meta| normalize_meta(meta, kind))
        .collect())
}

fn strings(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|item| !item.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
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

fn release_date(raw: &Value) -> Option<String> {
    if let Some(released) = raw.get("released").and_then(Value::as_str) {
        let released = released.trim();
        if released.len() >= 10 && released.as_bytes()[4] == b'-' {
            return Some(released[..10].to_string());
        }
        if let Ok(year) = released.parse::<u32>() {
            if year >= 1888 {
                return Some(format!("{year:04}-01-01"));
            }
        }
    }
    let info = raw
        .get("releaseInfo")
        .or_else(|| raw.get("year"))
        .and_then(Value::as_str)?
        .trim();
    let year = info.get(..4).and_then(|value| value.parse::<u32>().ok())?;
    (year >= 1888).then(|| format!("{year:04}-01-01"))
}

fn runtime(raw: &Value) -> Option<u32> {
    let runtime = raw.get("runtime").and_then(Value::as_str)?.trim();
    let digits: String = runtime.chars().take_while(char::is_ascii_digit).collect();
    (!digits.is_empty()).then(|| digits.parse().ok()).flatten()
}

fn imdb_id(raw: &Value) -> Option<String> {
    raw.get("imdb_id")
        .or_else(|| raw.get("id"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|id| id.starts_with("tt") && id.len() >= 7 && id.len() <= 10)
        .map(str::to_string)
}

fn trailer(raw: &Value) -> Option<Value> {
    if let Some(youtube_id) = raw
        .get("trailerStreams")
        .and_then(Value::as_array)
        .and_then(|items| {
            items
                .iter()
                .find_map(|item| item.get("ytId").and_then(Value::as_str))
        })
        .filter(|id| !id.is_empty())
    {
        return Some(json!({
            "id": youtube_id,
            "site": "youtube",
            "source": "cinemeta",
        }));
    }
    raw.get("trailers")
        .and_then(Value::as_array)
        .and_then(|items| {
            items
                .iter()
                .find_map(|item| item.get("source").and_then(Value::as_str))
        })
        .filter(|id| !id.is_empty())
        .map(|id| {
            json!({
                "id": id,
                "site": "youtube",
                "source": "cinemeta",
            })
        })
}

fn episodes(raw: &Value) -> Vec<Value> {
    raw.get("videos")
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|episode| {
                    let season = integer(episode.get("season"))?;
                    let episode_number = integer(
                        episode
                            .get("episode")
                            .or_else(|| episode.get("number")),
                    )?;
                    Some(json!({
                        "id": episode.get("id").cloned().unwrap_or(Value::Null),
                        "name": episode.get("name").and_then(Value::as_str).unwrap_or("Episode"),
                        "overview": episode.get("overview").or_else(|| episode.get("description")).and_then(Value::as_str).unwrap_or(""),
                        "season_number": season,
                        "episode_number": episode_number,
                        "air_date": episode.get("released").or_else(|| episode.get("firstAired")).and_then(Value::as_str).and_then(|value| value.get(..10)).map(str::to_string),
                        "still_path": episode.get("thumbnail").and_then(Value::as_str),
                        "vote_average": episode.get("rating").and_then(num).unwrap_or(0.0),
                    }))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn seasons(episodes: &[Value]) -> Vec<Value> {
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

/// Normalize a raw Cinemeta `meta` object into the existing TMDB-like shape.
pub(crate) fn normalize_meta(raw: &Value, kind: MediaKind) -> Option<Value> {
    if !raw.is_object() {
        return None;
    }
    let imdb = imdb_id(raw)?;
    let title = raw
        .get("name")
        .or_else(|| raw.get("title"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .unwrap_or("Untitled");
    let genre_names = {
        let mut names = strings(raw.get("genres").or_else(|| raw.get("genre")));
        names.dedup();
        names
    };
    let genre_ids = match kind {
        MediaKind::Movie => movie_genre_ids(&genre_names),
        MediaKind::Tv => tv_genre_ids(&genre_names),
    };
    let genres: Vec<Value> = genre_names
        .iter()
        .zip(genre_ids.iter())
        .map(|(name, id)| json!({ "id": id, "name": name }))
        .collect();
    let episode_values = episodes(raw);
    let season_values = seasons(&episode_values);
    let regular_episode_count = episode_values
        .iter()
        .filter(|episode| episode["season_number"].as_f64().unwrap_or_default() >= 1.0)
        .count() as u64;
    let cast_names = strings(raw.get("cast"));
    let cast: Vec<Value> = cast_names
        .into_iter()
        .enumerate()
        .map(|(index, name)| {
            json!({
                "id": index,
                "name": name,
                "character": "",
                "profile_path": Value::Null,
            })
        })
        .collect();
    let country = raw
        .get("country")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|country| !country.is_empty());
    let date = release_date(raw);

    let mut object = Map::new();
    object.insert("id".into(), Value::String(format!("imdb:{imdb}")));
    object.insert("source".into(), Value::String("cinemeta".into()));
    object.insert("imdb_id".into(), Value::String(imdb));
    if let Some(tmdb_id) = raw.get("moviedb_id").and_then(Value::as_u64) {
        object.insert("tmdb_id".into(), Value::from(tmdb_id));
    }
    object.insert("title".into(), Value::String(title.to_string()));
    if kind == MediaKind::Tv {
        object.insert("name".into(), Value::String(title.to_string()));
    }
    object.insert(
        "overview".into(),
        Value::String(
            raw.get("description")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim()
                .to_string(),
        ),
    );
    object.insert(
        "poster_path".into(),
        raw.get("poster")
            .and_then(Value::as_str)
            .map(|value| Value::String(value.to_string()))
            .unwrap_or(Value::Null),
    );
    object.insert(
        "backdrop_path".into(),
        raw.get("background")
            .and_then(Value::as_str)
            .map(|value| Value::String(value.to_string()))
            .unwrap_or(Value::Null),
    );
    if let Some(date) = date.clone() {
        let key = if kind == MediaKind::Movie {
            "release_date"
        } else {
            "first_air_date"
        };
        object.insert(key.into(), Value::String(date));
    }
    object.insert(
        "vote_average".into(),
        json!(number(raw.get("imdbRating")).unwrap_or(0.0)),
    );
    object.insert(
        "media_type".into(),
        Value::String(
            if kind == MediaKind::Movie {
                "movie"
            } else {
                "tv"
            }
            .into(),
        ),
    );
    object.insert("genre_names".into(), json!(genre_names));
    object.insert("genre_ids".into(), json!(genre_ids));
    object.insert("genres".into(), Value::Array(genres));
    object.insert(
        "runtime".into(),
        runtime(raw).map(Value::from).unwrap_or(Value::Null),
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
    object.insert("cast".into(), Value::Array(cast));
    object.insert(
        "number_of_seasons".into(),
        json!(season_values.len() as u64),
    );
    object.insert("number_of_episodes".into(), json!(regular_episode_count));
    object.insert("seasons".into(), Value::Array(season_values));
    object.insert("episodes".into(), Value::Array(episode_values));
    object.insert("trailer".into(), trailer(raw).unwrap_or(Value::Null));
    Some(Value::Object(object))
}

#[cfg(test)]
#[path = "cinemeta_tests.rs"]
mod tests;
