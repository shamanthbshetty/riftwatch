use super::*;

#[test]
fn tmdb_and_imdb_aliases_round_trip() {
    let mut values = HashMap::new();
    assert!(link_in(&mut values, MediaKind::Movie, 900_001, "tt9999001"));
    assert_eq!(
        values
            .get(&tmdb_key(MediaKind::Movie, 900_001))
            .map(String::as_str),
        Some("imdb:tt9999001")
    );
    assert_eq!(
        values.get(&imdb_key("tt9999001")).map(String::as_str),
        Some("tmdb:movie:900001")
    );
}

#[test]
fn movie_and_tv_aliases_do_not_cross_media_kinds() {
    let mut values = HashMap::new();
    assert!(link_in(&mut values, MediaKind::Tv, 900_002, "tt9999002"));
    assert_eq!(
        values
            .get(&tmdb_key(MediaKind::Tv, 900_002))
            .map(String::as_str),
        Some("imdb:tt9999002")
    );
    assert!(!values.contains_key(&tmdb_key(MediaKind::Movie, 900_002)));
}

#[test]
fn invalid_imdb_ids_are_not_persisted() {
    let mut values = HashMap::new();
    assert!(!link_in(
        &mut values,
        MediaKind::Movie,
        900_003,
        "not-an-imdb-id"
    ));
    assert!(values.is_empty());
}
