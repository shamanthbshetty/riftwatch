// Tests for `stream.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn embed_dub_detection_uses_the_url_path() {
    assert!(embed_is_dub("https://player.test/watch/dub"));
    assert!(embed_is_dub("https://player.test/watch/dub/?s=bcdn"));
    assert!(embed_is_dub("https://player.test/watch/dub/"));
}

#[test]
fn embed_dub_detection_ignores_query_text() {
    assert!(!embed_is_dub("https://player.test/watch?audio=dub"));
    assert!(!embed_is_dub("https://player.test/watch/sub?s=dub"));
}

#[test]
fn embed_dub_detection_handles_malformed_urls() {
    assert!(embed_is_dub("https://player.test/dub"));
    assert!(embed_is_dub("not a url/dub"));
    assert!(!embed_is_dub("not a url/sub"));
}

#[test]
fn dub_english_captions_are_deduped_and_labelled() {
    let track = |label: &str, lang: &str, sha: &str, upstream: &str| {
        json!({
            "label": label,
            "srclang": lang,
            "sha": sha,
            "url": format!("/api/movies/subtitle-proxy?url={}", urlencoding::encode(upstream)),
        })
    };
    let sub_sources = vec![
        json!({
            "serverName": "Anikoto",
            "subtitles": [track("English", "en", "same", "https://sub.test/full.vtt"), track("Indonesian", "id", "id", "https://sub.test/id.vtt")],
        }),
        json!({
            "serverName": "Aniwatch",
            // Same file via a different server/URL — must collapse to one option.
            "subtitles": [track("English", "en", "same", "https://sub.test/mirror.vtt"), track("English", "en", "other", "https://sub.test/other.vtt")],
        }),
    ];

    let result = dub_english_captions(&sub_sources);
    assert_eq!(result.len(), 2);
    assert_eq!(result[0]["label"], "English · Anikoto (sub)");
    assert_eq!(result[1]["label"], "English · Aniwatch (sub)");
}

#[test]
fn dub_source_keeps_its_own_caption_first() {
    let own = json!({
        "label": "English",
        "srclang": "en",
        "url": "/api/movies/subtitle-proxy?url=https%3A%2F%2Fdub.test%2Ftitle.vtt",
    });
    let alt = json!({
        "label": "English · Anikoto (sub)",
        "srclang": "en",
        "url": "/api/movies/subtitle-proxy?url=https%3A%2F%2Fsub.test%2Ffull.vtt",
    });
    let mut sources = vec![json!({
        "streamUrl": "https://stream.test/master.m3u8",
        "subtitles": [own.clone()],
    })];

    merge_dub_captions(&mut sources, &[alt.clone(), alt.clone()]);

    let tracks = sources[0]["subtitles"].as_array().unwrap();
    assert_eq!(tracks.len(), 2);
    assert_eq!(tracks[0], own);
    assert_eq!(tracks[1], alt);
}

#[test]
fn source_cache_key_contains_all_dimensions() {
    assert_eq!(stream_cache_key("abc", "2", "dub"), "abc|2|dub");
    assert_ne!(
        stream_cache_key("abc", "2", "sub"),
        stream_cache_key("abc", "2", "dub")
    );
}

#[test]
fn source_media_key_prefers_the_stream_url() {
    let source = json!({"streamUrl": "stream", "embedUrl": "embed"});
    assert_eq!(source_media_key(&source), "stream");
}

#[test]
fn source_media_key_falls_back_to_the_embed_url() {
    let source = json!({"streamUrl": "", "embedUrl": "embed"});
    assert_eq!(source_media_key(&source), "embed");
}

#[test]
fn source_media_key_is_empty_without_urls() {
    assert_eq!(source_media_key(&json!({})), "");
}

#[test]
fn dub_sources_must_be_explicitly_dub_capable() {
    let source = json!({
        "serverName": "Server",
        "embedUrl": "embed",
        "streamUrl": "stream",
        "dubCapable": false
    });
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    push_source(&source, true, &mut seen, &mut out);
    assert!(out.is_empty());
}

#[test]
fn dub_capable_sources_are_included() {
    let source = json!({
        "serverName": "Server",
        "embedUrl": "embed",
        "streamUrl": "stream",
        "dubCapable": true
    });
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    push_source(&source, true, &mut seen, &mut out);
    assert_eq!(out.len(), 1);
    assert_eq!(out[0]["sourceName"], "Server");
}

#[test]
fn duplicate_media_is_removed_keeping_the_first_source() {
    let first = json!({"serverName": "First", "embedUrl": "embed", "streamUrl": "same"});
    let second = json!({"serverName": "Second", "embedUrl": "other", "streamUrl": "same"});
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    push_source(&first, false, &mut seen, &mut out);
    push_source(&second, false, &mut seen, &mut out);
    assert_eq!(out.len(), 1);
    assert_eq!(out[0]["sourceName"], "First");
}

#[test]
fn source_order_is_preserved() {
    let first = json!({"serverName": "First", "streamUrl": "one"});
    let second = json!({"serverName": "Second", "streamUrl": "two"});
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    push_source(&first, false, &mut seen, &mut out);
    push_source(&second, false, &mut seen, &mut out);
    assert_eq!(out[0]["sourceName"], "First");
    assert_eq!(out[1]["sourceName"], "Second");
}

#[test]
fn embed_sources_are_marked_as_embeds() {
    let source = json!({"serverName": "Server", "embedUrl": "embed"});
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    push_source(&source, false, &mut seen, &mut out);
    assert_eq!(out[0]["isEmbed"], true);
    assert!(out[0].get("streamUrl").is_none());
}

#[test]
fn stream_sources_are_not_marked_as_embeds() {
    let source = json!({"serverName": "Server", "streamUrl": "stream"});
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    push_source(&source, false, &mut seen, &mut out);
    assert_eq!(out[0]["isEmbed"], false);
}

#[test]
fn source_metadata_is_copied_when_present() {
    let source = json!({
        "serverName": "Server",
        "streamUrl": "stream",
        "healthChecked": true,
        "intro": 1,
        "outro": 2,
        "audioTrack": "en",
        "subtitles": [{"label": "English"}]
    });
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    push_source(&source, false, &mut seen, &mut out);
    assert_eq!(out[0]["healthChecked"], true);
    assert_eq!(out[0]["intro"], 1);
    assert_eq!(out[0]["outro"], 2);
    assert_eq!(out[0]["audioTrack"], "en");
    assert_eq!(out[0]["subtitles"][0]["label"], "English");
}

#[test]
fn truthy_handles_supported_json_values() {
    assert!(!truthy(None));
    assert!(!truthy(Some(&Value::Null)));
    assert!(truthy(Some(&json!(true))));
    assert!(truthy(Some(&json!(1))));
    assert!(!truthy(Some(&json!(0))));
    assert!(truthy(Some(&json!("text"))));
}

#[test]
fn id_validation_accepts_provider_ids() {
    assert!(RE_ID.is_match("abc-123"));
    assert!(RE_ID.is_match("kitsu-abc"));
    assert!(!RE_ID.is_match("abc/123"));
    assert!(!RE_ID.is_match(""));
}

#[test]
fn episode_validation_accepts_numbers_only() {
    assert!(RE_EP.is_match("12"));
    assert!(RE_EP.is_match("12.5"));
    assert!(!RE_EP.is_match("12.345"));
    assert!(!RE_EP.is_match("episode-12"));
}
