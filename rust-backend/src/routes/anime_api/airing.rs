// The airing schedule: the weekly window, the two-week upcoming window, the
// day-by-day schedule page and the recent/upcoming episode rails.
//
// The complete AniList weekly window is cached 30 min. A last-good copy is
// kept past expiry so a transient AniList failure serves the full previous
// week instead of the sparse Kitsu fallback.

use axum::{
    extract::{Query, State},
    response::IntoResponse,
    Json,
};
use chrono::{Datelike, FixedOffset, TimeZone, Timelike, Utc};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::anilist;
use crate::AppState;

use super::err_502;

const DAYS: [&str; 7] = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
];

// JST = UTC+9 fixed — component formatTimeJST expects it regardless of host TZ.
static JST: LazyLock<FixedOffset> = LazyLock::new(|| FixedOffset::east_opt(9 * 3600).unwrap());

// ── /api/schedule ──

#[derive(Deserialize)]
pub struct SchedQ {
    pub page: Option<String>,
}

// The complete AniList weekly window, cached 30 min. A last-good copy is kept
// past expiry so a transient AniList failure serves the full previous week
// instead of the sparse Kitsu fallback (which only ever had a few entries).
type AiringCache = LazyLock<Mutex<Option<(Instant, Vec<Value>)>>>;

static SCHEDULE_CACHE: AiringCache = LazyLock::new(|| Mutex::new(None));
const SCHEDULE_TTL: Duration = Duration::from_secs(30 * 60);
const SCHEDULE_MAX_STALE: Duration = Duration::from_secs(6 * 60 * 60);

fn format_jst(ts: i64) -> String {
    let dt = chrono::DateTime::from_timestamp(ts, 0)
        .unwrap_or_else(|| chrono::DateTime::from_timestamp(0, 0).unwrap())
        .with_timezone(&*JST);
    format!("{:02}:{:02}", dt.hour(), dt.minute())
}

// JST day-of-week, mon..sun. Times are rendered in JST and the UI highlights
// "today" in JST too — bucketing by UTC pushed anything airing 00:00–08:59 JST
// into the previous day's tab, leaving that tab with a single card.
fn day_index(ts: i64) -> usize {
    chrono::DateTime::from_timestamp(ts, 0)
        .map(|d| d.with_timezone(&*JST).weekday().num_days_from_monday() as usize)
        .unwrap_or(0)
}

fn score_or_null(v: &Value) -> Value {
    match v.as_f64() {
        Some(x) => json!(x.round() / 10.0),
        None => Value::Null,
    }
}

fn sort_entries(entries: &mut [Value]) {
    entries.sort_by(|a, b| {
        let sa = a["score"].as_f64().unwrap_or(0.0);
        let sb = b["score"].as_f64().unwrap_or(0.0);
        sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
    });
}

/// Serves the last good window when AniList fails so a brief 429 never blanks
/// the rails. Each window gets its own cache so the 14-day upcoming view does
/// not overwrite the weekly schedule's copy.
async fn cached_airing_window(
    state: &AppState,
    cache: &'static AiringCache,
    days_before: i64,
    days_after: i64,
) -> Result<Vec<Value>, String> {
    let cached: Option<(Duration, Vec<Value>)> = {
        let guard = cache.lock().unwrap();
        guard.as_ref().map(|(ts, v)| (ts.elapsed(), v.clone()))
    };
    match cached {
        Some((age, s)) if age < SCHEDULE_TTL => Ok(s),
        Some((age, s)) => {
            let now = Utc::now().timestamp();
            match anilist::fetch_airing_schedules(
                &state.http,
                now - days_before * 86400,
                now + days_after * 86400,
            )
            .await
            {
                Ok(fresh) => {
                    *cache.lock().unwrap() = Some((Instant::now(), fresh.clone()));
                    Ok(fresh)
                }
                Err(_) if age < SCHEDULE_MAX_STALE => Ok(s),
                Err(e) => Err(e),
            }
        }
        None => {
            let now = Utc::now().timestamp();
            let fresh = anilist::fetch_airing_schedules(
                &state.http,
                now - days_before * 86400,
                now + days_after * 86400,
            )
            .await?;
            *cache.lock().unwrap() = Some((Instant::now(), fresh.clone()));
            Ok(fresh)
        }
    }
}

/// Weekly window used by the schedule rail and the recent-episodes rail.
async fn airing_schedules(state: &AppState) -> Result<Vec<Value>, String> {
    cached_airing_window(state, &SCHEDULE_CACHE, 4, 4).await
}

/// A two-week forward window for the "Upcoming Anime" rail.
static UPCOMING_CACHE: AiringCache = LazyLock::new(|| Mutex::new(None));
async fn upcoming_schedules(state: &AppState) -> Result<Vec<Value>, String> {
    let mut rows = cached_airing_window(state, &UPCOMING_CACHE, 0, 14).await?;
    let now = Utc::now();
    let start = (now + chrono::Duration::days(1))
        .format("%Y%m%d")
        .to_string()
        .parse::<i64>()
        .unwrap_or(0);
    let end = (now + chrono::Duration::days(14))
        .format("%Y%m%d")
        .to_string()
        .parse::<i64>()
        .unwrap_or(0);
    if start > 0 && end > 0 {
        for m in anilist::upcoming_media(&state.http, start, end).await {
            let (y, mo, d) = (
                m["startDate"]["year"].as_i64().unwrap_or(0),
                m["startDate"]["month"].as_u64().unwrap_or(0) as u32,
                m["startDate"]["day"].as_u64().unwrap_or(0) as u32,
            );
            if y <= 0 || mo == 0 || d == 0 {
                continue;
            }
            let ts = Utc
                .with_ymd_and_hms(y as i32, mo, d, 9, 0, 0)
                .single()
                .map(|dt| dt.timestamp())
                .unwrap_or_else(|| now.timestamp() + 3600);
            rows.push(json!({
                "airingAt": ts.max(now.timestamp() + 60),
                "episode": 1,
                "media": {
                    "idMal": m["idMal"],
                    "title": m["title"],
                    "coverImage": m["coverImage"],
                    "averageScore": m["averageScore"],
                    "genres": m["genres"],
                },
            }));
        }
    }
    Ok(rows)
}

fn parse_schedule_page(raw: Option<&str>) -> u64 {
    raw.unwrap_or("1")
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite() && *v >= 1.0)
        .map(|v| v.floor() as u64)
        .unwrap_or(1)
}

pub async fn schedule(State(state): State<AppState>, Query(q): Query<SchedQ>) -> impl IntoResponse {
    // Number("abc") is NaN → page 1 for anything malformed.
    let page = parse_schedule_page(q.page.as_deref());

    let schedules = match airing_schedules(&state).await {
        Ok(s) => s,
        Err(e) => return err_502(&format!("airing schedule unavailable: {}", e)),
    };

    if schedules.is_empty() {
        return err_502("airing schedule unavailable (AniList returned no airings)");
    }

    let mut grouped: Vec<Vec<Value>> = vec![Vec::new(); 7];
    // The ±4d window contains the same weekday twice. Without deduping, a
    // show's two airings eat two of the 15 page-1 slots and push other titles
    // off the tab entirely. AniList returns nodes in TIME order, so replacing
    // an existing key keeps the newer (upcoming) airing.
    let mut index: Vec<HashMap<String, usize>> = (0..7).map(|_| HashMap::new()).collect();
    for s in &schedules {
        let ts = s["airingAt"].as_i64().unwrap_or(0);
        let media = &s["media"];
        let title = media["title"]["english"]
            .as_str()
            .filter(|t| !t.is_empty())
            .or_else(|| media["title"]["romaji"].as_str())
            .unwrap_or("");
        let mal_id = media["idMal"].as_i64().unwrap_or(0);
        let key = if mal_id > 0 {
            format!("mal:{}", mal_id)
        } else {
            format!("title:{}", title)
        };
        let idx = day_index(ts);
        let entry = json!({
            "title": title,
            "time": format_jst(ts),
            "malId": mal_id,
            "thumbnail": media["coverImage"]["large"].as_str().unwrap_or(""),
            "score": score_or_null(&media["averageScore"]),
            "genres": media["genres"].as_array().cloned().unwrap_or_default(),
        });
        match index[idx].get(&key) {
            Some(&pos) => grouped[idx][pos] = entry,
            None => {
                index[idx].insert(key, grouped[idx].len());
                grouped[idx].push(entry);
            }
        }
    }

    // Cap pagination: 10 pages x 15 = 150 entries per day is far beyond any
    // real day, and unbounded page values were only ever an abuse vector.
    let limit = page.saturating_mul(15).min(150) as usize;
    let mut result = Map::new();
    for (i, day) in DAYS.iter().enumerate() {
        let mut entries = std::mem::take(&mut grouped[i]);
        sort_entries(&mut entries);
        let total = entries.len();
        entries.truncate(limit);
        result.insert(
            day.to_string(),
            json!({ "entries": entries, "hasMore": total > limit }),
        );
    }
    Json(Value::Object(result)).into_response()
}
// ── /api/anime/airing ── (recent + upcoming episode rails)

#[derive(Deserialize)]
pub struct AiringRailQ {
    pub kind: Option<String>,
}

pub async fn airing_rail(
    State(state): State<AppState>,
    Query(q): Query<AiringRailQ>,
) -> impl IntoResponse {
    let upcoming = q.kind.as_deref() == Some("upcoming");
    let schedules = match if upcoming {
        upcoming_schedules(&state).await
    } else {
        airing_schedules(&state).await
    } {
        Ok(s) => s,
        Err(e) => return err_502(&format!("airing schedule unavailable: {}", e)),
    };
    let now = Utc::now().timestamp();

    let mut rows: Vec<(i64, &Value)> = schedules
        .iter()
        .map(|s| (s["airingAt"].as_i64().unwrap_or(0), s))
        // Upcoming = new series only: future premiere episodes, excluding
        // shows that are already airing (episode 2+).
        .filter(|(ts, s)| {
            if upcoming {
                *ts >= now && s["episode"].as_i64().unwrap_or(1) <= 1
            } else {
                *ts <= now
            }
        })
        .collect();
    rows.sort_by(|a, b| {
        if upcoming {
            a.0.cmp(&b.0)
        } else {
            b.0.cmp(&a.0)
        }
    });

    let mut seen = HashSet::new();
    let mut out: Vec<Value> = Vec::new();
    for (ts, s) in rows {
        let media = &s["media"];
        let mal_id = media["idMal"].as_i64().unwrap_or(0);
        if mal_id <= 0 || !seen.insert(mal_id) {
            continue;
        }
        let english = media["title"]["english"].as_str().filter(|t| !t.is_empty());
        let title = english
            .or_else(|| media["title"]["romaji"].as_str())
            .unwrap_or("");
        out.push(json!({
            "_id": mal_id.to_string(),
            "name": title,
            "englishName": english,
            "romajiName": media["title"]["romaji"].as_str().unwrap_or(""),
            "thumbnail": media["coverImage"]["large"].as_str().unwrap_or(""),
            "score": score_or_null(&media["averageScore"]),
            "episode": s["episode"].as_i64().unwrap_or(0),
            "airingAt": ts,
        }));
        if out.len() >= 20 {
            break;
        }
    }
    Json(json!(out)).into_response()
}

#[cfg(test)]
mod tests;
