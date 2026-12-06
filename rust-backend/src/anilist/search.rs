use serde_json::{json, Map, Value};
use std::time::Duration;

use super::cache::{memo_get, memo_set, THIRTY_MIN};
use super::client::anilist_post;
use super::query::ANI_SEARCH_QUERY;

// ── Search merge (finds upcoming/uncatalogued titles allanime doesn't have) ──

pub async fn search_ani_list(client: &reqwest::Client, query: &str) -> Result<Vec<Value>, String> {
    let key = format!("ani:q:{}", query.trim().to_lowercase());
    if let Some(hit) = memo_get(&key, THIRTY_MIN) {
        if let Some(arr) = hit.as_array() {
            return Ok(arr.clone());
        }
    }
    let j = anilist_post(
        client,
        ANI_SEARCH_QUERY,
        &json!({ "search": query }),
        Duration::from_secs(4),
    )
    .await?;
    let media = j["data"]["Page"]["media"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let out: Vec<Value> = media.iter().map(search_row).collect();
    memo_set(&key, Value::Array(out.clone()));
    Ok(out)
}

fn search_row(m: &Value) -> Value {
    let english = m["title"]["english"].as_str().filter(|s| !s.is_empty());
    let mut o = Map::new();
    o.insert(
        "_id".into(),
        json!(m["id"].as_i64().unwrap_or(0).to_string()),
    );
    o.insert(
        "name".into(),
        json!(english.unwrap_or(m["title"]["romaji"].as_str().unwrap_or(""))),
    );
    if let Some(en) = english {
        o.insert("englishName".into(), json!(en));
    }
    o.insert("malId".into(), json!(""));
    o.insert(
        "thumbnail".into(),
        json!(m["coverImage"]["large"].as_str().unwrap_or("")),
    );
    o.insert("availableEpisodes".into(), json!({ "sub": 0, "dub": 0 }));
    o.insert("status".into(), json!(m["status"].as_str().unwrap_or("")));
    Value::Object(o)
}

#[cfg(test)]
#[path = "search_tests.rs"]
mod tests;
