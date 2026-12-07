use super::*;

fn movie_meta() -> Value {
    json!({
        "id": "tt0133093",
        "imdb_id": "tt0133093",
        "moviedb_id": 603,
        "name": "The Matrix",
        "description": "A hacker learns the truth.",
        "poster": "https://images.metahub.space/poster/small/tt0133093/img",
        "background": "https://images.metahub.space/background/medium/tt0133093/img",
        "released": "1999-03-31T00:00:00.000Z",
        "runtime": "136 min",
        "imdbRating": "8.7",
        "genres": ["Action", "Sci-Fi"],
        "trailerStreams": [{ "ytId": "FVI84Dfx2-I" }]
    })
}

#[test]
fn movie_is_normalized_without_losing_the_tmdb_bridge() {
    let value = normalize_meta(&movie_meta(), MediaKind::Movie).unwrap();
    assert_eq!(value["id"], "imdb:tt0133093");
    assert_eq!(value["tmdb_id"], 603);
    assert_eq!(value["imdb_id"], "tt0133093");
    assert_eq!(value["title"], "The Matrix");
    assert_eq!(value["release_date"], "1999-03-31");
    assert_eq!(value["runtime"], 136);
    assert_eq!(value["vote_average"], 8.7);
    assert_eq!(value["genre_ids"], json!([28, 878]));
    assert_eq!(value["trailer"]["id"], "FVI84Dfx2-I");
}

#[test]
fn series_episodes_are_grouped_into_seasons() {
    let raw = json!({
        "id": "tt0903747",
        "imdb_id": "tt0903747",
        "moviedb_id": 1396,
        "name": "Breaking Bad",
        "type": "series",
        "videos": [
            { "season": 1, "episode": 1, "name": "Pilot" },
            { "season": 1, "episode": 2, "name": "Cat's in the Bag..." },
            { "season": 2, "episode": 1, "name": "Seven Thirty-Seven" },
            { "season": 0, "episode": 1, "name": "Good Cop Bad Cop" }
        ]
    });
    let value = normalize_meta(&raw, MediaKind::Tv).unwrap();
    assert_eq!(value["id"], "imdb:tt0903747");
    assert_eq!(value["media_type"], "tv");
    assert_eq!(value["number_of_seasons"], 2);
    assert_eq!(value["number_of_episodes"], 3);
    assert_eq!(value["seasons"][0]["episode_count"], 2);
    assert_eq!(value["seasons"][1]["season_number"], 2);
}

#[test]
fn invalid_provider_identity_is_rejected() {
    assert!(normalize_meta(&json!({ "name": "No identity" }), MediaKind::Movie).is_none());
}
