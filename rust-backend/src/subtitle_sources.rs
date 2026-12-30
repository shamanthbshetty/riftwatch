// Human-authored subtitle discovery from OpenSubtitles v3's public Stremio
// addon (keyless). Stream providers frequently ship Whisper/AI-generated
// captions; these are real SRT releases uploaded by fansub/release groups,
// tagged with the release format and download count so the best matching
// subtitle can be ranked first.
//
// Set SUBTITLES_API_URL to point at any compatible Stremio subtitle addon.

use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::config;
use crate::media_id::MediaKind;

const DEFAULT_BASE: &str = "https://opensubtitles-v3.strem.io";
const CACHE_TTL: Duration = Duration::from_secs(60 * 60);
const CACHE_MAX: usize = 100;
const MAX_TRACKS: usize = 10;

struct Entry {
    at: Instant,
    items: Vec<Value>,
}

static CACHE: LazyLock<Mutex<HashMap<String, Entry>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn cache_get(key: &str) -> Option<Vec<Value>> {
    let mut cache = CACHE.lock().unwrap_or_else(|p| p.into_inner());
    let entry = cache.get(key)?;
    if entry.at.elapsed() < CACHE_TTL {
        return Some(entry.items.clone());
    }
    cache.remove(key);
    None
}

fn cache_set(key: &str, items: Vec<Value>) {
    let mut cache = CACHE.lock().unwrap_or_else(|p| p.into_inner());
    if cache.len() >= CACHE_MAX {
        if let Some(oldest) = cache
            .iter()
            .min_by_key(|(_, e)| e.at)
            .map(|(k, _)| k.clone())
        {
            cache.remove(&oldest);
        }
    }
    cache.insert(
        key.to_string(),
        Entry {
            at: Instant::now(),
            items,
        },
    );
}

/// Build the Stremio-compatible subtitle addon URL for a title.
pub fn catalog_url(
    base: &str,
    imdb_id: &str,
    kind: MediaKind,
    season: Option<i64>,
    episode: Option<i64>,
) -> String {
    let base = base.trim_end_matches('/');
    match kind {
        MediaKind::Movie => format!("{base}/subtitles/movie/{imdb_id}.json"),
        MediaKind::Tv => {
            let s = season.unwrap_or(0);
            let e = episode.unwrap_or(0);
            format!("{base}/subtitles/series/{imdb_id}:{s}:{e}.json")
        }
    }
}

/// Higher is better: BluRay/WEB-DL human releases with many downloads win.
fn release_score(track: &Value, for_dub: bool) -> i64 {
    let text = format!(
        "{} {}",
        track["subtitleFileName"].as_str().unwrap_or(""),
        track["movieReleaseName"].as_str().unwrap_or("")
    )
    .to_ascii_lowercase();
    let format_bonus =
        if text.contains("remux") || text.contains("bluray") || text.contains("blu-ray") {
            1000
        } else if text.contains("web-dl")
            || text.contains("webdl")
            || text.contains("webrip")
            || text.contains("web rip")
        {
            800
        } else if text.contains("hdtv") || text.contains("hdrip") {
            600
        } else if text.contains("dvd") {
            400
        } else {
            100
        };
    // SDH / CC tracks are scripts of the English audio, which is what an
    // English dub needs (as opposed to translations of the Japanese dialogue).
    let dub_bonus = if for_dub
        && (text.contains("sdh")
            || text.contains("cc")
            || text.contains("dub")
            || text.contains("hearing impaired"))
    {
        300
    } else {
        0
    };
    let downloads = track["g"].as_i64().unwrap_or(0).clamp(0, 500);
    format_bonus + dub_bonus + downloads * 2
}

fn release_tag(track: &Value) -> Option<&'static str> {
    let text = format!(
        "{} {}",
        track["subtitleFileName"].as_str().unwrap_or(""),
        track["movieReleaseName"].as_str().unwrap_or("")
    )
    .to_ascii_lowercase();
    if text.contains("remux") || text.contains("bluray") || text.contains("blu-ray") {
        Some("BluRay")
    } else if text.contains("web-dl")
        || text.contains("webdl")
        || text.contains("webrip")
        || text.contains("web rip")
    {
        Some("WEB-DL")
    } else if text.contains("hdtv") || text.contains("hdrip") {
        Some("HDTV")
    } else if text.contains("dvd") {
        Some("DVD")
    } else {
        None
    }
}

/// Convert ranked OpenSubtitles entries into the player's track shape.
/// The proxy converts the upstream `.srt` to WebVTT on demand.
pub fn rank_entries(entries: &[Value], for_dub: bool) -> Vec<Value> {
    let mut english: Vec<&Value> = Vec::new();
    let mut other: Vec<&Value> = Vec::new();
    for entry in entries {
        let Some(_url) = entry["url"].as_str().filter(|u| !u.is_empty()) else {
            continue;
        };
        let lang = crate::subtitles::normalize_lang_code(entry["lang"].as_str().unwrap_or(""));
        if lang.as_deref() == Some("en") {
            english.push(entry);
        } else if lang.is_some() {
            other.push(entry);
        }
    }
    let cmp = |a: &&Value, b: &&Value| release_score(b, for_dub).cmp(&release_score(a, for_dub));
    english.sort_by(cmp);
    other.sort_by(cmp);
    let picked: Vec<&Value> = english
        .into_iter()
        .take(6)
        .chain(other.into_iter().take(MAX_TRACKS.saturating_sub(6)))
        .collect();

    picked
        .into_iter()
        .map(|entry| {
            let url = entry["url"].as_str().unwrap_or_default();
            let lang = crate::subtitles::normalize_lang_code(entry["lang"].as_str().unwrap_or(""))
                .unwrap_or_else(|| "und".to_string());
            let name = entry["subtitleFileName"].as_str().unwrap_or("");
            let lower = name.to_ascii_lowercase();
            let sdh =
                lower.contains("sdh") || lower.contains("cc") || lower.contains("hearing impaired");
            let lang_label = if lang == "en" {
                if sdh {
                    "English (SDH)"
                } else {
                    "English"
                }
            } else {
                // Capitalise the bare BCP-47 tag for non-English tracks.
                &lang.to_uppercase()
            };
            let mut label = format!("{lang_label} · OpenSubtitles");
            if let Some(format) = release_tag(entry) {
                label.push_str(&format!(" ({format})"));
            }
            let encoding = entry["SubEncoding"]
                .as_str()
                .map(|e| {
                    let lower = e.trim().to_ascii_lowercase();
                    if lower.contains("utf-8") || lower == "utf8" {
                        "utf-8"
                    } else if lower.contains("1252") || lower.contains("cp1252") {
                        "cp1252"
                    } else {
                        "utf-8"
                    }
                })
                .unwrap_or("utf-8");
            let proxy = format!(
                "/api/movies/subtitle-proxy?url={}&encoding={}",
                urlencoding::encode(url),
                encoding
            );
            let id = entry["id"]
                .as_str()
                .map(str::to_string)
                .or_else(|| entry["id"].as_i64().map(|v| v.to_string()))
                .unwrap_or_else(|| url.to_string());
            json!({
                "label": label,
                "url": proxy,
                "srclang": lang,
                "sha": format!("os:{id}"),
                "quality": "human",
            })
        })
        .collect()
}

/// Fetch human-authored subtitles for an IMDb ID. Never fails the stream
/// request: any network/JSON error simply yields an empty list.
pub async fn human_subtitles(
    client: &reqwest::Client,
    imdb_id: &str,
    kind: MediaKind,
    season: Option<i64>,
    episode: Option<i64>,
    for_dub: bool,
) -> Vec<Value> {
    if !imdb_id.starts_with("tt") || imdb_id.len() < 3 {
        return Vec::new();
    }
    let base = config::env_str("SUBTITLES_API_URL", DEFAULT_BASE);
    let url = catalog_url(&base, imdb_id, kind, season, episode);
    let entries = match cache_get(&url) {
        Some(entries) => entries,
        None => match tokio::time::timeout(Duration::from_secs(8), client.get(&url).send()).await {
            Ok(Ok(res)) if res.status().is_success() => {
                match tokio::time::timeout(Duration::from_secs(8), res.json::<Value>()).await {
                    Ok(Ok(payload)) => {
                        let list = payload["subtitles"].as_array().cloned().unwrap_or_default();
                        cache_set(&url, list.clone());
                        list
                    }
                    _ => return Vec::new(),
                }
            }
            _ => return Vec::new(),
        },
    };
    rank_entries(&entries, for_dub)
}

#[cfg(test)]
#[path = "subtitle_sources_tests.rs"]
mod tests;
