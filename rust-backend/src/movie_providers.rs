// Movie stream providers — VidSrc embeds.
//
// The custom video player used to be fed by VidLink's keyless direct API, but
// that API now caps out at 360/480p HEVC and returns junk landing-page URLs
// for most movies. The embed servers carry the 1080p releases, so movies and
// TV are offered through the in-app iframe player instead.

use serde_json::{json, Value};

use crate::config;

/// Embed sources for a TMDB movie or episode. Kept as separate entries so one
/// domain dying doesn't take the whole provider down.
///
/// Override without editing source:
///   VIDSRC_DOMAINS=https://vidsrc.sh,https://vidsrc2.ru,https://new-mirror.to
pub fn embed_sources(
    tmdb_id: u32,
    media_type: &str,
    season: Option<i64>,
    episode: Option<i64>,
) -> Vec<Value> {
    let domains = config::env_list(
        "VIDSRC_DOMAINS",
        &[
            "https://vidsrc.sh",
            "https://vidsrc2.ru",
            "https://vidsrc.ir",
            "https://vsembed.su",
        ],
    );
    let mut sources = Vec::new();
    for domain in &domains {
        let host = url::Url::parse(domain)
            .ok()
            .and_then(|u| u.host_str().map(String::from))
            .unwrap_or_else(|| domain.clone());
        let name = match host.as_str() {
            "vidsrc.sh" => "VidSrc".to_string(),
            "vidsrc2.ru" => "VidSrc Mirror".to_string(),
            "vidsrc.ir" => "VidSrc IR".to_string(),
            "vsembed.su" => "Vsembed".to_string(),
            _ => format!("VidSrc {}", host),
        };
        let mut source: String = host
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .collect::<String>()
            .to_lowercase();
        if source.is_empty() {
            source = "vidsrc".to_string();
        }
        let path = if media_type == "tv" {
            format!(
                "/embed/tv/{}/{}/{}",
                tmdb_id,
                season.unwrap_or(1),
                episode.unwrap_or(1)
            )
        } else {
            format!("/embed/movie/{}", tmdb_id)
        };
        sources.push(json!({
            "name": name,
            "embedUrl": format!("{}{}", domain, path),
            "source": source,
            "isEmbed": true,
        }));
    }
    sources
}

/// Returns `{ "sources": [...], "subtitles": [...] }` in the same shape the
/// TS `getMovieStream` produced.
pub async fn get_movie_stream(
    _client: &reqwest::Client,
    tmdb_id: u32,
    media_type: &str,
    season: Option<i64>,
    episode: Option<i64>,
) -> Result<Value, String> {
    let mut sources = embed_sources(tmdb_id, media_type, season, episode);
    // The provider `name` stays as the stable identity; the player shows the
    // branded label from `displayName` on its Server buttons.
    crate::routes::brand_sources(&mut sources);
    Ok(json!({ "sources": sources, "subtitles": [] }))
}

#[cfg(test)]
#[path = "movie_providers_tests.rs"]
mod tests;
