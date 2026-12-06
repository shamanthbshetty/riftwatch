//! Shared media reachability probe.
//!
//! Some upstream players keep serving a perfectly valid master + variant
//! playlist while their *segment* host is blocked (Cloudflare answers with a
//! "Website Access Blocked" page). The player then sits at `readyState 0` for
//! ~30s before it gives up and fails over, which is what users see as
//! "Anikoto / Megaplay isn't working".
//!
//! Probing the first real segment before a source is handed to the app lets us
//! drop those dead sources up front. The probe is deliberately tri-state: only
//! a source that is *provably* dead is rejected, a flaky connection is kept
//! (the player has its own recovery path for that).

use reqwest::header::{HeaderMap, HeaderValue, ORIGIN, RANGE, REFERER, USER_AGENT};
use serde_json::Value;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Health {
    /// The media is reachable.
    Alive,
    /// The upstream explicitly refused the media (HTTP error / block page).
    Dead,
    /// The probe could not tell (network error, timeout, unexpected shape).
    Unknown,
}

const STEP_TIMEOUT: Duration = Duration::from_secs(4);
const TOTAL_TIMEOUT: Duration = Duration::from_secs(9);

/// Probe a media proxy URL such as
/// `/api/movies/m3u8-proxy?url=<upstream>&referer=<ref>&origin=<origin>`.
pub async fn probe_proxy_url(client: &reqwest::Client, proxy_url: &str) -> Health {
    let Ok(parsed) = url::Url::parse(&format!("http://local{proxy_url}")) else {
        return Health::Unknown;
    };
    let param = |key: &str| {
        parsed
            .query_pairs()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.into_owned())
    };
    let Some(upstream) = param("url").filter(|u| !u.is_empty()) else {
        return Health::Unknown;
    };
    let referer = param("referer").filter(|r| !r.is_empty());
    let origin = param("origin").filter(|o| !o.is_empty()).or_else(|| {
        referer
            .as_deref()
            .and_then(|r| url::Url::parse(r).ok())
            .map(|u| format!("{}://{}", u.scheme(), u.host_str().unwrap_or("")))
    });
    let ua_override = param("ua");

    let mut headers = HeaderMap::new();
    if let Some(r) = referer.as_deref() {
        if let Ok(v) = HeaderValue::from_str(r) {
            headers.insert(REFERER, v);
        }
    }
    if let Some(o) = origin.as_deref() {
        if let Ok(v) = HeaderValue::from_str(o) {
            headers.insert(ORIGIN, v);
        }
    }
    if let Some(ua) = ua_override.as_deref() {
        if let Ok(v) = HeaderValue::from_str(ua) {
            headers.insert(USER_AGENT, v);
        }
    }

    let is_mp4 = upstream.to_ascii_lowercase().contains(".mp4");
    let probe = async {
        let mut req = client.get(&upstream).headers(headers.clone());
        if is_mp4 {
            req = req.header(RANGE, "bytes=0-1023");
        }
        let res = match req.timeout(STEP_TIMEOUT).send().await {
            Ok(r) => r,
            Err(_) => return Health::Unknown,
        };
        if !res.status().is_success() {
            return Health::Dead;
        }
        let status = res.status().as_u16();
        let bytes = match res.bytes().await {
            Ok(b) => b,
            Err(_) => return Health::Unknown,
        };
        if is_mp4 {
            return classify_body(status, &bytes, true);
        }

        // HLS: master -> first variant -> first segment.
        let master = String::from_utf8_lossy(&bytes);
        let Some(variant_line) = first_line(&master) else {
            // Not a playlist — could be a plain media file. Undecidable.
            return Health::Unknown;
        };
        let variant_url = match url::Url::parse(&variant_line)
            .or_else(|_| url::Url::parse(&upstream).and_then(|u| u.join(&variant_line)))
        {
            Ok(u) => u,
            Err(_) => return Health::Unknown,
        };
        let vres = match client
            .get(variant_url.clone())
            .headers(headers.clone())
            .timeout(STEP_TIMEOUT)
            .send()
            .await
        {
            Ok(r) => r,
            Err(_) => return Health::Unknown,
        };
        if !vres.status().is_success() {
            return Health::Dead;
        }
        let variant = match vres.text().await {
            Ok(t) => t,
            Err(_) => return Health::Unknown,
        };
        let Some(segment_line) = first_line(&variant) else {
            return Health::Unknown;
        };
        let segment_url =
            match url::Url::parse(&segment_line).or_else(|_| variant_url.join(&segment_line)) {
                Ok(u) => u,
                Err(_) => return Health::Unknown,
            };
        let sres = match client
            .get(segment_url)
            .headers(headers.clone())
            .header(RANGE, "bytes=0-1023")
            .timeout(STEP_TIMEOUT)
            .send()
            .await
        {
            Ok(r) => r,
            Err(_) => return Health::Unknown,
        };
        if !sres.status().is_success() {
            return Health::Dead;
        }
        let status = sres.status().as_u16();
        let bytes = match sres.bytes().await {
            Ok(b) => b,
            Err(_) => return Health::Unknown,
        };
        classify_body(status, &bytes, false)
    };

    tokio::time::timeout(TOTAL_TIMEOUT, probe)
        .await
        .unwrap_or(Health::Unknown)
}

/// First non-comment, non-empty line of a playlist.
fn first_line(text: &str) -> Option<String> {
    text.lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with('#'))
        .map(str::to_string)
}

fn classify_body(status: u16, body: &[u8], is_mp4: bool) -> Health {
    if !(200..300).contains(&status) {
        return Health::Dead;
    }
    if is_mp4 {
        let head = &body[..body.len().min(16)];
        return if head.windows(4).any(|w| w == b"ftyp") {
            Health::Alive
        } else {
            Health::Dead
        };
    }
    let head = &body[..body.len().min(1024)];
    let lower = String::from_utf8_lossy(head).to_ascii_lowercase();
    let html_block = head.starts_with(b"<!DOCTYPE")
        || head.starts_with(b"<html")
        || lower.contains("website access blocked")
        || lower.contains("access denied")
        || lower.contains("error code:");
    if html_block {
        Health::Dead
    } else {
        Health::Alive
    }
}

/// Convenience wrapper for source objects shaped like the app's stream list:
/// `{ "sourceName": ..., "streamUrl": "/api/movies/m3u8-proxy?..." }`.
pub async fn probe_source(client: &reqwest::Client, source: &Value) -> Health {
    match source["streamUrl"].as_str().filter(|s| !s.is_empty()) {
        Some(url) => probe_proxy_url(client, url).await,
        // Embed-only sources have nothing to probe.
        None => Health::Unknown,
    }
}

#[cfg(test)]
#[path = "media_probe_tests.rs"]
mod tests;
