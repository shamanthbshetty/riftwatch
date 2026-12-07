use super::*;

#[test]
fn common_genres_map_to_tmdb_ids() {
    assert_eq!(movie_genre_id("Action"), Some(28));
    assert_eq!(movie_genre_id("Science Fiction"), Some(878));
    assert_eq!(movie_genre_id("Sci-Fi & Fantasy"), Some(878));
    assert_eq!(movie_genre_id("Comedy"), Some(35));
}

#[test]
fn duplicate_genres_are_removed() {
    let ids = movie_genre_ids(&["Drama".into(), "drama".into(), "Action".into()]);
    assert_eq!(ids, vec![18, 28]);
}

#[test]
fn unknown_genres_are_ignored() {
    assert_eq!(movie_genre_id("Reality"), None);
}
