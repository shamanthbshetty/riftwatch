// Movie stream providers — VidSrc embeds + VidLink JSON API
// (port of src/lib/movie-providers.ts). Owned by the movies migration.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde_json::{json, Value};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use xsalsa20poly1305::aead::{Aead, KeyInit};
use xsalsa20poly1305::{Key, Nonce, XSalsa20Poly1305};

use crate::config;
use crate::subtitles::{resolve_tracks, RawTrack};

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36";

// encodeURIComponent leaves alphanumerics and `-_.!~*'()` alone.
const COMPONENT_SET: &percent_encoding::AsciiSet = &percent_encoding::NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');

fn encode_component(s: &str) -> String {
    percent_encoding::utf8_percent_encode(s, COMPONENT_SET).to_string()
}

#[derive(Default)]
struct VidLink {
    stream_url: Option<String>,
    subtitles: Vec<Value>,
}

async fn get_vidlink_stream(
    client: &reqwest::Client,
    tmdb_id: u32,
    media_type: &str,
    season: Option<i64>,
    episode: Option<i64>,
) -> VidLink {
    let path = if media_type == "tv" {
        format!(
            "tv/{}/{}/{}",
            tmdb_id,
            season.unwrap_or(0),
            episode.unwrap_or(0)
        )
    } else {
        format!("movie/{}", tmdb_id)
    };
    let key = config::env_str("VIDLINK_KEY", "");
    let key_q = if key.is_empty() {
        String::new()
    } else {
        format!("?key={}", key)
    };
    let url = format!("https://vidlink.pro/{}{}", path, key_q);

    // Don't let a slow upstream block the whole page.
    let res = match client
        .get(&url)
        .header("User-Agent", UA)
        .header("Accept", "application/json")
        .timeout(Duration::from_secs(5))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        _ => return VidLink::default(),
    };
    let data = match res.json::<Value>().await {
        Ok(d) => d,
        Err(_) => return VidLink::default(),
    };

    let sources = data
        .get("sources")
        .and_then(|s| s.as_array())
        .cloned()
        .unwrap_or_default();
    let m3u8 = sources
        .iter()
        .find(|s| {
            s["isM3U8"].as_bool() == Some(true) || s["url"].as_str().unwrap_or("").contains(".m3u8")
        })
        .or_else(|| sources.first());
    let stream_url = m3u8
        .and_then(|s| s["url"].as_str())
        .filter(|u| !u.is_empty())
        .map(String::from);

    // VidLink gives a `lang` field ("en", "English", "Arabic"). Truncating it
    // to two characters produced "sp" for Spanish and "ge" for German, so
    // derive a proper BCP-47 tag instead.
    let mut raw_tracks: Vec<RawTrack> = Vec::new();
    if let Some(arr) = data.get("subtitles").and_then(|s| s.as_array()) {
        for s in arr {
            let url = s["url"].as_str().unwrap_or("");
            if url.is_empty() {
                continue;
            }
            let label = s["name"]
                .as_str()
                .filter(|v| !v.is_empty())
                .or_else(|| s["lang"].as_str().filter(|v| !v.is_empty()))
                .unwrap_or("Subtitles");
            let lang = s["lang"]
                .as_str()
                .filter(|v| !v.is_empty())
                .map(|v| v.to_string());
            raw_tracks.push(RawTrack::new(label, url, lang, None));
        }
    }
    let subtitles = resolve_tracks(client, raw_tracks).await;

    VidLink {
        stream_url,
        subtitles,
    }
}

/// The key VidLink's own player bakes into its WASM. It is shipped to every
/// browser, so it is a public client constant, not a user credential.
const VIDLINK_PUBLIC_KEY: [u8; 32] = [
    0xc7, 0x51, 0x36, 0xc5, 0x66, 0x8b, 0xbf, 0xe6, 0x5a, 0x7e, 0xca, 0xd4, 0x31, 0xa7, 0x45, 0xdb,
    0x68, 0xb5, 0xf3, 0x81, 0x55, 0x5b, 0x38, 0xd8, 0xf6, 0xc6, 0x99, 0x44, 0x9c, 0xf1, 0x1f, 0xcd,
];

/// Build the short-lived token VidLink's own player sends with its stream API
/// call: secretbox(tmdbId || big-endian expiry, zero nonce) with the public
/// key above, encoded as unpadded base64url. Expiry is now + 120 seconds.
fn vidlink_token(tmdb_id: u32) -> String {
    let expiry = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        + 120;
    vidlink_token_with_expiry(tmdb_id, expiry)
}

fn vidlink_token_with_expiry(tmdb_id: u32, expiry: u64) -> String {
    let mut payload = tmdb_id.to_string().into_bytes();
    payload.extend_from_slice(&expiry.to_be_bytes());
    let cipher = XSalsa20Poly1305::new(Key::from_slice(&VIDLINK_PUBLIC_KEY));
    let encrypted = cipher
        .encrypt(Nonce::from_slice(&[0u8; 24]), payload.as_slice())
        .unwrap_or_default();
    // xsalsa20poly1305's combined output is already tag||ciphertext — the
    // same layout NaCl secretbox uses. The player sends a zero nonce first.
    let mut boxed = vec![0u8; 24];
    boxed.extend_from_slice(&encrypted);
    URL_SAFE_NO_PAD.encode(boxed)
}

/// Direct MP4 + subtitles from VidLink's keyless stream API. Returns the
/// proxied stream URL and language-tagged subtitle tracks, or None when the
/// title has no playable source.
fn vidlink_paths(
    token: &str,
    tmdb_id: u32,
    media_type: &str,
    season: Option<i64>,
    episode: Option<i64>,
) -> (String, String) {
    if media_type == "tv" {
        let s = season.unwrap_or(1);
        let e = episode.unwrap_or(1);
        (
            format!("/api/b/tv/{token}/{s}/{e}"),
            format!("/tv/{tmdb_id}/{s}/{e}"),
        )
    } else {
        (format!("/api/b/movie/{token}"), format!("/movie/{tmdb_id}"))
    }
}

async fn get_vidlink_direct(
    client: &reqwest::Client,
    tmdb_id: u32,
    media_type: &str,
    season: Option<i64>,
    episode: Option<i64>,
) -> Option<(String, Vec<Value>)> {
    let token = vidlink_token(tmdb_id);
    let (api_path, page_path) = vidlink_paths(&token, tmdb_id, media_type, season, episode);

    let response = client
        .get(format!("https://vidlink.pro{api_path}?multiLang=0"))
        .header("User-Agent", UA)
        .header("Accept", "application/json")
        .header("Origin", "https://vidlink.pro")
        .header("Referer", format!("https://vidlink.pro{page_path}"))
        .header("X-Playback-Environment", "standard")
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .ok()?;
    if !response.status().is_success() {
        return None;
    }
    let data: Value = response.json().await.ok()?;
    let stream = data.get("stream")?;

    // Prefer the highest available direct MP4 rendition.
    let mut best: Option<(u32, String)> = None;
    if let Some(qualities) = stream.get("qualities").and_then(|q| q.as_object()) {
        for (resolution, info) in qualities {
            if info.get("type").and_then(|t| t.as_str()) != Some("mp4") {
                continue;
            }
            let Some(url) = info.get("url").and_then(|u| u.as_str()) else {
                continue;
            };
            if url.is_empty() {
                continue;
            }
            let height: u32 = resolution.parse().unwrap_or(0);
            if best.as_ref().is_none_or(|(h, _)| height > *h) {
                best = Some((height, url.to_string()));
            }
        }
    }
    let direct_url = best?.1;
    // This CDN's WAF returns 428 for browser-like User-Agents; an empty one is
    // served normally, so ask the proxy to send none.
    let stream_url = format!(
        "/api/movies/mp4-proxy?url={}&ua=",
        encode_component(&direct_url)
    );

    let mut raw_tracks = Vec::new();
    if let Some(captions) = stream.get("captions").and_then(|c| c.as_array()) {
        for caption in captions {
            let Some(url) = caption.get("url").and_then(|u| u.as_str()) else {
                continue;
            };
            if url.is_empty() {
                continue;
            }
            let label = caption
                .get("language")
                .and_then(|l| l.as_str())
                .unwrap_or("Subtitles")
                .to_string();
            raw_tracks.push(RawTrack::new(label, url, None, None));
        }
    }
    let subtitles = resolve_tracks(client, raw_tracks).await;
    Some((stream_url, subtitles))
}

/// Returns `{ "sources": [...], "subtitles": [...] }` in the same shape the
/// TS `getMovieStream` produced.
pub async fn get_movie_stream(
    client: &reqwest::Client,
    tmdb_id: u32,
    media_type: &str,
    season: Option<i64>,
    episode: Option<i64>,
) -> Result<Value, String> {
    let mut sources: Vec<Value> = Vec::new();
    let mut subtitles: Vec<Value> = Vec::new();

    // Keyless direct stream first. This is what makes movies and TV use our
    // own VideoPlayer (seek, quality, subtitles, saved position) instead of a
    // third-party iframe. Iframe embeds stay as a fallback for when upstream
    // has no direct source.
    if let Some((stream_url, tracks)) =
        get_vidlink_direct(client, tmdb_id, media_type, season, episode).await
    {
        sources.push(json!({
            "name": "VidLink",
            "streamUrl": stream_url,
            "source": "vidlink",
        }));
        subtitles.extend(tracks);
    }

    // Legacy key-based JSON API, kept as a fallback for setups that already
    // have a registered VidLink key configured.
    if sources.is_empty() && !config::env_str("VIDLINK_KEY", "").is_empty() {
        let vidlink = get_vidlink_stream(client, tmdb_id, media_type, season, episode).await;
        if let Some(stream_url) = vidlink.stream_url {
            sources.push(json!({
                "name": "VidLink",
                "streamUrl": format!(
                    "/api/movies/m3u8-proxy?url={}",
                    encode_component(&stream_url)
                ),
                "source": "vidlink",
            }));
            if !vidlink.subtitles.is_empty() {
                subtitles.extend(vidlink.subtitles);
            }
        }
    }

    // Official VidSrc domains + mirrors — kept as separate entries so one
    // domain dying doesn't take the whole provider down.
    // Override without editing source:
    //   VIDSRC_DOMAINS=https://vidsrc.sh,https://vidsrc2.ru,https://new-mirror.to
    let domains = config::env_list(
        "VIDSRC_DOMAINS",
        &[
            "https://vidsrc.sh",
            "https://vidsrc2.ru",
            "https://vidsrc.ir",
            "https://vsembed.su",
        ],
    );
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
                season.unwrap_or(0),
                episode.unwrap_or(0)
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

    Ok(json!({ "sources": sources, "subtitles": subtitles }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn component_encoding_matches_encode_uri_component() {
        assert_eq!(encode_component("a b"), "a%20b");
        assert_eq!(encode_component("a/b"), "a%2Fb");
        assert_eq!(encode_component("a-b_c.d!~*'()"), "a-b_c.d!~*'()");
    }

    #[test]
    fn vidlink_token_uses_a_zero_nonce() {
        let token = vidlink_token_with_expiry(42, 1234);
        let prefix = URL_SAFE_NO_PAD.decode(&token[..32]).unwrap();
        assert_eq!(prefix, vec![0u8; 24]);
    }

    #[test]
    fn vidlink_token_contains_the_id_and_expiry() {
        let expiry = 1_700_000_000_u64;
        let token = vidlink_token_with_expiry(42, expiry);
        let boxed = URL_SAFE_NO_PAD.decode(token).unwrap();
        let cipher = XSalsa20Poly1305::new(Key::from_slice(&VIDLINK_PUBLIC_KEY));
        let payload = cipher
            .decrypt(Nonce::from_slice(&[0u8; 24]), boxed[24..].as_ref())
            .unwrap();
        assert_eq!(&payload[..2], b"42");
        assert_eq!(u64::from_be_bytes(payload[2..].try_into().unwrap()), expiry);
    }

    #[test]
    fn vidlink_token_is_unpadded_base64url() {
        let token = vidlink_token_with_expiry(42, 1234);
        assert!(!token.contains('='));
        assert!(!token.contains('+'));
        assert!(!token.contains('/'));
    }

    #[test]
    fn movie_paths_include_only_the_movie_id() {
        let (api, page) = vidlink_paths("token", 42, "movie", Some(1), Some(2));
        assert_eq!(api, "/api/b/movie/token");
        assert_eq!(page, "/movie/42");
    }

    #[test]
    fn tv_paths_include_season_and_episode() {
        let (api, page) = vidlink_paths("token", 42, "tv", Some(2), Some(3));
        assert_eq!(api, "/api/b/tv/token/2/3");
        assert_eq!(page, "/tv/42/2/3");
    }

    #[test]
    fn tv_paths_default_to_the_first_episode() {
        let (api, page) = vidlink_paths("token", 42, "tv", None, None);
        assert_eq!(api, "/api/b/tv/token/1/1");
        assert_eq!(page, "/tv/42/1/1");
    }
}
