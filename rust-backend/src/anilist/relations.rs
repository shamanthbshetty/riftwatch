use serde_json::{json, Map, Value};
use std::time::Duration;

use super::cache::{memo_get, memo_set, DAY_24};
use super::client::anilist_post;
use super::query::RELATIONS_QUERY;

// ── Relations (sequels/prequels/related) ──

// Only linkable anime relations: manga SOURCE/ADAPTATION entries would
// dead-end on the watch page, CHARACTER/SETTING/SUMMARY edges are noise.
const RELATION_FILTER: [&str; 6] = [
    "SEQUEL",
    "PREQUEL",
    "SIDE_STORY",
    "ALTERNATIVE",
    "SPIN_OFF",
    "PARENT",
];
const RELATION_ORDER: [&str; 6] = [
    "SEQUEL",
    "PREQUEL",
    "PARENT",
    "SIDE_STORY",
    "SPIN_OFF",
    "ALTERNATIVE",
];

pub async fn get_ani_relations(
    client: &reqwest::Client,
    id: Option<u64>,
    mal_id: Option<u64>,
) -> Result<Vec<Value>, String> {
    // Namespaced: AniList id 123 and MAL id 123 are different shows.
    let key = format!(
        "ani:rel:id:{}:mal:{}",
        id.map(|v| v.to_string()).unwrap_or_default(),
        mal_id.map(|v| v.to_string()).unwrap_or_default()
    );
    if let Some(hit) = memo_get(&key, DAY_24) {
        if let Some(arr) = hit.as_array() {
            return Ok(arr.clone());
        }
    }
    // AniList treats an explicit `id: null` as a lookup that resolves to
    // nothing, so only include the variables actually provided.
    let mut vars = Map::new();
    if let Some(v) = id.filter(|v| *v > 0) {
        vars.insert("id".into(), json!(v));
    }
    if let Some(v) = mal_id.filter(|v| *v > 0) {
        vars.insert("idMal".into(), json!(v));
    }
    match fetch_relations(client, Value::Object(vars)).await {
        Ok(out) => {
            memo_set(&key, Value::Array(out.clone()));
            Ok(out)
        }
        Err(_) => Ok(vec![]),
    }
}

async fn fetch_relations(client: &reqwest::Client, vars: Value) -> Result<Vec<Value>, String> {
    let j = anilist_post(client, RELATIONS_QUERY, &vars, Duration::from_secs(8)).await?;
    parse_relations(&j)
}

fn parse_relations(j: &Value) -> Result<Vec<Value>, String> {
    let media = &j["data"]["Media"];
    if media.is_null() {
        return Err("AniList: media not found".into());
    }
    let edges = media["relations"]["edges"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let mut out: Vec<Value> = edges
        .iter()
        .filter(|e| {
            let rt = e["relationType"].as_str().unwrap_or("");
            RELATION_FILTER.contains(&rt) && e["node"]["type"].as_str() == Some("ANIME")
        })
        .map(|e| {
            let node = &e["node"];
            let english = node["title"]["english"].as_str().filter(|s| !s.is_empty());
            json!({
                "id": node["id"].as_i64().unwrap_or(0),
                "relation": e["relationType"].as_str().unwrap_or(""),
                "title": english.unwrap_or(node["title"]["romaji"].as_str().unwrap_or("")),
                "thumbnail": node["coverImage"]["large"].as_str().unwrap_or(""),
            })
        })
        .collect();
    out.sort_by_key(|v| {
        let rt = v["relation"].as_str().unwrap_or("");
        RELATION_ORDER
            .iter()
            .position(|r| *r == rt)
            .unwrap_or(RELATION_ORDER.len())
    });
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn relation_parser_rejects_missing_media() {
        assert!(parse_relations(&json!({"data": {"Media": null}})).is_err());
    }

    #[test]
    fn relation_parser_filters_non_anime_and_unrelated_types() {
        let response = json!({
            "data": {"Media": {"relations": {"edges": [
                {"relationType": "SOURCE", "node": {"type": "MANGA", "id": 1}},
                {"relationType": "CHARACTER", "node": {"type": "ANIME", "id": 2}},
                {"relationType": "SEQUEL", "node": {"type": "ANIME", "id": 3}}
            ]}}}
        });
        let rows = parse_relations(&response).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0]["relation"], "SEQUEL");
    }

    #[test]
    fn relation_parser_orders_sequel_before_prequel() {
        let response = json!({
            "data": {"Media": {"relations": {"edges": [
                {"relationType": "PREQUEL", "node": {"type": "ANIME", "id": 1}},
                {"relationType": "SEQUEL", "node": {"type": "ANIME", "id": 2}}
            ]}}}
        });
        let rows = parse_relations(&response).unwrap();
        assert_eq!(rows[0]["relation"], "SEQUEL");
        assert_eq!(rows[1]["relation"], "PREQUEL");
    }

    #[test]
    fn relation_parser_prefers_the_english_title() {
        let response = json!({
            "data": {"Media": {"relations": {"edges": [
                {"relationType": "SEQUEL", "node": {
                    "type": "ANIME", "id": 2, "title": {"english": "English", "romaji": "Romaji"}
                }}
            ]}}}
        });
        let rows = parse_relations(&response).unwrap();
        assert_eq!(rows[0]["title"], "English");
    }
}
