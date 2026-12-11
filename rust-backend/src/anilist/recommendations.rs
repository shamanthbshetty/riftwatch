use serde_json::{json, Value};
use std::time::Duration;

use super::client::anilist_post;

// ── Recommendations (AniList Media.recommendations) ──
pub async fn get_ani_recommendations(
    client: &reqwest::Client,
    id: Option<u64>,
    mal_id: Option<u64>,
) -> Result<Value, String> {
    let (query, vars) = if let Some(v) = id.filter(|v| *v > 0) {
        (
            r#"query($id: Int) { Media(id: $id, type: ANIME) { genres recommendations { nodes { mediaRecommendation { id title { english romaji } coverImage { large } genres } } } } }"#.to_string(),
            json!({ "id": v }),
        )
    } else if let Some(v) = mal_id.filter(|v| *v > 0) {
        (
            r#"query($idMal: Int) { Media(idMal: $idMal, type: ANIME) { genres recommendations { nodes { mediaRecommendation { id title { english romaji } coverImage { large } genres } } } } }"#.to_string(),
            json!({ "idMal": v }),
        )
    } else {
        return Ok(json!({ "results": [], "seedGenres": [] }));
    };
    let j = anilist_post(client, &query, &vars, Duration::from_secs(8)).await?;
    let nodes = j["data"]["Media"]["recommendations"]["nodes"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut out: Vec<Value> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for node in nodes {
        let m = &node["mediaRecommendation"];
        if m.is_null() {
            continue;
        }
        let rid = m["id"].as_i64().unwrap_or(0);
        if rid == 0 || !seen.insert(rid) {
            continue;
        }
        let english = m["title"]["english"].as_str().filter(|s| !s.is_empty());
        let romaji = m["title"]["romaji"].as_str().filter(|s| !s.is_empty());
        // `title` stays English-first for API consumers that want one name;
        // the raw fields let the UI respect its EN/JP title setting.
        let title = english.or(romaji).unwrap_or("").to_string();
        let thumbnail = m["coverImage"]["large"].as_str().unwrap_or("").to_string();
        let genres: Vec<Value> = m["genres"].as_array().cloned().unwrap_or_default();
        out.push(json!({
            "id": rid,
            "title": title,
            "englishName": english.unwrap_or(""),
            "romajiName": romaji.unwrap_or(""),
            "thumbnail": thumbnail,
            "genres": genres,
        }));
        if out.len() >= 12 {
            break;
        }
    }
    let seed_genres: Vec<Value> = j["data"]["Media"]["genres"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    Ok(json!({ "results": out, "seedGenres": seed_genres }))
}
