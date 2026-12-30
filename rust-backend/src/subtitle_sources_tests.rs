use super::*;

fn entry(id: &str, lang: &str, file: &str, downloads: i64) -> Value {
    json!({
        "id": id,
        "url": format!("https://subs5.strem.io/en/download/subencoding-stremio-utf8/src-api/file/{id}"),
        "lang": lang,
        "subtitleFileName": file,
        "movieReleaseName": file,
        "g": downloads,
    })
}

#[test]
fn catalog_urls_use_imdb_ids() {
    assert_eq!(
        catalog_url(
            "https://opensubtitles-v3.strem.io",
            "tt0111161",
            MediaKind::Movie,
            None,
            None
        ),
        "https://opensubtitles-v3.strem.io/subtitles/movie/tt0111161.json"
    );
    assert_eq!(
        catalog_url(
            "https://opensubtitles-v3.strem.io/",
            "tt0903747",
            MediaKind::Tv,
            Some(1),
            Some(4)
        ),
        "https://opensubtitles-v3.strem.io/subtitles/series/tt0903747:1:4.json"
    );
}

#[test]
fn ranks_bluray_english_above_hdtv_and_other_languages() {
    let entries = vec![
        entry("1", "eng", "Show.S01E01.720p.HDTV.x264-GRP.srt", 50),
        entry("2", "spa", "Show.S01E01.1080p.BluRay.ESP.srt", 500),
        entry("3", "eng", "Show.S01E01.1080p.BluRay.x264-GRP.srt", 2),
        entry("4", "eng", "Show.S01E01.WEB-DL.x264-GRP.srt", 10),
    ];
    let tracks = rank_entries(&entries, false);
    assert_eq!(tracks.len(), 4);
    assert_eq!(tracks[0]["srclang"], "en");
    assert!(tracks[0]["label"].as_str().unwrap().contains("BluRay"));
    assert_eq!(tracks[0]["quality"], "human");
    assert!(tracks[0]["url"]
        .as_str()
        .unwrap()
        .starts_with("/api/movies/subtitle-proxy?url="));
    assert_eq!(tracks[1]["srclang"], "en");
    assert!(tracks[1]["label"].as_str().unwrap().contains("WEB-DL"));
    assert_eq!(tracks[2]["srclang"], "en");
    assert_eq!(tracks[3]["srclang"], "es");
}

#[test]
fn dub_mode_prefers_sdh_english_scripts() {
    let entries = vec![
        entry("1", "eng", "Show.S01E01.1080p.BluRay.x264-GRP.srt", 100),
        entry("2", "eng", "Show.S01E01.1080p.BluRay.ENG.SDH.srt", 2),
    ];
    let human = rank_entries(&entries, false);
    let dub = rank_entries(&entries, true);
    assert!(!human[0]["label"].as_str().unwrap().contains("SDH"));
    assert!(dub[0]["label"].as_str().unwrap().contains("SDH"));
}

#[test]
fn ignores_entries_without_download_url() {
    let entries = vec![
        json!({"id": "1", "lang": "eng"}),
        entry("2", "eng", "movie.BluRay.srt", 3),
    ];
    let tracks = rank_entries(&entries, false);
    assert_eq!(tracks.len(), 1);
    assert_eq!(tracks[0]["sha"], "os:2");
}

#[test]
fn tracks_carry_their_declared_encoding_for_the_proxy() {
    let entries = vec![
        json!({
            "id": "9",
            "url": "https://subs5.strem.io/en/download/x/9",
            "lang": "eng",
            "subtitleFileName": "Movie.1080p.BluRay.ENG.srt",
            "SubEncoding": "CP1252",
            "g": 4,
        }),
        json!({
            "id": "10",
            "url": "https://subs5.strem.io/en/download/x/10",
            "lang": "eng",
            "subtitleFileName": "Movie.1080p.BluRay.ENG.AC3.srt",
            "SubEncoding": "UTF-8",
            "g": 1,
        }),
    ];
    let tracks = rank_entries(&entries, false);
    assert_eq!(tracks.len(), 2);
    let with_cp1252 = tracks
        .iter()
        .find(|t| t["sha"] == "os:9")
        .unwrap()
        .get("url")
        .unwrap()
        .as_str()
        .unwrap();
    assert!(with_cp1252.contains("encoding=cp1252"), "got {with_cp1252}");
    let utf8 = tracks
        .iter()
        .find(|t| t["sha"] == "os:10")
        .unwrap()
        .get("url")
        .unwrap()
        .as_str()
        .unwrap();
    assert!(utf8.contains("encoding=utf-8"), "got {utf8}");
}
