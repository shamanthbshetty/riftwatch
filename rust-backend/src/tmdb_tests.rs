// Tests for `tmdb.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn tmdb_url_contains_the_api_key() {
    let url = build_url_with_key("/movie/1", &[], "secret key");
    assert_eq!(
        url,
        "http://api.themoviedb.org/3/movie/1?api_key=secret%20key"
    );
}

#[test]
fn tmdb_url_appends_query_parameters() {
    let url = build_url_with_key(
        "/search/multi",
        &[("query", "Dune".into()), ("page", "2".into())],
        "key",
    );
    assert_eq!(
        url,
        "http://api.themoviedb.org/3/search/multi?api_key=key&query=Dune&page=2"
    );
}

#[test]
fn tmdb_url_encodes_parameter_names_and_values() {
    let url = build_url_with_key("/x", &[("include adult", "a&b".into())], "key");
    assert!(url.contains("include%20adult=a%26b"));
}

#[test]
fn released_movies_accept_today() {
    let today = chrono::Local::now().format("%Y-%m-%d").to_string();
    let row = json!({"media_type": "movie", "release_date": today});
    assert!(is_released(&row));
}

#[test]
fn unreleased_movies_are_rejected() {
    let tomorrow = (chrono::Local::now() + chrono::Duration::days(1))
        .format("%Y-%m-%d")
        .to_string();
    let row = json!({"media_type": "movie", "release_date": tomorrow});
    assert!(!is_released(&row));
}

#[test]
fn missing_release_dates_are_kept() {
    assert!(is_released(&json!({"media_type": "movie"})));
}

#[test]
fn video_rank_requires_youtube_and_a_key() {
    assert_eq!(video_rank(&json!({"site": "Vimeo", "key": "x"})), None);
    assert_eq!(video_rank(&json!({"site": "YouTube", "key": ""})), None);
}

#[test]
fn official_english_trailers_rank_above_teasers() {
    let trailer = video_rank(&json!({
        "site": "YouTube", "key": "a", "type": "Trailer", "official": true, "iso_639_1": "en"
    }))
    .unwrap();
    let teaser = video_rank(&json!({
        "site": "YouTube", "key": "b", "type": "Teaser"
    }))
    .unwrap();
    assert!(trailer > teaser);
}

#[test]
fn youtube_trailer_picker_returns_the_best_video() {
    let videos = json!({"results": [
        {"site": "YouTube", "key": "teaser", "type": "Teaser"},
        {"site": "YouTube", "key": "trailer", "type": "Trailer", "official": true}
    ]});
    assert_eq!(pick_youtube_trailer(&videos).unwrap()["id"], "trailer");
}

#[test]
fn youtube_trailer_picker_ignores_non_youtube_videos() {
    let videos = json!({"results": [{"site": "Vimeo", "key": "x"}]});
    assert!(pick_youtube_trailer(&videos).is_none());
}

#[test]
fn candidate_score_rejects_far_year_mismatches() {
    assert_eq!(
        score_tmdb_candidate("Dune", &["Dune"], Some(1984), Some(2020), false, false),
        None
    );
}

#[test]
fn candidate_score_rewards_an_exact_year() {
    let exact =
        score_tmdb_candidate("Dune", &["Dune"], Some(2020), Some(2020), false, false).unwrap();
    let near =
        score_tmdb_candidate("Dune", &["Dune"], Some(2021), Some(2020), false, false).unwrap();
    assert!(exact > near);
}

#[test]
fn year_extraction_reads_the_first_date_component() {
    assert_eq!(
        year_of(&json!({"release_date": "2020-01-02"}), &["release_date"]),
        Some(2020)
    );
}
