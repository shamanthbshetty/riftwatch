use super::*;

#[test]
fn identity_is_preserved_for_every_source() {
    let mut value = json!({ "id": "imdb:tt0133093", "source": "cinemeta" });

    apply_identity(&mut value, &MediaId::Tmdb(603));
    assert_eq!(value["id"], 603);
    assert_eq!(value["source"], "cinemeta");

    apply_identity(&mut value, &MediaId::Imdb("tt0133093".to_string()));
    assert_eq!(value["id"], "imdb:tt0133093");

    apply_identity(&mut value, &MediaId::Tvmaze(169));
    assert_eq!(value["id"], "tvmaze:169");
}

#[test]
fn tmdb_id_is_added_without_touching_the_route_identity() {
    let mut value = json!({ "id": "imdb:tt0133093" });
    set_tmdb_id(&mut value, 603);
    assert_eq!(value["id"], "imdb:tt0133093");
    assert_eq!(value["tmdb_id"], 603);
}

#[test]
fn results_are_read_from_the_tmdb_envelope() {
    let data = json!({ "page": 1, "results": [{ "id": 1 }, { "id": 2 }] });
    assert_eq!(inner_results(&data).len(), 2);
    assert!(inner_results(&json!({ "results": [] })).is_empty());
    assert!(inner_results(&json!({})).is_empty());
}

#[test]
fn tv_is_distinguished_from_movie() {
    assert!(is_tv(MediaKind::Tv));
    assert!(!is_tv(MediaKind::Movie));
}

#[test]
fn the_same_title_is_recognised_across_identity_schemes() {
    let tmdb = json!({ "id": 603, "tmdb_id": 603, "imdb_id": "tt0133093" });
    let imdb = json!({ "id": "imdb:tt0133093", "tmdb_id": 603, "imdb_id": "tt0133093" });
    let other = json!({ "id": "imdb:tt0133094", "imdb_id": "tt0133094" });
    assert!(same_title(&tmdb, &imdb));
    assert!(same_title(&imdb, &tmdb));
    assert!(!same_title(&tmdb, &other));
    // Two entries without any identity must not be treated as the same title.
    assert!(!same_title(&json!({}), &json!({})));
}
