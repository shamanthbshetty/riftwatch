// Tests for `trailer.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn unique_titles_are_trimmed_and_case_insensitive() {
    let mut titles = Vec::new();
    push_unique_title(&mut titles, Some("  Naruto "));
    push_unique_title(&mut titles, Some("naruto"));
    push_unique_title(&mut titles, Some(""));
    assert_eq!(titles, vec!["Naruto"]);
}

#[test]
fn youtube_trailer_requires_youtube_and_an_id() {
    assert!(youtube_trailer(&json!({"site": "youtube", "id": "abc"})).is_some());
    assert!(youtube_trailer(&json!({"site": "dailymotion", "id": "abc"})).is_none());
    assert!(youtube_trailer(&json!({"site": "youtube", "id": ""})).is_none());
}

#[test]
fn candidate_score_requires_a_close_title_match() {
    let media = json!({"title": {"english": "Completely Different"}});
    assert_eq!(score_ani_candidate("Naruto", &media, None, false), None);
}

#[test]
fn candidate_score_rejects_far_year_mismatches() {
    let media = json!({"title": {"english": "Naruto"}, "startDate": {"year": 2000}});
    assert_eq!(
        score_ani_candidate("Naruto", &media, Some(2020), false),
        None
    );
}

#[test]
fn candidate_score_rewards_an_exact_year() {
    let media = json!({"title": {"english": "Naruto"}, "startDate": {"year": 2020}});
    let exact = score_ani_candidate("Naruto", &media, Some(2020), false).unwrap();
    let near = score_ani_candidate("Naruto", &media, Some(2021), false).unwrap();
    assert!(exact > near);
}

#[test]
fn candidate_score_prefers_the_requested_media_type() {
    let movie = json!({"title": {"english": "Naruto"}, "format": "MOVIE"});
    let series = json!({"title": {"english": "Naruto"}, "format": "TV"});
    let movie_score = score_ani_candidate("Naruto", &movie, None, true).unwrap();
    let series_score = score_ani_candidate("Naruto", &series, None, true).unwrap();
    assert!(movie_score > series_score);
}
