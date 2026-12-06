use serde_json::{json, Map, Value};
use std::time::Duration;

use super::client::anilist_post;
use super::parse::map_ani_media;
use super::query::UPCOMING_MEDIA_QUERY;

// ── Browse / filter (feeds /api/browse) ──

const BROWSE_SEASONS: &[&str] = &["WINTER", "SPRING", "SUMMER", "FALL"];
const BROWSE_FORMATS: &[&str] = &[
    "TV", "MOVIE", "SPECIAL", "OVA", "ONA", "MUSIC", "MANGA", "NOVEL", "ONE_SHOT",
];
const BROWSE_STATUSES: &[&str] = &[
    "FINISHED",
    "RELEASING",
    "NOT_YET_RELEASED",
    "CANCELLED",
    "HIATUS",
];
const BROWSE_SOURCES: &[&str] = &[
    "ORIGINAL",
    "MANGA",
    "LIGHT_NOVEL",
    "VISUAL_NOVEL",
    "VIDEO_GAME",
    "OTHER",
    "NOVEL",
    "DOUJINSHI",
    "ANIME",
    "WEB_NOVEL",
    "LIVE_ACTION",
    "GAME",
    "COMIC",
    "MULTIMEDIA_PROJECT",
    "PICTURE_BOOK",
];
const BROWSE_SORTS: &[&str] = &[
    "TRENDING_DESC",
    "POPULARITY_DESC",
    "SCORE_DESC",
    "START_DATE_DESC",
    "TITLE_ROMAJI",
    "EPISODES_DESC",
    "FAVOURITES_DESC",
];

fn enum_value(raw: &str, allowed: &[&str]) -> Option<String> {
    let v = raw.trim().to_uppercase().replace([' ', '-'], "_");
    allowed.iter().find(|a| **a == v).map(|a| a.to_string())
}

fn enum_from(v: &Value, allowed: &[&str]) -> Option<String> {
    v.as_str().and_then(|s| enum_value(s, allowed))
}

fn enum_list(v: &Value, allowed: &[&str]) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = v.as_array() {
        for x in arr {
            if let Some(val) = x.as_str().and_then(|s| enum_value(s, allowed)) {
                if !out.contains(&val) {
                    out.push(val);
                }
            }
        }
    }
    out
}

fn browse_strings(v: &Value, max: usize) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(arr) = v.as_array() {
        for x in arr {
            if let Some(s) = x.as_str().filter(|s| !s.trim().is_empty()) {
                if !out.contains(&s.to_string()) && out.len() < max {
                    out.push(s.to_string());
                }
            }
        }
    }
    out
}

fn browse_int(v: &Value) -> Option<i64> {
    v.as_i64()
        .or_else(|| v.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
}

fn build_browse_query(filters: &Value, page: i64) -> (String, Value) {
    let mut var_defs: Vec<String> = vec!["$page: Int!".into(), "$perPage: Int!".into()];
    let mut args: Vec<String> = Vec::new();
    let mut vars = Map::new();
    vars.insert("page".into(), json!(page));
    vars.insert("perPage".into(), json!(20));
    if let Some(search) = filters["search"].as_str().filter(|s| !s.trim().is_empty()) {
        var_defs.push("$search: String".into());
        args.push("search: $search".into());
        vars.insert("search".into(), json!(search));
    }

    let genres = browse_strings(&filters["genres"], 50);
    if !genres.is_empty() {
        var_defs.push("$genre_in: [String]".into());
        args.push("genre_in: $genre_in".into());
        vars.insert("genre_in".into(), json!(genres));
    }
    if let Some(v) = enum_from(&filters["season"], BROWSE_SEASONS) {
        args.push(format!("season: {}", v));
    }
    if let Some(v) = browse_int(&filters["seasonYear"]) {
        var_defs.push("$seasonYear: Int".into());
        args.push("seasonYear: $seasonYear".into());
        vars.insert("seasonYear".into(), json!(v));
    }
    let formats = enum_list(&filters["formats"], BROWSE_FORMATS);
    if !formats.is_empty() {
        args.push(format!("format_in: [{}]", formats.join(", ")));
    }
    if let Some(v) = enum_from(&filters["status"], BROWSE_STATUSES) {
        args.push(format!("status: {}", v));
    }
    let sources = enum_list(&filters["sources"], BROWSE_SOURCES);
    if !sources.is_empty() {
        args.push(format!("source_in: [{}]", sources.join(", ")));
    }
    if let Some(v) = browse_int(&filters["scoreMin"]) {
        var_defs.push("$scoreMin: Int".into());
        args.push("averageScore_greater: $scoreMin".into());
        vars.insert("scoreMin".into(), json!(v));
    }
    // AniList's `episodes_greater`/`episodes_lesser` are strict inequalities,
    // so shift by one to make the user-facing range inclusive.
    if let Some(v) = browse_int(&filters["episodesMin"]) {
        var_defs.push("$episodesMin: Int".into());
        args.push("episodes_greater: $episodesMin".into());
        vars.insert("episodesMin".into(), json!(v.saturating_sub(1)));
    }
    if let Some(v) = browse_int(&filters["episodesMax"]) {
        var_defs.push("$episodesMax: Int".into());
        args.push("episodes_lesser: $episodesMax".into());
        vars.insert("episodesMax".into(), json!(v.saturating_add(1)));
    }
    let sort =
        enum_from(&filters["sort"], BROWSE_SORTS).unwrap_or_else(|| "POPULARITY_DESC".into());
    args.push(format!("sort: [{}]", sort));

    let query = format!(
        "query Browse({}) {{ Page(page: $page, perPage: $perPage) {{ pageInfo {{ hasNextPage }} media(type: ANIME, isAdult: false, {}) {{ id idMal title {{ romaji english }} coverImage {{ large }} averageScore status genres format episodes seasonYear startDate {{ year month }} duration }} }} }}",
        var_defs.join(", "),
        args.join(", ")
    );
    (query, Value::Object(vars))
}

/// Filtered AniList catalogue. Enum names are validated against AniList's
/// schema before being interpolated into the query — an unknown value would
/// otherwise fail GraphQL validation and blank the whole browse page.
pub async fn browse_anime(
    client: &reqwest::Client,
    filters: &Value,
    page: i64,
) -> Result<(Vec<Value>, bool), String> {
    let (query, vars) = build_browse_query(filters, page);
    let j = anilist_post(client, &query, &vars, Duration::from_secs(10)).await?;
    let media = j["data"]["Page"]["media"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let items = media
        .iter()
        .filter(|m| m["format"].as_str() != Some("TV_SHORT"))
        .map(|m| {
            let mut row = map_ani_media(m);
            if let Some(o) = row.as_object_mut() {
                o.insert("status".into(), m["status"].clone());
                o.insert("genres".into(), m["genres"].clone());
                o.insert("format".into(), m["format"].clone());
                o.insert("episodes".into(), m["episodes"].clone());
                o.insert("seasonYear".into(), m["seasonYear"].clone());
                o.insert("duration".into(), m["duration"].clone());
                o.insert(
                    "year".into(),
                    json!(m["startDate"]["year"].as_i64().unwrap_or(0)),
                );
            }
            row
        })
        .collect();
    let has_more = j["data"]["Page"]["pageInfo"]["hasNextPage"]
        .as_bool()
        .unwrap_or(false);
    Ok((items, has_more))
}

/// New series whose AniList start date falls in a window. Airing schedules
/// only carry entries with exact times, so this fills out the upcoming rail.
pub async fn upcoming_media(client: &reqwest::Client, start: i64, end: i64) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::new();
    let mut page = 1;
    while page <= 5 {
        let result = anilist_post(
            client,
            UPCOMING_MEDIA_QUERY,
            &json!({ "start": start, "end": end, "page": page }),
            Duration::from_secs(10),
        )
        .await;
        let j = match result {
            Ok(j) => j,
            Err(_) => break,
        };
        let media = j["data"]["Page"]["media"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        out.extend(media);
        let more = j["data"]["Page"]["pageInfo"]["hasNextPage"]
            .as_bool()
            .unwrap_or(false);
        if !more {
            break;
        }
        page += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_browse_enum_values() {
        assert_eq!(
            enum_value(" winter ", BROWSE_SEASONS).as_deref(),
            Some("WINTER")
        );
        assert_eq!(
            enum_value("not-yet-released", BROWSE_STATUSES).as_deref(),
            Some("NOT_YET_RELEASED")
        );
        assert_eq!(enum_value("bogus", BROWSE_SEASONS), None);
    }

    #[test]
    fn enum_list_deduplicates_valid_values() {
        let values = json!(["tv", "MOVIE", "tv", "invalid"]);
        assert_eq!(enum_list(&values, BROWSE_FORMATS), vec!["TV", "MOVIE"]);
    }

    #[test]
    fn browse_strings_ignores_blanks_and_duplicates() {
        let values = json!(["Action", "", "Action", "Drama"]);
        assert_eq!(browse_strings(&values, 50), vec!["Action", "Drama"]);
    }

    #[test]
    fn browse_strings_enforces_maximum() {
        let values = json!(["A", "B", "C"]);
        assert_eq!(browse_strings(&values, 2), vec!["A", "B"]);
    }

    #[test]
    fn browse_int_accepts_numbers_and_numeric_strings() {
        assert_eq!(browse_int(&json!(12)), Some(12));
        assert_eq!(browse_int(&json!(" 12 ")), Some(12));
        assert_eq!(browse_int(&json!("x")), None);
    }

    #[test]
    fn browse_query_contains_season_and_year() {
        let filters = json!({"season": "summer", "seasonYear": 2026});
        let (query, vars) = build_browse_query(&filters, 2);
        assert!(query.contains("season: SUMMER"));
        assert!(query.contains("seasonYear: $seasonYear"));
        assert_eq!(vars["seasonYear"], 2026);
        assert_eq!(vars["page"], 2);
    }

    #[test]
    fn browse_query_uses_default_popularity_sort() {
        let (query, _) = build_browse_query(&json!({}), 1);
        assert!(query.contains("sort: [POPULARITY_DESC]"));
    }

    #[test]
    fn browse_query_rejects_invalid_sort() {
        let (query, _) = build_browse_query(&json!({"sort": "DROP TABLE"}), 1);
        assert!(query.contains("sort: [POPULARITY_DESC]"));
        assert!(!query.contains("DROP TABLE"));
    }

    #[test]
    fn browse_query_shifts_episode_bounds_to_be_inclusive() {
        let filters = json!({"episodesMin": 12, "episodesMax": 24});
        let (_, vars) = build_browse_query(&filters, 1);
        assert_eq!(vars["episodesMin"], 11);
        assert_eq!(vars["episodesMax"], 25);
    }

    #[test]
    fn browse_query_passes_genres_as_a_list() {
        let filters = json!({"genres": ["Action", "Drama"]});
        let (query, vars) = build_browse_query(&filters, 1);
        assert!(query.contains("genre_in: $genre_in"));
        assert_eq!(vars["genre_in"], json!(["Action", "Drama"]));
    }

    #[test]
    fn browse_query_omits_empty_search() {
        let (query, vars) = build_browse_query(&json!({"search": "   "}), 1);
        assert!(!query.contains("search: $search"));
        assert!(vars.get("search").is_none());
    }

    #[test]
    fn browse_query_always_requests_twenty_rows() {
        let (_, vars) = build_browse_query(&json!({}), 7);
        assert_eq!(vars["perPage"], 20);
        assert_eq!(vars["page"], 7);
    }
}
