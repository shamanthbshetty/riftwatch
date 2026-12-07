// Persistent aliases between the legacy TMDB catalogue IDs and fallback
// providers' native IDs.
//
// A user may already have a numeric TMDB ID in their watchlist when TMDB is
// temporarily unreachable. Every successful cross-provider lookup records
// the alias, allowing the next launch to resolve the same title without
// asking TMDB again.

use crate::media_id::{MediaId, MediaKind};
use serde_json::{Map, Value};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};

const MAX_ALIASES: usize = 2_000;

struct AliasStore {
    values: Mutex<HashMap<String, String>>,
    path: Option<PathBuf>,
}

static STORE: LazyLock<AliasStore> = LazyLock::new(|| AliasStore {
    values: Mutex::new(HashMap::new()),
    path: alias_path(),
});

fn alias_path() -> Option<PathBuf> {
    let dir = std::env::var("RIFTWATCH_CONFIG_DIR")
        .or_else(|_| std::env::var("APPDATA").map(|a| format!("{a}\\com.riftwatch.app")))
        .ok()?;
    let dir = PathBuf::from(dir);
    let _ = std::fs::create_dir_all(&dir);
    Some(dir.join("media-aliases.json"))
}

fn tmdb_key(kind: MediaKind, id: u32) -> String {
    format!("tmdb:{}:{}", kind.as_str(), id)
}

fn imdb_key(imdb_id: &str) -> String {
    format!("imdb:{imdb_id}")
}

/// Load aliases saved by a previous successful catalogue lookup.
pub fn load() {
    let Some(path) = STORE.path.as_ref() else {
        return;
    };
    let Ok(bytes) = std::fs::read(path) else {
        return;
    };
    let Ok(Value::Object(map)) = serde_json::from_slice::<Value>(&bytes) else {
        return;
    };
    let mut store = STORE.values.lock().unwrap();
    for (key, value) in map {
        if let Some(value) = value.as_str() {
            store.insert(key, value.to_string());
        }
    }
    evict_oldest(&mut store);
}

fn evict_oldest(values: &mut HashMap<String, String>) {
    // Alias maps are small. If a corrupt/imported file makes them exceed the
    // cap, discard the whole map rather than keeping arbitrary partial state.
    if values.len() > MAX_ALIASES {
        values.clear();
    }
}

fn persist(values: HashMap<String, String>) {
    let Some(path) = STORE.path.as_ref().cloned() else {
        return;
    };
    tokio::task::spawn_blocking(move || {
        let mut map = Map::new();
        for (key, value) in values {
            map.insert(key, Value::String(value));
        }
        let Ok(bytes) = serde_json::to_vec_pretty(&Value::Object(map)) else {
            return;
        };
        let temp = path.with_extension("json.tmp");
        if std::fs::write(&temp, bytes).is_err() {
            return;
        }
        // Windows cannot rename over an existing file. The destination is a
        // recoverable cache, so replacing it is safe.
        if std::fs::rename(&temp, &path).is_err() {
            let _ = std::fs::remove_file(&path);
            let _ = std::fs::rename(&temp, &path);
        }
    });
}

fn link_in(
    values: &mut HashMap<String, String>,
    kind: MediaKind,
    tmdb_id: u32,
    imdb_id: &str,
) -> bool {
    let Ok(imdb) = MediaId::parse(&format!("imdb:{imdb_id}")) else {
        return false;
    };
    let Some(imdb_id) = imdb.as_imdb() else {
        return false;
    };
    values.insert(tmdb_key(kind, tmdb_id), format!("imdb:{imdb_id}"));
    values.insert(
        imdb_key(imdb_id),
        format!("tmdb:{}:{}", kind.as_str(), tmdb_id),
    );
    true
}

/// Record both directions of a TMDB/IMDb identity mapping.
pub fn link_tmdb_imdb(kind: MediaKind, tmdb_id: u32, imdb_id: &str) {
    let mut values = STORE.values.lock().unwrap();
    if !link_in(&mut values, kind, tmdb_id, imdb_id) {
        return;
    }
    evict_oldest(&mut values);
    let snapshot = values.clone();
    drop(values);
    persist(snapshot);
}

pub fn imdb_for_tmdb(kind: MediaKind, tmdb_id: u32) -> Option<String> {
    let value = STORE
        .values
        .lock()
        .unwrap()
        .get(&tmdb_key(kind, tmdb_id))?
        .clone();
    MediaId::parse(&value)
        .ok()
        .and_then(|id| id.as_imdb().map(str::to_string))
}

pub fn tmdb_for_imdb(kind: MediaKind, imdb_id: &str) -> Option<u32> {
    let value = STORE
        .values
        .lock()
        .unwrap()
        .get(&imdb_key(imdb_id))?
        .clone();
    let prefix = format!("tmdb:{}:", kind.as_str());
    value.strip_prefix(&prefix)?.parse().ok()
}

#[cfg(test)]
#[path = "media_alias_tests.rs"]
mod tests;
