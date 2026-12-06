// Tests for `browse.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn normalizes_browse_enum_values() {
    assert_eq!(
        enum_value(" winter ", BROWSE_SEASONS).as_deref(),
        Some("WINTER")
    );
    assert_eq!(
        enum_value("not-yet-released", BROWSE_STATUSES).as_deref(),
        Some("NOT_YET_RELEASED")
    );
    assert_eq!(enum_value("bogus", BROWSE_SEASONS), None);
}

#[test]
fn enum_list_deduplicates_valid_values() {
    let values = json!(["tv", "MOVIE", "tv", "invalid"]);
    assert_eq!(enum_list(&values, BROWSE_FORMATS), vec!["TV", "MOVIE"]);
}

#[test]
fn browse_strings_ignores_blanks_and_duplicates() {
    let values = json!(["Action", "", "Action", "Drama"]);
    assert_eq!(browse_strings(&values, 50), vec!["Action", "Drama"]);
}

#[test]
fn browse_strings_enforces_maximum() {
    let values = json!(["A", "B", "C"]);
    assert_eq!(browse_strings(&values, 2), vec!["A", "B"]);
}

#[test]
fn browse_int_accepts_numbers_and_numeric_strings() {
    assert_eq!(browse_int(&json!(12)), Some(12));
    assert_eq!(browse_int(&json!(" 12 ")), Some(12));
    assert_eq!(browse_int(&json!("x")), None);
}

#[test]
fn browse_query_contains_season_and_year() {
    let filters = json!({"season": "summer", "seasonYear": 2026});
    let (query, vars) = build_browse_query(&filters, 2);
    assert!(query.contains("season: SUMMER"));
    assert!(query.contains("seasonYear: $seasonYear"));
    assert_eq!(vars["seasonYear"], 2026);
    assert_eq!(vars["page"], 2);
}

#[test]
fn browse_query_uses_default_popularity_sort() {
    let (query, _) = build_browse_query(&json!({}), 1);
    assert!(query.contains("sort: [POPULARITY_DESC]"));
}

#[test]
fn browse_query_rejects_invalid_sort() {
    let (query, _) = build_browse_query(&json!({"sort": "DROP TABLE"}), 1);
    assert!(query.contains("sort: [POPULARITY_DESC]"));
    assert!(!query.contains("DROP TABLE"));
}

#[test]
fn browse_query_shifts_episode_bounds_to_be_inclusive() {
    let filters = json!({"episodesMin": 12, "episodesMax": 24});
    let (_, vars) = build_browse_query(&filters, 1);
    assert_eq!(vars["episodesMin"], 11);
    assert_eq!(vars["episodesMax"], 25);
}

#[test]
fn browse_query_passes_genres_as_a_list() {
    let filters = json!({"genres": ["Action", "Drama"]});
    let (query, vars) = build_browse_query(&filters, 1);
    assert!(query.contains("genre_in: $genre_in"));
    assert_eq!(vars["genre_in"], json!(["Action", "Drama"]));
}

#[test]
fn browse_query_omits_empty_search() {
    let (query, vars) = build_browse_query(&json!({"search": "   "}), 1);
    assert!(!query.contains("search: $search"));
    assert!(vars.get("search").is_none());
}

#[test]
fn browse_query_always_requests_twenty_rows() {
    let (_, vars) = build_browse_query(&json!({}), 7);
    assert_eq!(vars["perPage"], 20);
    assert_eq!(vars["page"], 7);
}
