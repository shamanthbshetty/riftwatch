// Subtitle language detection and track validation.
//
// Providers describe subtitle tracks in every way imaginable:
//   * a non-standard 3-letter code in the file name ("track_1_eng.vtt"),
//   * a human label ("English", "Arabic (Forced)"),
//   * both,
//   * or nothing at all.
//
// The player picks a track by `srclang`, which has to be a valid BCP-47 tag
// ("en", "ar", ...). "eng" and "ara" are not valid, so Chrome never matches
// them and language-based selection silently fails. On top of that, some
// providers hand us tracks whose file is empty or contains no cues at all —
// picking those means the user presses "CC" and sees nothing.

use futures::future::join_all;
use serde_json::{json, Value};
use std::time::Duration;

use crate::safe_url::is_safe_url;

/// Tag used when we genuinely cannot tell what language a track is in.
pub const UNKNOWN_LANG: &str = "und";

/// How long to wait for a subtitle file while checking whether it works.
const PROBE_TIMEOUT: Duration = Duration::from_secs(4);
/// Subtitle files are text; anything bigger is not one.
const PROBE_MAX_BYTES: u64 = 2_000_000;
/// Never probe more than this many candidates at once.
const PROBE_MAX_TRACKS: usize = 12;

/// (needle, BCP-47 primary tag) for the codes and names we see upstream.
const LANG_TABLE: &[(&str, &str)] = &[
    // Full names — safe to match as a substring.
    ("english", "en"),
    ("arabic", "ar"),
    ("french", "fr"),
    ("german", "de"),
    ("spanish", "es"),
    ("castellano", "es"),
    ("italian", "it"),
    ("portuguese", "pt"),
    ("russian", "ru"),
    ("japanese", "ja"),
    ("korean", "ko"),
    ("chinese", "zh"),
    ("mandarin", "zh"),
    ("hindi", "hi"),
    ("turkish", "tr"),
    ("polish", "pl"),
    ("dutch", "nl"),
    ("persian", "fa"),
    ("farsi", "fa"),
    ("vietnamese", "vi"),
    ("thai", "th"),
    ("indonesian", "id"),
    ("hebrew", "he"),
    ("greek", "el"),
    ("czech", "cs"),
    ("swedish", "sv"),
    ("romanian", "ro"),
    ("ukrainian", "uk"),
    ("danish", "da"),
    ("finnish", "fi"),
    ("norwegian", "no"),
    ("hungarian", "hu"),
    ("bulgarian", "bg"),
    ("malay", "ms"),
    ("tagalog", "fil"),
    // ISO 639-2/B three-letter codes.
    ("eng", "en"),
    ("ara", "ar"),
    ("fre", "fr"),
    ("fra", "fr"),
    ("ger", "de"),
    ("deu", "de"),
    ("spa", "es"),
    ("ita", "it"),
    ("por", "pt"),
    ("rus", "ru"),
    ("jpn", "ja"),
    ("kor", "ko"),
    ("chi", "zh"),
    ("zho", "zh"),
    ("hin", "hi"),
    ("tur", "tr"),
    ("pol", "pl"),
    ("dut", "nl"),
    ("nld", "nl"),
    ("per", "fa"),
    ("fas", "fa"),
    ("vie", "vi"),
    ("tha", "th"),
    ("ind", "id"),
    ("heb", "he"),
    ("ell", "el"),
    ("gre", "el"),
    ("cze", "cs"),
    ("ces", "cs"),
    ("swe", "sv"),
    ("ron", "ro"),
    ("rum", "ro"),
    ("ukr", "uk"),
    ("dan", "da"),
    ("fin", "fi"),
    ("nor", "no"),
    ("hun", "hu"),
    ("bul", "bg"),
    ("msa", "ms"),
    ("may", "ms"),
    ("fil", "fil"),
    ("tgl", "fil"),
];

/// Normalise one raw code/name into a BCP-47 primary tag.
///
/// Accepts already-valid two-letter codes (`en`), the non-standard
/// three-letter codes providers use (`eng`), and full names (`English`).
pub fn normalize_lang_code(raw: &str) -> Option<String> {
    let code = raw.trim().to_ascii_lowercase();
    if code.is_empty() {
        return None;
    }
    for (needle, tag) in LANG_TABLE {
        if code == *needle {
            return Some((*tag).to_string());
        }
    }
    // A bare two-letter code is already a valid primary tag. Obvious filler
    // values ("xx", "zz") are rejected so we don't tag a track with them.
    if code.len() == 2
        && code.chars().all(|c| c.is_ascii_lowercase())
        && !matches!(code.as_str(), "xx" | "zz" | "qq" | "aa" | "oo")
    {
        return Some(code);
    }
    None
}

/// Work out the language of a track from its human-readable label.
///
/// Full names are matched as substrings; short codes are matched as whole
/// tokens only — "Indonesia" contains "en" but is not English.
pub fn lang_from_label(label: &str) -> Option<String> {
    let lower = label.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    for (name, tag) in LANG_TABLE {
        // Only the multi-character names are safe as substrings.
        if name.len() >= 3 && lower.contains(name) {
            return Some((*tag).to_string());
        }
    }
    for token in lower.split(|c: char| !c.is_ascii_alphanumeric()) {
        if token.is_empty() {
            continue;
        }
        if let Some(tag) = normalize_lang_code(token) {
            return Some(tag);
        }
    }
    None
}

/// Best guess for a track's language, given a code (from the file name) and a
/// label. The code wins when it names a language we recognise; otherwise we
/// fall back to the label. `None` means "we have no idea" — the caller should
/// use [`UNKNOWN_LANG`] rather than pretending the track is English.
pub fn detect_lang(code: Option<&str>, label: &str) -> Option<String> {
    if let Some(c) = code {
        if let Some(tag) = normalize_lang_code(c) {
            return Some(tag);
        }
    }
    lang_from_label(label)
}

/// True when the tag identifies an English track.
pub fn is_english(tag: &str) -> bool {
    let t = tag.trim().to_ascii_lowercase();
    t == "en" || t.starts_with("en-")
}

/// True when the label marks the track as forced / SDH / hearing-impaired.
///
/// These are still real subtitles, just restricted to on-screen text or
/// dialogue, so they rank below a plain full English track.
pub fn is_restricted(label: &str) -> bool {
    let lower = label.to_ascii_lowercase();
    lower.contains("forced")
        || lower.contains("sdh")
        || lower.contains("dubtitle")
        || lower.contains("hearing impaired")
}

/// Sort key for a subtitle track: lower sorts earlier.
///
/// 0 = plain English, 1 = English but forced/SDH, 2 = anything else.
/// English always wins, because the player defaults to the first track and
/// the user expects English.
pub fn priority(tag: &str, label: &str) -> u8 {
    if !is_english(tag) {
        return 2;
    }
    if is_restricted(label) {
        1
    } else {
        0
    }
}

/// A subtitle track as the provider described it, before we decide whether it
/// actually works.
#[derive(Clone, Debug)]
pub struct RawTrack {
    /// Human-readable name shown in the player's subtitle menu.
    pub label: String,
    /// Upstream URL of the subtitle file (not the proxy URL).
    pub url: String,
    /// Language code embedded in the file name, when there is one.
    pub code: Option<String>,
    /// Referer the upstream host expects.
    pub referer: Option<String>,
}

impl RawTrack {
    pub fn new(
        label: impl Into<String>,
        url: impl Into<String>,
        code: Option<String>,
        referer: Option<String>,
    ) -> Self {
        Self {
            label: label.into(),
            url: url.into(),
            code,
            referer,
        }
    }

    /// The BCP-47 tag for this track.
    pub fn srclang(&self) -> String {
        detect_lang(self.code.as_deref(), &self.label)
            .unwrap_or_else(|| UNKNOWN_LANG.to_string())
    }
}

/// True when the fetched body looks like a subtitle file that actually has
/// cues in it. An empty file, or one with a header but no timing lines, would
/// show nothing when selected.
fn body_has_cues(body: &str) -> bool {
    if body.contains("-->") {
        return true; // WebVTT / SRT
    }
    body.contains("Dialogue:") // ASS
}

/// Check whether a candidate track is usable.
///
/// The conservative rule: a track is only reported as broken when we managed
/// to download it and it turned out to have no cues. If the fetch fails
/// (timeout, DNS blip, upstream 500) we keep the track — we could not prove
/// it is dead, and the proxy may well succeed later.
async fn track_works(client: &reqwest::Client, track: &RawTrack) -> bool {
    if track.url.is_empty() {
        return false;
    }
    // Only probe URLs we are willing to fetch ourselves. Anything else is
    // left in place — the proxy will refuse it if it is genuinely unsafe.
    if !is_safe_url(&track.url).await {
        return true;
    }
    let mut req = client.get(&track.url);
    if let Some(referer) = track.referer.as_deref().filter(|r| !r.is_empty()) {
        req = req.header("Referer", referer);
    }
    let res = match tokio::time::timeout(PROBE_TIMEOUT, req.send()).await {
        Ok(Ok(r)) => r,
        Ok(Err(_)) => return true,
        Err(_) => return true,
    };
    if !res.status().is_success() {
        return true;
    }
    if let Some(len) = res.content_length() {
        if len > PROBE_MAX_BYTES {
            return true;
        }
    }
    let body = match tokio::time::timeout(PROBE_TIMEOUT, res.text()).await {
        Ok(Ok(t)) => t,
        Ok(Err(_)) => return true,
        Err(_) => return true,
    };
    body_has_cues(&body)
}

/// Probe every candidate track, drop the ones that are provably empty, and
/// sort what is left with English first.
///
/// Returns the JSON shape the frontend expects:
/// `{ "label": ..., "url": <proxy url>, "srclang": <bcp-47 tag> }`.
pub async fn resolve_tracks(client: &reqwest::Client, tracks: Vec<RawTrack>) -> Vec<Value> {
    if tracks.is_empty() {
        return Vec::new();
    }

    // Too many candidates to be worth probing — keep them all, just sorted.
    let probe = tracks.len() <= PROBE_MAX_TRACKS;
    let usable: Vec<bool> = if probe {
        join_all(tracks.iter().map(|t| track_works(client, t))).await
    } else {
        vec![true; tracks.len()]
    };

    let mut kept: Vec<(RawTrack, u8, String)> = Vec::new();
    for (track, ok) in tracks.into_iter().zip(usable) {
        if !ok {
            tracing::debug!(label = %track.label, "dropping subtitle track: file has no cues");
            continue;
        }
        let tag = track.srclang();
        let rank = priority(&tag, &track.label);
        kept.push((track, rank, tag));
    }

    // Stable sort: provider order is preserved within a tier.
    kept.sort_by_key(|(_, rank, _)| *rank);

    kept.into_iter()
        .map(|(track, _, tag)| {
            let mut proxy =
                format!("/api/movies/subtitle-proxy?url={}", urlencoding::encode(&track.url));
            if let Some(referer) = track.referer.as_deref().filter(|r| !r.is_empty()) {
                proxy.push_str(&format!("&referer={}", urlencoding::encode(referer)));
            }
            json!({
                "label": track.label,
                "url": proxy,
                "srclang": tag,
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_provider_codes() {
        assert_eq!(normalize_lang_code("eng").as_deref(), Some("en"));
        assert_eq!(normalize_lang_code("ara").as_deref(), Some("ar"));
        assert_eq!(normalize_lang_code("English").as_deref(), Some("en"));
        assert_eq!(normalize_lang_code("en").as_deref(), Some("en"));
        assert_eq!(normalize_lang_code("").as_deref(), None);
        assert_eq!(normalize_lang_code("xx").as_deref(), None);
    }

    #[test]
    fn label_detection_does_not_match_inside_words() {
        // "Indonesia" contains "en" but must not be detected as English.
        assert_eq!(lang_from_label("Indonesia").as_deref(), Some("id"));
        assert_eq!(lang_from_label("English").as_deref(), Some("en"));
        assert_eq!(lang_from_label("Arabic").as_deref(), Some("ar"));
        assert_eq!(lang_from_label("Subtitles").as_deref(), None);
    }

    #[test]
    fn code_beats_label() {
        assert_eq!(
            detect_lang(Some("eng"), "Forced").as_deref(),
            Some("en")
        );
        // Unknown code falls through to the label.
        assert_eq!(
            detect_lang(Some("xyz"), "Arabic").as_deref(),
            Some("ar")
        );
        // Nothing known at all.
        assert_eq!(detect_lang(None, "Subtitles"), None);
    }

    #[test]
    fn english_ranks_first() {
        assert_eq!(priority("en", "English"), 0);
        assert_eq!(priority("en", "English (Forced)"), 1);
        assert_eq!(priority("ar", "Arabic"), 2);
    }

    #[test]
    fn cue_detection() {
        assert!(body_has_cues("WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nhi"));
        assert!(body_has_cues("1\n00:00:01,000 --> 00:00:02,000\nhi"));
        assert!(body_has_cues("Dialogue: 0,0:00:01.00,0:00:02.00,,,0,0,,,hi"));
        assert!(!body_has_cues("WEBVTT\n\n"));
        assert!(!body_has_cues(""));
    }
}
