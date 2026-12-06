use serde_json::{json, Map, Value};

pub(super) fn strip_html(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut chars = s.chars();
    while let Some(c) = chars.next() {
        if c == '<' {
            for c2 in chars.by_ref() {
                if c2 == '>' {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

pub(super) fn score_of(v: &Value) -> Value {
    match v.as_f64() {
        Some(x) => json!(x.round() / 10.0),
        None => Value::Null,
    }
}

pub(super) fn cover_url(m: &Value) -> String {
    for key in ["extraLarge", "large", "medium"] {
        if let Some(url) = m["coverImage"][key].as_str().filter(|s| !s.is_empty()) {
            return url.to_string();
        }
    }
    String::new()
}

pub(super) fn map_ani_media(m: &Value) -> Value {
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
    let romaji = m["title"]["romaji"].as_str().filter(|s| !s.is_empty());
    if let Some(r) = romaji {
        o.insert("romajiName".into(), json!(r));
    }
    o.insert(
        "malId".into(),
        json!(m["idMal"]
            .as_i64()
            .filter(|v| *v != 0)
            .map(|v| v.to_string())
            .unwrap_or_default()),
    );
    o.insert("thumbnail".into(), json!(cover_url(m)));
    o.insert("score".into(), score_of(&m["averageScore"]));
    o.insert("availableEpisodes".into(), json!({ "sub": 0, "dub": 0 }));
    Value::Object(o)
}

pub(super) fn rating_score(v: &Value) -> Value {
    let s = v.as_str().unwrap_or("");
    if s.is_empty() {
        return Value::Null;
    }
    match s.parse::<f64>() {
        Ok(x) => json!(x.round() / 10.0),
        Err(_) => Value::Null,
    }
}

pub(super) fn map_kitsu_media(d: &Value) -> Value {
    let a = &d["attributes"];
    let en = a["titles"]["en"].as_str().filter(|s| !s.is_empty());
    let name = en
        .or_else(|| a["titles"]["en_jp"].as_str().filter(|s| !s.is_empty()))
        .or_else(|| a["canonicalTitle"].as_str())
        .unwrap_or("");
    let mut o = Map::new();
    o.insert(
        "_id".into(),
        json!(format!("kitsu-{}", d["id"].as_str().unwrap_or(""))),
    );
    o.insert("name".into(), json!(name));
    if let Some(en) = en {
        o.insert("englishName".into(), json!(en));
    }
    o.insert("malId".into(), json!(""));
    o.insert(
        "thumbnail".into(),
        json!(a["posterImage"]["large"]
            .as_str()
            .or_else(|| a["posterImage"]["original"].as_str())
            .unwrap_or("")),
    );
    o.insert("score".into(), rating_score(&a["averageRating"]));
    o.insert("availableEpisodes".into(), json!({ "sub": 0, "dub": 0 }));
    Value::Object(o)
}

pub(super) fn top_row(a: &Value) -> Value {
    json!({
        "_id": a["id"].as_i64().unwrap_or(0).to_string(),
        "malId": a["idMal"].as_i64().filter(|v| *v != 0).map(|v| v.to_string()).unwrap_or_default(),
        "title": a["title"]["romaji"].as_str().unwrap_or(""),
        "englishName": a["title"]["english"].as_str().unwrap_or(""),
        "romajiName": a["title"]["romaji"].as_str().unwrap_or(""),
        "thumbnail": cover_url(a),
        "score": score_of(&a["averageScore"]),
        "genres": a["genres"].as_array().cloned().unwrap_or_default(),
    })
}

pub(super) fn top_kitsu_row(d: &Value) -> Value {
    let a = &d["attributes"];
    let en = a["titles"]["en"].as_str().filter(|s| !s.is_empty());
    json!({
        // kitsu- prefix: without it the fallback ids route as AniList ids.
        "_id": format!("kitsu-{}", d["id"].as_str().unwrap_or("")),
        "malId": "",
        "title": en.or_else(|| a["titles"]["en_jp"].as_str().filter(|s| !s.is_empty()))
            .or_else(|| a["canonicalTitle"].as_str()).unwrap_or(""),
        "englishName": a["titles"]["en"].as_str().unwrap_or(""),
        "thumbnail": a["posterImage"]["large"].as_str()
            .or_else(|| a["posterImage"]["original"].as_str()).unwrap_or(""),
        "score": rating_score(&a["averageRating"]),
        "genres": [],
    })
}

pub(super) fn spotlight_row(m: &Value) -> Value {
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
    o.insert(
        "malId".into(),
        json!(m["idMal"]
            .as_i64()
            .filter(|v| *v != 0)
            .map(|v| v.to_string())
            .unwrap_or_default()),
    );
    o.insert(
        "thumbnail".into(),
        json!(m["coverImage"]["large"].as_str().unwrap_or("")),
    );
    o.insert(
        "description".into(),
        json!(strip_html(m["description"].as_str().unwrap_or(""))),
    );
    o.insert(
        "genres".into(),
        json!(m["genres"].as_array().cloned().unwrap_or_default()),
    );
    o.insert("status".into(), json!(m["status"].as_str().unwrap_or("")));
    o.insert("availableEpisodes".into(), json!({ "sub": 0, "dub": 0 }));
    Value::Object(o)
}

pub(super) fn kitsu_spotlight_row(d: &Value) -> Value {
    let a = &d["attributes"];
    let en = a["titles"]["en"].as_str().filter(|s| !s.is_empty());
    let mut o = Map::new();
    o.insert(
        "_id".into(),
        json!(format!("kitsu-{}", d["id"].as_str().unwrap_or(""))),
    );
    o.insert(
        "name".into(),
        json!(en
            .or_else(|| a["titles"]["en_jp"].as_str().filter(|s| !s.is_empty()))
            .or_else(|| a["canonicalTitle"].as_str())
            .unwrap_or("")),
    );
    if let Some(en) = en {
        o.insert("englishName".into(), json!(en));
    }
    o.insert("malId".into(), json!(""));
    o.insert(
        "thumbnail".into(),
        json!(a["posterImage"]["large"]
            .as_str()
            .or_else(|| a["posterImage"]["original"].as_str())
            .unwrap_or("")),
    );
    o.insert(
        "description".into(),
        json!(strip_html(a["synopsis"].as_str().unwrap_or(""))),
    );
    o.insert("genres".into(), json!([]));
    o.insert("status".into(), json!("RELEASING"));
    o.insert("availableEpisodes".into(), json!({ "sub": 0, "dub": 0 }));
    Value::Object(o)
}

#[cfg(test)]
#[path = "parse_tests.rs"]
mod tests;
