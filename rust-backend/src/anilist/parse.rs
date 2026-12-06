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
mod tests {
    use super::*;

    #[test]
    fn strips_html_tags() {
        assert_eq!(strip_html("<b>Hello</b> world"), "Hello world");
        assert_eq!(strip_html("plain"), "plain");
    }

    #[test]
    fn strips_an_unclosed_html_tag() {
        assert_eq!(strip_html("before<br"), "before");
    }

    #[test]
    fn converts_anilist_score_to_ten_point_scale() {
        assert_eq!(score_of(&json!(87)), json!(8.7));
        assert_eq!(score_of(&Value::Null), Value::Null);
    }

    #[test]
    fn cover_prefers_the_largest_available_image() {
        let media = json!({"coverImage": {"large": "large.jpg", "extraLarge": "extra.jpg"}});
        assert_eq!(cover_url(&media), "extra.jpg");
    }

    #[test]
    fn cover_falls_back_to_medium_then_empty() {
        let media = json!({"coverImage": {"medium": "medium.jpg"}});
        assert_eq!(cover_url(&media), "medium.jpg");
        assert_eq!(cover_url(&json!({})), "");
    }

    #[test]
    fn maps_english_title_and_romaji_name() {
        let media = json!({
            "id": 42,
            "idMal": 99,
            "title": {"english": "English", "romaji": "Romaji"},
            "coverImage": {"large": "cover.jpg"},
            "averageScore": 80
        });
        let row = map_ani_media(&media);
        assert_eq!(row["_id"], "42");
        assert_eq!(row["name"], "English");
        assert_eq!(row["englishName"], "English");
        assert_eq!(row["romajiName"], "Romaji");
        assert_eq!(row["malId"], "99");
    }

    #[test]
    fn maps_romaji_when_english_title_is_missing() {
        let media = json!({"id": 1, "title": {"romaji": "Only Romaji"}});
        let row = map_ani_media(&media);
        assert_eq!(row["name"], "Only Romaji");
        assert!(row.get("englishName").is_none());
    }

    #[test]
    fn maps_kitsu_media_with_namespace_prefix() {
        let media = json!({
            "id": "abc",
            "attributes": {
                "titles": {"en": "English"},
                "posterImage": {"large": "poster.jpg"},
                "averageRating": "82.5"
            }
        });
        let row = map_kitsu_media(&media);
        assert_eq!(row["_id"], "kitsu-abc");
        assert_eq!(row["name"], "English");
        assert_eq!(row["thumbnail"], "poster.jpg");
        assert_eq!(row["score"], json!(8.3));
    }

    #[test]
    fn maps_kitsu_fallback_title_order() {
        let media = json!({
            "id": "abc",
            "attributes": {
                "titles": {"en_jp": "Japanese"},
                "canonicalTitle": "Canonical"
            }
        });
        let row = map_kitsu_media(&media);
        assert_eq!(row["name"], "Japanese");
    }

    #[test]
    fn maps_top_rated_genres_and_score() {
        let media = json!({
            "id": 7,
            "idMal": 8,
            "title": {"romaji": "Romaji", "english": "English"},
            "averageScore": 91,
            "genres": ["Action"]
        });
        let row = top_row(&media);
        assert_eq!(row["title"], "Romaji");
        assert_eq!(row["score"], json!(9.1));
        assert_eq!(row["genres"], json!(["Action"]));
    }

    #[test]
    fn spotlight_strips_html_from_description() {
        let media = json!({
            "id": 3,
            "title": {"english": "Show"},
            "description": "<p>Description</p>",
            "genres": ["Drama"]
        });
        let row = spotlight_row(&media);
        assert_eq!(row["description"], "Description");
        assert_eq!(row["genres"], json!(["Drama"]));
    }

    #[test]
    fn kitsu_spotlight_has_a_releasing_fallback_status() {
        let media = json!({
            "id": "show",
            "attributes": {"titles": {"en": "English"}, "synopsis": "<i>Text</i>"}
        });
        let row = kitsu_spotlight_row(&media);
        assert_eq!(row["status"], "RELEASING");
        assert_eq!(row["description"], "Text");
        assert_eq!(row["_id"], "kitsu-show");
    }
}
