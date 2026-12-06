// Tests for `relations.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn relation_parser_rejects_missing_media() {
    assert!(parse_relations(&json!({"data": {"Media": null}})).is_err());
}

#[test]
fn relation_parser_filters_non_anime_and_unrelated_types() {
    let response = json!({
        "data": {"Media": {"relations": {"edges": [
            {"relationType": "SOURCE", "node": {"type": "MANGA", "id": 1}},
            {"relationType": "CHARACTER", "node": {"type": "ANIME", "id": 2}},
            {"relationType": "SEQUEL", "node": {"type": "ANIME", "id": 3}}
        ]}}}
    });
    let rows = parse_relations(&response).unwrap();
    assert_eq!(rows.len(), 1);
    assert_eq!(rows[0]["relation"], "SEQUEL");
}

#[test]
fn relation_parser_orders_sequel_before_prequel() {
    let response = json!({
        "data": {"Media": {"relations": {"edges": [
            {"relationType": "PREQUEL", "node": {"type": "ANIME", "id": 1}},
            {"relationType": "SEQUEL", "node": {"type": "ANIME", "id": 2}}
        ]}}}
    });
    let rows = parse_relations(&response).unwrap();
    assert_eq!(rows[0]["relation"], "SEQUEL");
    assert_eq!(rows[1]["relation"], "PREQUEL");
}

#[test]
fn relation_parser_prefers_the_english_title() {
    let response = json!({
        "data": {"Media": {"relations": {"edges": [
            {"relationType": "SEQUEL", "node": {
                "type": "ANIME", "id": 2, "title": {"english": "English", "romaji": "Romaji"}
            }}
        ]}}}
    });
    let rows = parse_relations(&response).unwrap();
    assert_eq!(rows[0]["title"], "English");
}
