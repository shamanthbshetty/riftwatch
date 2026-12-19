pub mod anime_api;
pub mod episodes;
pub mod generic_proxy;
pub mod library_file;
pub mod m3u8_proxy;
pub mod movies_api;
pub mod mp4_proxy;
pub mod releases;
pub mod skip_times;
pub mod stream;
pub mod subtitle_proxy;

use serde_json::{json, Value};

/// Player-facing names for stream servers.
///
/// The upstream `sourceName` stays the stable identity used by the saved
/// provider preference — these labels only change what the user sees on the
/// Server buttons. They are positional so the list reads the same on every
/// show and movie, whoever is serving the stream underneath.
const RIFT_SERVER_LABELS: &[&str] = &[
    "Rift HD",
    "Rift Stream",
    "Rift Direct",
    "Rift Plus",
    "Rift Alt",
    "Rift Backup",
    "Rift Mirror",
    "Rift Extra",
];

pub(crate) fn brand_sources(sources: &mut [Value]) {
    for (i, source) in sources.iter_mut().enumerate() {
        let label = RIFT_SERVER_LABELS
            .get(i)
            .map(|name| (*name).to_string())
            .unwrap_or_else(|| format!("Rift {}", i + 1));
        source["displayName"] = json!(label);
    }
}

#[cfg(test)]
#[path = "brand_tests.rs"]
mod brand_tests;
