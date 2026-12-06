// Tests for `search.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn search_row_prefers_the_english_title() {
    let media = json!({"id": 5, "title": {"english": "English", "romaji": "Romaji"}});
    let row = search_row(&media);
    assert_eq!(row["name"], "English");
    assert_eq!(row["englishName"], "English");
}

#[test]
fn search_row_falls_back_to_romaji() {
    let media = json!({"id": 5, "title": {"romaji": "Romaji"}});
    let row = search_row(&media);
    assert_eq!(row["name"], "Romaji");
    assert!(row.get("englishName").is_none());
}

#[test]
fn search_row_preserves_status_and_empty_episode_counts() {
    let media = json!({"id": 5, "title": {}, "status": "RELEASING"});
    let row = search_row(&media);
    assert_eq!(row["status"], "RELEASING");
    assert_eq!(row["availableEpisodes"], json!({"sub": 0, "dub": 0}));
}
