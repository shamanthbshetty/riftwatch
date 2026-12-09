// Tests for `subtitles.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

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
    assert_eq!(detect_lang(Some("eng"), "Forced").as_deref(), Some("en"));
    // Unknown code falls through to the label.
    assert_eq!(detect_lang(Some("xyz"), "Arabic").as_deref(), Some("ar"));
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
    assert!(body_has_cues(
        "Dialogue: 0,0:00:01.00,0:00:02.00,,,0,0,,,hi"
    ));
    assert!(!body_has_cues("WEBVTT\n\n"));
    assert!(!body_has_cues(""));
}

#[test]
fn english_is_detected_from_caption_text() {
    let body = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nI know what you want to do with this.\n\
                2\n00:00:03.500 --> 00:00:06.000\nBut they will not let you take it from the house.\n";
    assert!(detect_english_from_body(body));
}

#[test]
fn french_captions_are_not_mistaken_for_english() {
    let body = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nC'était très violent et je ne veux plus y aller.\n";
    assert!(!detect_english_from_body(body));
}

#[test]
fn thumbnail_sprites_are_not_subtitles() {
    // The provider's scrub-preview VTT has timings, so the plain cue check
    // accepts it — but every cue is an image URL, not caption text.
    let sprite = "WEBVTT\n\nNOTE This is a thumbnail VTT file\n\n\
                  00:00:00.000 --> 00:00:05.000\n\
                  thumbnails/sprite_0.webp#xywh=0,0,160,90\n\n\
                  00:00:05.000 --> 00:00:10.000\n\
                  thumbnails/sprite_0.webp#xywh=160,0,160,90\n";
    assert!(body_has_cues(sprite));
    assert!(body_is_thumbnail_vtt(sprite));

    // A real subtitle with a palette/position cue must stay.
    let real = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n<v Roger>Hello there";
    assert!(!body_is_thumbnail_vtt(real));

    assert!(url_is_thumbnail_vtt(
        "https://host/anime/show/preview/thumbnails.vtt"
    ));
    assert!(!url_is_thumbnail_vtt(
        "https://host/anime/show/subtitles/eng-2.vtt"
    ));
}
