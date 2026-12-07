// Tests for this module.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn numeric_tmdb_ids_stay_plain_numbers() {
    assert_eq!(entry_id(&json!({ "id": 603 })).as_deref(), Some("603"));
}

#[test]
fn prefixed_ids_keep_their_prefix() {
    assert_eq!(
        entry_id(&json!({ "id": "imdb:tt0133093" })).as_deref(),
        Some("imdb:tt0133093")
    );
    assert_eq!(
        entry_id(&json!({ "id": "tvmaze:169" })).as_deref(),
        Some("tvmaze:169")
    );
}

#[test]
fn an_entry_without_an_id_is_skipped() {
    assert!(entry_id(&json!({})).is_none());
    assert!(entry_id(&json!({ "id": null })).is_none());
    assert!(entry_id(&json!({ "id": "" })).is_none());
}

#[test]
fn a_pick_url_carries_the_raw_identity() {
    let mut seen = HashSet::new();
    let mut pool = Vec::new();
    add_movies(
        &mut seen,
        &mut pool,
        &[json!({ "id": "imdb:tt0133093", "vote_average": 8.2 })],
        "movie",
    );
    assert_eq!(pool, vec!["/movies/imdb:tt0133093?type=movie"]);
}

#[test]
fn a_low_scored_title_is_not_offered() {
    let mut seen = HashSet::new();
    let mut pool = Vec::new();
    add_movies(
        &mut seen,
        &mut pool,
        &[json!({ "id": 603, "vote_average": 4.0 })],
        "movie",
    );
    assert!(pool.is_empty());
}

#[test]
fn the_same_title_is_only_offered_once() {
    let mut seen = HashSet::new();
    let mut pool = Vec::new();
    let list = [
        json!({ "id": "imdb:tt0133093", "vote_average": 8.2 }),
        json!({ "id": "imdb:tt0133093", "vote_average": 8.4 }),
    ];
    add_movies(&mut seen, &mut pool, &list, "movie");
    assert_eq!(pool.len(), 1);
}
