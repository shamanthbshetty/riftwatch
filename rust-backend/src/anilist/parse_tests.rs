// Tests for `parse.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn strips_html_tags() {
    assert_eq!(strip_html("<b>Hello</b> world"), "Hello world");
    assert_eq!(strip_html("plain"), "plain");
}

#[test]
fn strips_an_unclosed_html_tag() {
    assert_eq!(strip_html("before<br"), "before");
}

#[test]
fn converts_anilist_score_to_ten_point_scale() {
    assert_eq!(score_of(&json!(87)), json!(8.7));
    assert_eq!(score_of(&Value::Null), Value::Null);
}

#[test]
fn cover_prefers_the_largest_available_image() {
    let media = json!({"coverImage": {"large": "large.jpg", "extraLarge": "extra.jpg"}});
    assert_eq!(cover_url(&media), "extra.jpg");
}

#[test]
fn cover_falls_back_to_medium_then_empty() {
    let media = json!({"coverImage": {"medium": "medium.jpg"}});
    assert_eq!(cover_url(&media), "medium.jpg");
    assert_eq!(cover_url(&json!({})), "");
}

#[test]
fn maps_english_title_and_romaji_name() {
    let media = json!({
        "id": 42,
        "idMal": 99,
        "title": {"english": "English", "romaji": "Romaji"},
        "coverImage": {"large": "cover.jpg"},
        "averageScore": 80
    });
    let row = map_ani_media(&media);
    assert_eq!(row["_id"], "42");
    assert_eq!(row["name"], "English");
    assert_eq!(row["englishName"], "English");
    assert_eq!(row["romajiName"], "Romaji");
    assert_eq!(row["malId"], "99");
}

#[test]
fn maps_romaji_when_english_title_is_missing() {
    let media = json!({"id": 1, "title": {"romaji": "Only Romaji"}});
    let row = map_ani_media(&media);
    assert_eq!(row["name"], "Only Romaji");
    assert!(row.get("englishName").is_none());
}

#[test]
fn maps_kitsu_media_with_namespace_prefix() {
    let media = json!({
        "id": "abc",
        "attributes": {
            "titles": {"en": "English"},
            "posterImage": {"large": "poster.jpg"},
            "averageRating": "82.5"
        }
    });
    let row = map_kitsu_media(&media);
    assert_eq!(row["_id"], "kitsu-abc");
    assert_eq!(row["name"], "English");
    assert_eq!(row["thumbnail"], "poster.jpg");
    assert_eq!(row["score"], json!(8.3));
}

#[test]
fn maps_kitsu_fallback_title_order() {
    let media = json!({
        "id": "abc",
        "attributes": {
            "titles": {"en_jp": "Japanese"},
            "canonicalTitle": "Canonical"
        }
    });
    let row = map_kitsu_media(&media);
    assert_eq!(row["name"], "Japanese");
}

#[test]
fn maps_top_rated_genres_and_score() {
    let media = json!({
        "id": 7,
        "idMal": 8,
        "title": {"romaji": "Romaji", "english": "English"},
        "averageScore": 91,
        "genres": ["Action"]
    });
    let row = top_row(&media);
    assert_eq!(row["title"], "Romaji");
    assert_eq!(row["score"], json!(9.1));
    assert_eq!(row["genres"], json!(["Action"]));
}

#[test]
fn spotlight_strips_html_from_description() {
    let media = json!({
        "id": 3,
        "title": {"english": "Show"},
        "description": "<p>Description</p>",
        "genres": ["Drama"]
    });
    let row = spotlight_row(&media);
    assert_eq!(row["description"], "Description");
    assert_eq!(row["genres"], json!(["Drama"]));
}

#[test]
fn kitsu_spotlight_has_a_releasing_fallback_status() {
    let media = json!({
        "id": "show",
        "attributes": {"titles": {"en": "English"}, "synopsis": "<i>Text</i>"}
    });
    let row = kitsu_spotlight_row(&media);
    assert_eq!(row["status"], "RELEASING");
    assert_eq!(row["description"], "Text");
    assert_eq!(row["_id"], "kitsu-show");
}
