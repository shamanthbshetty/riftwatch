use super::*;

fn show() -> Value {
    json!({
        "id": 169,
        "name": "Breaking Bad",
        "status": "Ended",
        "runtime": 60,
        "averageRuntime": 60,
        "premiered": "2008-01-20",
        "genres": ["Drama", "Crime", "Thriller"],
        "rating": { "average": 9.2 },
        "summary": "<p>A <b>chemistry</b> teacher.</p>",
        "externals": { "imdb": "tt0903747", "thetvdb": 81189 },
        "image": {
            "medium": "https://static.tvmaze.com/medium.jpg",
            "original": "https://static.tvmaze.com/original.jpg"
        },
        "network": { "country": { "name": "United States" } }
    })
}

#[test]
fn show_uses_a_prefixed_identity_and_keeps_its_imdb_bridge() {
    let value = normalize_show(&show(), None, None).unwrap();
    assert_eq!(value["id"], "tvmaze:169");
    assert_eq!(value["imdb_id"], "tt0903747");
    assert_eq!(value["name"], "Breaking Bad");
    assert_eq!(value["first_air_date"], "2008-01-20");
    assert_eq!(value["vote_average"], 9.2);
    assert_eq!(value["genre_ids"], json!([18, 80, 53]));
    assert_eq!(value["poster_path"], "https://static.tvmaze.com/medium.jpg");
    assert_eq!(value["origin_country"], json!(["United States"]));
}

#[test]
fn summaries_are_rendered_as_plain_text() {
    assert_eq!(
        strip_html("<p>A <b>chemistry</b> teacher.</p>"),
        "A chemistry teacher."
    );
}

#[test]
fn episode_and_season_shapes_match_the_frontend_contract() {
    let episode = normalize_episode(&json!({
        "id": 12192,
        "name": "Pilot",
        "season": 1,
        "number": 1,
        "airdate": "2008-01-20",
        "summary": "<p>The first episode.</p>",
        "rating": { "average": 8.3 }
    }))
    .unwrap();
    assert_eq!(episode["episode_number"], 1);
    assert_eq!(episode["season_number"], 1);
    assert_eq!(episode["overview"], "The first episode.");

    let season = normalize_season(&json!({
        "id": 753,
        "number": 1,
        "name": "",
        "episodeOrder": 7,
        "premiereDate": "2008-01-20"
    }))
    .unwrap();
    assert_eq!(season["season_number"], 1);
    assert_eq!(season["episode_count"], 7);
    assert_eq!(season["name"], "Season 1");
}
