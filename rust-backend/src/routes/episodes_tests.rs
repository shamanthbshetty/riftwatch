// Tests for `episodes.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn html_is_stripped_and_whitespace_is_collapsed() {
    assert_eq!(strip_html("<p>Hello</p> <b>world</b>"), "Hello world");
}

#[test]
fn plain_text_is_unchanged() {
    assert_eq!(strip_html("plain text"), "plain text");
}

#[test]
fn availability_detail_reads_sub_and_dub_lists() {
    let show = json!({"availableEpisodesDetail": {
        "sub": ["1", "2"], "dub": ["1"]
    }});
    let detail = avail_detail(&show);
    assert_eq!(detail.sub, vec!["1", "2"]);
    assert_eq!(detail.dub, vec!["1"]);
}

#[test]
fn availability_detail_defaults_to_empty_lists() {
    let detail = avail_detail(&json!({}));
    assert!(detail.sub.is_empty());
    assert!(detail.dub.is_empty());
}

#[test]
fn availability_detail_drops_specials_the_providers_cannot_serve() {
    // AllAnime lists episode 0 and fractional specials; the stream providers
    // only index whole numbers, so those entries can never resolve.
    let show = json!({"availableEpisodesDetail": {
        "sub": ["0", "1", "13", "13.5", "25"], "dub": ["1", "25"]
    }});
    let detail = avail_detail(&show);
    assert_eq!(detail.sub, vec!["1", "13", "25"]);
    assert_eq!(detail.dub, vec!["1", "25"]);
}

#[test]
fn estimated_episode_detail_is_one_based() {
    let detail = estimated_episode_detail(3);
    assert_eq!(detail.sub, vec!["1", "2", "3"]);
    assert_eq!(detail.dub, vec!["1", "2", "3"]);
}

#[test]
fn estimated_episode_detail_handles_zero_episodes() {
    assert!(estimated_episode_detail(0).sub.is_empty());
}

#[test]
fn anilist_id_parser_accepts_numeric_ids() {
    assert_eq!(parse_anilist_id("123"), Some(123));
    assert_eq!(parse_anilist_id("mal-456"), Some(456));
}

#[test]
fn anilist_id_parser_rejects_invalid_ids() {
    assert_eq!(parse_anilist_id("abc"), None);
    assert_eq!(parse_anilist_id(""), None);
}

#[test]
fn show_mapping_uses_the_allanime_id() {
    let show = show_from_allanime(&json!({"_id": "abc", "name": "Name"}), "fallback");
    assert_eq!(show.id, "abc");
    assert_eq!(show.name, "Name");
}

#[test]
fn show_mapping_uses_the_fallback_id() {
    let show = show_from_allanime(&json!({"name": "Name"}), "fallback");
    assert_eq!(show.id, "fallback");
}

#[test]
fn show_mapping_prefers_the_english_title() {
    let show = show_from_allanime(
        &json!({"name": "Short", "englishName": "English Title"}),
        "fallback",
    );
    assert_eq!(show.name, "English Title");
}

#[test]
fn json_names_extracts_named_nodes() {
    let nodes = json!([{"name": "One"}, {"other": "Two"}, {"name": "Three"}]);
    assert_eq!(json_names(&nodes), vec!["One", "Three"]);
}
