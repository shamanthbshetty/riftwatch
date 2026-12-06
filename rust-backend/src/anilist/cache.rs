use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const MEMO_MAX: usize = 500;
pub(super) const TEN_MIN: Duration = Duration::from_secs(10 * 60);
pub(super) const THIRTY_MIN: Duration = Duration::from_secs(30 * 60);
pub(super) const HOUR: Duration = Duration::from_secs(3600);
pub(super) const SIX_HOURS: Duration = Duration::from_secs(6 * 3600);
pub(super) const DAY_24: Duration = Duration::from_secs(24 * 3600);

// AniList is POSTed, bypassing any upstream cache — only successful responses
// are memoized so a Kitsu fallback never gets pinned for hours.
static MEMO: LazyLock<Mutex<HashMap<String, (Instant, Value)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn memo_path() -> Option<std::path::PathBuf> {
    let dir = std::env::var("RIFTWATCH_CONFIG_DIR")
        .or_else(|_| std::env::var("APPDATA").map(|a| format!("{a}\\com.riftwatch.app")))
        .ok()?;
    let dir = std::path::PathBuf::from(dir);
    let _ = std::fs::create_dir_all(&dir);
    Some(dir.join("anilist-cache.json"))
}

/// Persist successful AniList responses so a fresh app launch is instant
/// instead of re-fetching everything and getting rate-limited (429).
pub fn memo_load() {
    let Some(path) = memo_path() else { return };
    let Ok(bytes) = std::fs::read(&path) else {
        return;
    };
    let Ok(map) = serde_json::from_slice::<serde_json::Map<String, Value>>(&bytes) else {
        return;
    };
    let now = Instant::now();
    let mut store = MEMO.lock().unwrap();
    for (key, val) in map {
        let secs = val["t"].as_u64().unwrap_or(0);
        let age = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs()
            .saturating_sub(secs);
        if age < 24 * 3600 {
            store.insert(key, (now - Duration::from_secs(age), val["v"].clone()));
        }
    }
}

fn memo_persist(store: &HashMap<String, (Instant, Value)>) {
    let Some(path) = memo_path() else { return };
    let now_secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let mut map = serde_json::Map::new();
    for (k, (ts, v)) in store {
        let age = ts.elapsed().as_secs();
        map.insert(
            k.clone(),
            json!({ "t": now_secs.saturating_sub(age), "v": v }),
        );
    }
    let bytes = serde_json::to_vec(&Value::Object(map)).unwrap_or_default();
    // Never block a request on disk I/O.
    tokio::task::spawn_blocking(move || {
        let _ = std::fs::write(path, bytes);
    });
}

pub fn memo_get(key: &str, ttl: Duration) -> Option<Value> {
    let store = MEMO.lock().unwrap();
    store
        .get(key)
        .filter(|(ts, _)| ts.elapsed() < ttl)
        .map(|(_, v)| v.clone())
}

pub fn memo_set(key: &str, value: Value) {
    let mut store = MEMO.lock().unwrap();
    if store.len() >= MEMO_MAX {
        if let Some(oldest) = store
            .iter()
            .min_by_key(|(_, v)| v.0)
            .map(|(k, _)| k.clone())
        {
            store.remove(&oldest);
        }
    }
    store.insert(key.to_string(), (Instant::now(), value.clone()));
    memo_persist(&store);
}
