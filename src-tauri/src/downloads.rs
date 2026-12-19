//! Managed offline library: categorized folders, a JSON manifest, progress
//! events and safe deletion. All paths stay inside the app's config directory.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tokio::io::AsyncWriteExt;

pub const DOWNLOAD_PROGRESS_EVENT: &str = "download-progress";
pub const LIBRARY_CHANGED_EVENT: &str = "library-changed";

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DownloadKind {
    Anime,
    Movie,
    Tv,
}

impl DownloadKind {
    pub fn folder(&self) -> &'static str {
        match self {
            DownloadKind::Anime => "anime",
            DownloadKind::Movie => "movies",
            DownloadKind::Tv => "tv",
        }
    }

    /// The singular form used by the frontend and the progress events.
    pub fn as_str(&self) -> &'static str {
        match self {
            DownloadKind::Anime => "anime",
            DownloadKind::Movie => "movie",
            DownloadKind::Tv => "tv",
        }
    }

    fn parse(value: &str) -> Result<Self, String> {
        match value.trim().to_ascii_lowercase().as_str() {
            "anime" => Ok(DownloadKind::Anime),
            "movie" | "movies" | "film" => Ok(DownloadKind::Movie),
            "tv" | "show" | "series" => Ok(DownloadKind::Tv),
            other => Err(format!("unknown media kind: {other}")),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadEntry {
    pub id: String,
    pub kind: DownloadKind,
    pub title_id: String,
    pub title: String,
    /// Local copy of the poster inside `downloads/posters`.
    pub poster: Option<String>,
    /// Original poster address, kept so the UI can still show artwork when the
    /// local copy could not be downloaded.
    #[serde(default)]
    pub poster_url: Option<String>,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    pub episode_title: Option<String>,
    pub mode: Option<String>,
    pub source: Option<String>,
    pub quality: Option<String>,
    pub path: String,
    pub size: u64,
    pub downloaded_at: u64,
    pub status: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadManifest {
    pub version: u32,
    pub items: Vec<DownloadEntry>,
}

impl Default for DownloadManifest {
    fn default() -> Self {
        Self { version: 1, items: Vec::new() }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub id: String,
    /// Enough detail for the Library to show the episode as it downloads.
    pub kind: String,
    pub title_id: String,
    pub title: String,
    pub poster: Option<String>,
    pub season: Option<u32>,
    pub episode: Option<u32>,
    pub label: String,
    pub downloaded: u64,
    pub total: Option<u64>,
    pub status: String,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyDownload {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub ep: Option<f64>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub path: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub timestamp: u64,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64
}

pub fn downloads_root(app: &AppHandle) -> Result<PathBuf, String> {
    let root = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("downloads");
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    for folder in ["anime", "movies", "tv", "posters"] {
        std::fs::create_dir_all(root.join(folder)).map_err(|e| e.to_string())?;
    }
    Ok(root)
}

fn manifest_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(downloads_root(app)?.join("library.json"))
}

fn load_manifest(app: &AppHandle) -> DownloadManifest {
    let Ok(path) = manifest_path(app) else { return DownloadManifest::default() };
    let Ok(bytes) = std::fs::read(path) else { return DownloadManifest::default() };
    serde_json::from_slice(&bytes).unwrap_or_default()
}

fn save_manifest(app: &AppHandle, manifest: &DownloadManifest) -> Result<(), String> {
    let path = manifest_path(app)?;
    let bytes = serde_json::to_vec_pretty(manifest).map_err(|e| e.to_string())?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
    if path.exists() {
        std::fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

fn emit_changed(app: &AppHandle) {
    let _ = app.emit(LIBRARY_CHANGED_EVENT, ());
}

pub fn safe_component(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' || c == ' ' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').replace("  ", " ");
    let safe = if trimmed.is_empty() { "untitled".to_string() } else { trimmed };
    safe.chars().take(80).collect()
}

fn entry_id(kind: &DownloadKind, title_id: &str, season: Option<u32>, episode: Option<u32>, mode: Option<&str>) -> String {
    format!(
        "{}:{}:{}:{}:{}",
        kind.folder(),
        safe_component(title_id),
        season.unwrap_or(0),
        episode.unwrap_or(0),
        mode.unwrap_or("").to_ascii_lowercase()
    )
}

/// The folder a title's files live in.
///
/// The folder is named after the title alone ("Fairy Tail"): the database id
/// is noise to anyone looking at the downloads folder. Two different titles
/// can share a name though (two films called "It"), so a folder that already
/// belongs to another title gets a numeric suffix instead of quietly mixing
/// two shows' episodes together.
pub fn title_folder(root: &Path, kind: &DownloadKind, title: &str, title_id: &str) -> Result<PathBuf, String> {
    let name = safe_component(title);
    let parent = root.join(kind.folder());
    let mut path = parent.join(&name);
    let mut index = 2;
    while folder_belongs_to_other_title(root, &path, title_id) {
        path = parent.join(format!("{name} ({index})"));
        index += 1;
    }
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    Ok(path)
}

/// True when the manifest already holds files from a different title in
/// `folder`.
fn folder_belongs_to_other_title(root: &Path, folder: &Path, title_id: &str) -> bool {
    let Ok(bytes) = std::fs::read(root.join("library.json")) else { return false };
    let Ok(manifest) = serde_json::from_slice::<DownloadManifest>(&bytes) else { return false };
    manifest.items.iter().any(|item| {
        item.title_id != title_id
            && Path::new(&item.path)
                .parent()
                .is_some_and(|parent| parent == folder)
    })
}

async fn save_poster(app: &AppHandle, url: &str, folder: &Path, id: &str) -> Option<String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return None;
    }
    let response = reqwest::get(url).await.ok()?;
    if !response.status().is_success() {
        return None;
    }
    let bytes = response.bytes().await.ok()?;
    let root = downloads_root(app).ok()?;
    let cache = root.join("posters").join(format!("{}.jpg", safe_component(id)));
    std::fs::write(&cache, &bytes).ok()?;
    let _ = folder;
    Some(cache.to_string_lossy().to_string())
}

fn emit_progress(app: &AppHandle, p: &DownloadProgress) {
    let _ = app.emit(DOWNLOAD_PROGRESS_EVENT, p.clone());
}

/// Keep the reported progress steady: bytes only ever grow, and the total is
/// frozen at its first real value so the "X of Y MB" denominator stops jumping
/// around as segments of different sizes arrive. A frozen total also makes the
/// percentage monotonic, because only the numerator keeps increasing.
pub fn steady_progress(
    last_downloaded: u64,
    frozen_total: u64,
    downloaded: u64,
    total: Option<u64>,
    status: &str,
) -> (u64, Option<u64>, u64) {
    let downloaded = downloaded.max(last_downloaded);
    if status != "downloading" {
        return (downloaded, total, frozen_total);
    }
    let frozen = if frozen_total > 0 {
        frozen_total
    } else {
        total.filter(|t| *t > 0).unwrap_or(0)
    };
    if frozen == 0 {
        // No size estimate yet: the total stays unknown. Pretending the bytes
        // on disk are the whole file would show "1 MB of 1 MB" while the
        // episode is still downloading.
        return (downloaded, None, 0);
    }
    // The size of an HLS stream is an estimate from its advertised bitrate,
    // and a real stream regularly delivers more bytes than that. Reporting a
    // total below the bytes already on disk produces "177 MB of 164 MB" and a
    // percentage over 100. The denominator only ever grows, so it still never
    // fluctuates downwards and the percentage stays monotonic.
    let frozen = frozen.max(downloaded);
    let reported = Some(frozen);
    (downloaded, reported, frozen)
}

fn absolute_url(base: &str, reference: &str) -> Result<String, String> {
    let parsed = reqwest::Url::parse(base).map_err(|e| e.to_string())?;
    parsed.join(reference).map(|u| u.to_string()).map_err(|e| e.to_string())
}

struct Variant {
    bandwidth: u64,
    height: Option<u32>,
    url: String,
}

fn parse_variants(master: &str, url: &str) -> Result<Vec<Variant>, String> {
    let mut variants = Vec::new();
    let mut bandwidth = 0u64;
    let mut height = None;
    for line in master.lines() {
        let line = line.trim();
        if let Some(info) = line.strip_prefix("#EXT-X-STREAM-INF:") {
            bandwidth = info
                .split(',')
                .find_map(|part| part.trim().strip_prefix("BANDWIDTH="))
                .and_then(|v| v.parse().ok())
                .unwrap_or(0);
            height = info.split(',').find_map(|part| part.trim().strip_prefix("RESOLUTION=")).and_then(|r| {
                r.split('x').nth(1).and_then(|h| h.parse().ok())
            });
        } else if !line.is_empty() && !line.starts_with('#') {
            variants.push(Variant { bandwidth, height, url: absolute_url(url, line)? });
            bandwidth = 0;
            height = None;
        }
    }
    Ok(variants)
}

/// Pick the exact level shown in the player when possible. HLS.js labels a
/// level `1080p` from RESOLUTION or `3000k` from BANDWIDTH; both are accepted.
pub fn first_media_url(master: &str, url: &str, quality: Option<&str>) -> Result<String, String> {
    if !master.contains("#EXT-X-STREAM-INF") {
        return Ok(url.to_string());
    }
    let variants = parse_variants(master, url)?;
    if variants.is_empty() {
        return Err("no playable variant in playlist".to_string());
    }
    if let Some(wanted) = quality.map(str::trim).filter(|q| !q.is_empty()) {
        let digits: String = wanted.chars().filter(|c| c.is_ascii_digit()).collect();
        if let Ok(n) = digits.parse::<u32>() {
            if wanted.to_ascii_lowercase().ends_with('p') {
                if let Some(v) = variants.iter().find(|v| v.height == Some(n)) {
                    return Ok(v.url.clone());
                }
            } else if wanted.to_ascii_lowercase().ends_with('k') {
                let target = n as u64 * 1000;
                if let Some(v) = variants.iter().min_by_key(|v| v.bandwidth.abs_diff(target)) {
                    return Ok(v.url.clone());
                }
            } else if let Some(v) = variants.iter().find(|v| v.height == Some(n)) {
                return Ok(v.url.clone());
            }
        }
    }
    let best = variants.iter().max_by_key(|v| v.bandwidth).ok_or("no playable variant in playlist")?;
    Ok(best.url.clone())
}

/// Best-effort size of an HLS download, so the progress bar has a denominator.
///
/// A media playlist does not announce its own size, so the old code grew
/// "downloaded" and "total" at the same time — the ratio was 100% from the
/// first segment onwards. The estimate comes from the variant bitrate and the
/// summed segment durations, and is refined while the segments arrive.
pub fn estimate_hls_total(master: &str, master_url: &str, media_url: &str, playlist: &str) -> u64 {
    let duration: f64 = playlist
        .lines()
        .filter_map(|line| line.trim().strip_prefix("#EXTINF:"))
        .filter_map(|info| info.split(',').next())
        .filter_map(|value| value.trim().parse::<f64>().ok())
        .sum();
    let segment_count = playlist
        .lines()
        .filter(|line| {
            let trimmed = line.trim();
            !trimmed.is_empty() && !trimmed.starts_with('#')
        })
        .count() as u64;
    let bandwidth = parse_variants(master, master_url)
        .ok()
        .and_then(|variants| variants.iter().find(|v| v.url == media_url).map(|v| v.bandwidth))
        .filter(|value| *value > 0)
        .unwrap_or(0);
    if bandwidth > 0 && duration > 0.0 {
        let estimate = (bandwidth as f64 / 8.0 * duration) as u64;
        if estimate > 0 {
            return estimate;
        }
    }
    // Unknown bitrate: assume a conservative 2.5 Mbit/s stream.
    segment_count.saturating_mul(2_500_000 / 8)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn download_to_library(
    app: AppHandle,
    url: String,
    kind: String,
    title_id: String,
    title: String,
    poster: Option<String>,
    season: Option<u32>,
    episode: Option<u32>,
    episode_title: Option<String>,
    mode: Option<String>,
    source: Option<String>,
    quality: Option<String>,
) -> Result<DownloadEntry, String> {
    let kind = DownloadKind::parse(&kind)?;
    let root = downloads_root(&app)?;
    let folder = title_folder(&root, &kind, &title, &title_id)?;
    let id = entry_id(&kind, &title_id, season, episode, mode.as_deref());
    let label = match (season, episode) {
        (Some(s), Some(e)) => format!("S{s:02}E{e:02}"),
        (None, Some(e)) => format!("EP{e:02}"),
        _ => "Movie".to_string(),
    };
    let suffix = mode.as_deref().unwrap_or("").to_ascii_lowercase();
    let stem = if suffix.is_empty() { label.clone() } else { format!("{label}-{suffix}") };
    let is_hls = url.contains(".m3u8");
    // The poster is copied next to the library so it still works offline. If
    // that copy fails the remote address is kept as a fallback.
    let poster_url = poster.clone();
    let saved_poster = match poster.as_deref() {
        Some(p) => save_poster(&app, p, &folder, &id).await,
        None => None,
    };

    // Freeze the size estimate at its first real value: bytes climb, the
    // denominator stays put, so neither the MB text nor the percentage jitters.
    // Atomics keep the closure Send across awaits.
    let last_downloaded = std::sync::atomic::AtomicU64::new(0u64);
    let frozen_total = std::sync::atomic::AtomicU64::new(0u64);
    let progress = |downloaded: u64, total: Option<u64>, status: &str| {
        let previous = last_downloaded.load(std::sync::atomic::Ordering::Relaxed);
        let frozen = frozen_total.load(std::sync::atomic::Ordering::Relaxed);
        let (downloaded, total, frozen) = steady_progress(previous, frozen, downloaded, total, status);
        last_downloaded.store(downloaded, std::sync::atomic::Ordering::Relaxed);
        frozen_total.store(frozen, std::sync::atomic::Ordering::Relaxed);
        emit_progress(
            &app,
            &DownloadProgress {
                id: id.clone(),
                kind: kind.as_str().to_string(),
                title_id: title_id.clone(),
                title: title.clone(),
                poster: poster.clone(),
                season,
                episode,
                label: label.clone(),
                downloaded,
                total,
                status: status.to_string(),
            },
        );
    };
    progress(0, None, "downloading");

    let downloaded = if is_hls {
        download_hls_to(&url, &folder, &stem, quality.as_deref(), &progress).await
    } else {
        download_file_to(&url, &folder.join(format!("{stem}.mp4")), &progress).await
    };
    let (path, size) = match downloaded {
        Ok(value) => value,
        Err(err) => {
            // Tell the UI the download failed, otherwise the activity dock would
            // keep spinning forever.
            progress(0, None, "error");
            return Err(err);
        }
    };

    let manifest_path = manifest_path(&app)?;
    let mut manifest = load_manifest(&app);
    manifest.items.retain(|item| item.id != id);
    let entry = DownloadEntry {
        id: id.clone(),
        kind: kind.clone(),
        title_id: title_id.clone(),
        title: title.clone(),
        poster: saved_poster,
        poster_url,
        season,
        episode,
        episode_title,
        mode,
        source,
        quality,
        path: path.to_string_lossy().to_string(),
        size,
        downloaded_at: now_ms(),
        status: "complete".to_string(),
    };
    manifest.items.insert(0, entry.clone());
    let _ = manifest_path;
    save_manifest(&app, &manifest)?;
    progress(size, Some(size), "complete");
    emit_changed(&app);
    Ok(entry)
}

async fn download_file_to<F>(
    url: &str,
    path: &Path,
    progress: &F,
) -> Result<(PathBuf, u64), String>
where
    F: Fn(u64, Option<u64>, &str),
{
    let response = reqwest::get(url).await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("download failed: {}", response.status()));
    }
    let total = response.content_length();
    let mut file = tokio::fs::File::create(path).await.map_err(|e| e.to_string())?;
    let mut stream = response.bytes_stream();
    let mut written = 0u64;
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        written += chunk.len() as u64;
        progress(written, total, "downloading");
    }
    file.flush().await.map_err(|e| e.to_string())?;
    Ok((path.to_path_buf(), written))
}

/// One part of the merged video file: the byte range a segment occupies.
#[derive(Clone, Debug, PartialEq)]
pub struct VideoPart {
    pub offset: u64,
    pub length: u64,
    pub duration: f64,
    pub discontinuity: bool,
}

/// The local playlist that points at the byte ranges of the merged video.
#[derive(Clone, Debug, PartialEq)]
pub struct LocalPlaylist {
    /// The merged video file the ranges belong to.
    pub file_name: String,
    /// The parts, in playlist order.
    pub parts: Vec<VideoPart>,
    /// The initialisation segment of an fMP4 stream, if the source used one.
    pub init_file: Option<String>,
    /// The target duration of the playlist.
    pub target_duration: u64,
    /// The media sequence of the source playlist.
    pub media_sequence: Option<String>,
}

/// Write the playlist that points at the byte ranges of the merged video.
///
/// The playlist is an index, not the video: every entry names the part of the
/// single video file that holds one segment, so the player can fetch the
/// episode piece by piece instead of loading all of it at once.
pub fn local_playlist(spec: &LocalPlaylist) -> String {
    let mut out = String::from("#EXTM3U\n#EXT-X-VERSION:4\n");
    out.push_str(&format!(
        "#EXT-X-TARGETDURATION:{}\n",
        spec.target_duration.max(1)
    ));
    if let Some(sequence) = &spec.media_sequence {
        out.push_str(&format!("#EXT-X-MEDIA-SEQUENCE:{sequence}\n"));
    }
    out.push_str("#EXT-X-PLAYLIST-TYPE:VOD\n");
    if let Some(init) = &spec.init_file {
        out.push_str(&format!("#EXT-X-MAP:URI=\"{init}\"\n"));
    }
    // A segment without a duration still needs one: the player uses it to
    // place the fragment on the timeline.
    let known: Vec<f64> = spec
        .parts
        .iter()
        .filter(|part| part.duration > 0.0)
        .map(|part| part.duration)
        .collect();
    let fallback = if known.is_empty() {
        1.0
    } else {
        known.iter().sum::<f64>() / known.len() as f64
    };
    for part in &spec.parts {
        if part.discontinuity {
            out.push_str("#EXT-X-DISCONTINUITY\n");
        }
        let duration = if part.duration > 0.0 {
            part.duration
        } else {
            fallback
        };
        out.push_str(&format!("#EXTINF:{duration:.3},\n"));
        out.push_str(&format!(
            "#EXT-X-BYTERANGE:{}@{}\n",
            part.length, part.offset
        ));
        out.push_str(&format!("{}\n", spec.file_name));
    }
    out.push_str("#EXT-X-ENDLIST\n");
    out
}

/// The value of an attribute inside a playlist tag: `URI="file.m3u8"`.
fn tag_attribute(text: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=\"");
    let start = text.find(&needle)? + needle.len();
    let end = text[start..].find('"')? + start;
    Some(text[start..end].to_string())
}

/// `1234@0` or `1234` -> the byte range it names.
fn parse_byte_range(value: &str) -> Option<(u64, u64)> {
    let value = value.trim();
    let (length, offset) = match value.split_once('@') {
        Some((length, offset)) => (length.trim(), offset.trim().parse::<u64>().ok()?),
        None => (value, 0),
    };
    let length: u64 = length.parse().ok()?;
    Some((offset, offset + length.saturating_sub(1)))
}

/// Fetch a file, or only the given byte range of it.
async fn fetch_bytes(url: &str, range: Option<(u64, u64)>) -> Result<Vec<u8>, String> {
    let client = reqwest::Client::new();
    let mut request = client.get(url);
    if let Some((start, end)) = range {
        request = request.header("Range", format!("bytes={start}-{end}"));
    }
    let response = request.send().await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("download failed: {}", response.status()));
    }
    Ok(response.bytes().await.map_err(|e| e.to_string())?.to_vec())
}

/// Download an HLS stream into a single video file.
///
/// Every segment is appended to one file as it arrives, so the folder ends up
/// with one playable video instead of hundreds of `seg_*.ts` pieces. The
/// playlist written next to it is a small index: each entry points at the
/// byte range of one segment inside that video.
pub async fn download_hls_to<F>(
    url: &str,
    folder: &Path,
    stem: &str,
    quality: Option<&str>,
    progress: &F,
) -> Result<(PathBuf, u64), String>
where
    F: Fn(u64, Option<u64>, &str),
{
    let master = reqwest::get(url)
        .await
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    if master.contains("#EXT-X-KEY") {
        return Err("encrypted HLS streams are not supported".to_string());
    }
    let media_url = first_media_url(&master, url, quality)?;
    let playlist_text = if media_url == url {
        master.clone()
    } else {
        reqwest::get(&media_url)
            .await
            .map_err(|e| e.to_string())?
            .text()
            .await
            .map_err(|e| e.to_string())?
    };
    if playlist_text.contains("#EXT-X-KEY") {
        return Err("encrypted HLS streams are not supported".to_string());
    }

    // Read the media playlist: every segment with the duration that belongs
    // to it, plus the initialisation segment of an fMP4 stream.
    let mut segments: Vec<(String, f64, bool)> = Vec::new();
    let mut duration = 0.0f64;
    let mut discontinuity = false;
    let mut target_duration = 0u64;
    let mut media_sequence: Option<String> = None;
    let mut init: Option<(String, Option<(u64, u64)>)> = None;
    for line in playlist_text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("#EXTINF:") {
            duration = rest
                .split(',')
                .next()
                .unwrap_or("")
                .trim()
                .parse::<f64>()
                .unwrap_or(0.0);
        } else if let Some(rest) = trimmed.strip_prefix("#EXT-X-TARGETDURATION:") {
            target_duration = rest.trim().parse().unwrap_or(target_duration);
        } else if let Some(rest) = trimmed.strip_prefix("#EXT-X-MEDIA-SEQUENCE:") {
            media_sequence = Some(rest.trim().to_string());
        } else if trimmed.starts_with("#EXT-X-MAP:") {
            // fMP4: an initialisation segment before the media segments.
            let uri = tag_attribute(trimmed, "URI");
            let range = tag_attribute(trimmed, "BYTERANGE").and_then(|v| parse_byte_range(&v));
            init = uri.map(|uri| (uri, range));
        } else if trimmed == "#EXT-X-DISCONTINUITY" {
            discontinuity = true;
        } else if !trimmed.starts_with('#') {
            let segment_url = absolute_url(&media_url, trimmed)?;
            segments.push((segment_url, duration, discontinuity));
            duration = 0.0;
            discontinuity = false;
        }
    }
    if segments.is_empty() {
        return Err("playlist contained no segments".to_string());
    }

    let segment_count = segments.len() as u64;
    let total_duration: f64 = segments.iter().map(|(_, duration, _)| *duration).sum();
    let mut downloaded = 0u64;
    let mut media_bytes = 0u64;
    let mut duration_done = 0.0f64;
    let mut parts: Vec<VideoPart> = Vec::with_capacity(segments.len());

    // The size of an HLS stream is never announced. The advertised bitrate is
    // a peak value and the very first segment is often smaller than the rest,
    // so both make a poor denominator: a total that is too small shows
    // "177 MB of 164 MB" and a percentage over 100. Measure the real bitrate
    // instead - the bytes per second of video that has arrived, times the
    // duration the playlist announces - and only report a total once a few
    // segments have landed. From then on the total is frozen (see
    // `steady_progress`), so the "X of Y MB" text never jumps around.
    const TRUSTED_SEGMENTS: u64 = 5;
    let trusted_after = TRUSTED_SEGMENTS.min(segment_count);
    let bitrate_estimate = estimate_hls_total(&master, url, &media_url, &playlist_text);
    let mut trusted_total: Option<u64> = None;

    // An fMP4 stream keeps its initialisation segment next to the video.
    let init_file = match init {
        Some((uri, range)) => {
            let init_url = absolute_url(&media_url, &uri)?;
            let bytes = fetch_bytes(&init_url, range).await?;
            let name = format!("{stem}-init.mp4");
            std::fs::write(folder.join(&name), &bytes).map_err(|e| e.to_string())?;
            downloaded += bytes.len() as u64;
            Some(name)
        }
        None => None,
    };

    let video_name = format!("{stem}.{}", if init_file.is_some() { "mp4" } else { "ts" });
    let video_path = folder.join(&video_name);
    let mut file = tokio::fs::File::create(&video_path)
        .await
        .map_err(|e| e.to_string())?;

    let download: Result<(), String> = async {
        let mut offset = 0u64;
        for (index, (segment_url, duration, discontinuity)) in segments.iter().enumerate() {
            let bytes = fetch_bytes(segment_url, None).await?;
            file.write_all(&bytes).await.map_err(|e| e.to_string())?;
            let length = bytes.len() as u64;
            parts.push(VideoPart {
                offset,
                length,
                duration: *duration,
                discontinuity: *discontinuity,
            });
            offset += length;
            downloaded += length;
            media_bytes += length;
            duration_done += *duration;
            // The measured bitrate is only trustworthy once a few segments
            // have landed; before that the total stays unknown instead of
            // being a guess that can be too small.
            let done = index as u64 + 1;
            if trusted_total.is_none() && done >= trusted_after {
                trusted_total = Some(if total_duration > 0.0 && duration_done > 0.0 {
                    let bytes_per_second = media_bytes as f64 / duration_done;
                    (bytes_per_second * total_duration) as u64
                } else {
                    // No usable duration in the playlist: fall back to the
                    // advertised bitrate.
                    bitrate_estimate
                });
            }
            // The total never drops below the bytes that are already on disk.
            let reported = trusted_total.map(|total| total.max(downloaded));
            progress(downloaded, reported, "downloading");
        }
        file.flush().await.map_err(|e| e.to_string())?;
        Ok(())
    }
    .await;

    if let Err(err) = download {
        // Never leave a half written video behind: without a playlist it would
        // look like a finished download.
        let _ = tokio::fs::remove_file(&video_path).await;
        if let Some(init) = &init_file {
            let _ = tokio::fs::remove_file(folder.join(init)).await;
        }
        return Err(err);
    }
    drop(file);

    let longest = parts
        .iter()
        .filter(|part| part.duration > 0.0)
        .map(|part| part.duration)
        .fold(0.0f64, f64::max);
    let playlist = local_playlist(&LocalPlaylist {
        file_name: video_name,
        parts,
        init_file,
        target_duration: target_duration.max(longest.ceil() as u64),
        media_sequence,
    });
    let playlist_path = folder.join(format!("{stem}.m3u8"));
    std::fs::write(&playlist_path, playlist).map_err(|e| e.to_string())?;
    Ok((playlist_path, downloaded))
}

#[tauri::command]
pub fn list_downloads(app: AppHandle) -> Result<DownloadManifest, String> {
    let mut manifest = load_manifest(&app);
    let before = manifest.items.len();
    // A file that was deleted behind the app's back must not stay in the
    // library: its card would open a player with nothing to play.
    manifest
        .items
        .retain(|item| !item.path.is_empty() && Path::new(&item.path).exists());
    if manifest.items.len() != before {
        save_manifest(&app, &manifest)?;
    }
    Ok(manifest)
}

#[tauri::command]
pub fn open_downloads_folder(app: AppHandle, kind: Option<String>) -> Result<(), String> {
    let root = downloads_root(&app)?;
    let path = match kind.as_deref() {
        Some(value) => root.join(DownloadKind::parse(value)?.folder()),
        None => root,
    };
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    open::that(path).map_err(|e| e.to_string())
}

fn path_within(path: &Path, root: &Path) -> bool {
    path.starts_with(root)
}

fn remove_dir_if_empty(path: &Path) {
    if let Ok(mut entries) = std::fs::read_dir(path)
        && entries.next().is_none() {
            let _ = std::fs::remove_dir(path);
        }
}

#[tauri::command]
pub fn remove_download(app: AppHandle, id: String) -> Result<(), String> {
    let root = downloads_root(&app)?;
    let mut manifest = load_manifest(&app);
    let Some(index) = manifest.items.iter().position(|item| item.id == id) else {
        return Ok(());
    };
    let entry = manifest.items[index].clone();
    let path = PathBuf::from(&entry.path);
    if path_within(&path, &root) {
        if path.is_file() {
            let _ = std::fs::remove_file(&path);
        } else if path.is_dir() {
            let _ = std::fs::remove_dir_all(&path);
        }
        if path.extension().and_then(|e| e.to_str()) == Some("m3u8") {
            // The video next to the playlist, the initialisation segment of an
            // fMP4 stream, and the segment folder older downloads used.
            for extension in ["ts", "mp4"] {
                let video = path.with_extension(extension);
                if video.is_file() {
                    let _ = std::fs::remove_file(&video);
                }
            }
            if let Some(stem) = path.file_stem().map(|s| s.to_string_lossy().to_string()) {
                let init = path.with_file_name(format!("{stem}-init.mp4"));
                if init.is_file() {
                    let _ = std::fs::remove_file(&init);
                }
            }
            let segments = path.with_extension("");
            if segments.is_dir() {
                let _ = std::fs::remove_dir_all(&segments);
            }
        }
        if let Some(parent) = path.parent() {
            remove_dir_if_empty(parent);
        }
    }
    manifest.items.remove(index);
    save_manifest(&app, &manifest)?;
    emit_changed(&app);
    Ok(())
}

#[tauri::command]
pub fn clear_downloads(app: AppHandle) -> Result<(), String> {
    let root = downloads_root(&app)?;
    for folder in ["anime", "movies", "tv"] {
        let path = root.join(folder);
        if path.exists() {
            std::fs::remove_dir_all(&path).map_err(|e| e.to_string())?;
            std::fs::create_dir_all(&path).map_err(|e| e.to_string())?;
        }
    }
    save_manifest(&app, &DownloadManifest::default())?;
    emit_changed(&app);
    Ok(())
}

fn copy_dir_all(from: &Path, to: &Path) -> Result<(), String> {
    std::fs::create_dir_all(to).map_err(|e| e.to_string())?;
    for entry in std::fs::read_dir(from).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir_all(&entry.path(), &target)?;
        } else {
            std::fs::copy(entry.path(), &target).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

fn move_path(from: &Path, to: &Path) -> Result<(), String> {
    if !from.exists() {
        return Err("source file is missing".to_string());
    }
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    if from.is_dir() {
        copy_dir_all(from, to)?;
        std::fs::remove_dir_all(from).map_err(|e| e.to_string())?;
    } else {
        std::fs::copy(from, to).map_err(|e| e.to_string())?;
        std::fs::remove_file(from).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn size_of(path: &Path) -> u64 {
    if path.is_file() {
        return std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    }
    if !path.is_dir() {
        return 0;
    }
    std::fs::read_dir(path)
        .map(|entries| entries.filter_map(Result::ok).map(|e| size_of(&e.path())).sum())
        .unwrap_or(0)
}

#[tauri::command]
pub fn import_legacy_downloads(app: AppHandle, entries: Vec<LegacyDownload>) -> Result<usize, String> {
    let root = downloads_root(&app)?;
    let mut manifest = load_manifest(&app);
    let mut added = 0usize;

    for legacy in entries {
        if legacy.path.is_empty() {
            continue;
        }
        let old = PathBuf::from(&legacy.path);
        if !old.exists() || manifest.items.iter().any(|item| item.path == legacy.path) {
            continue;
        }
        let episode = legacy.ep.map(|n| n.round().max(0.0) as u32);
        let mode = legacy.mode.filter(|m| !m.is_empty());
        let title_id = if legacy.id.is_empty() { safe_component(&legacy.title) } else { legacy.id.clone() };
        let id = entry_id(&DownloadKind::Anime, &title_id, None, episode, mode.as_deref());
        if manifest.items.iter().any(|item| item.id == id) {
            continue;
        }
        let folder = title_folder(&root, &DownloadKind::Anime, &legacy.title, &title_id)?;
        let label = episode.map(|e| format!("EP{e:02}")).unwrap_or_else(|| "EP00".to_string());
        let stem = match mode.as_deref() {
            Some(m) if !m.is_empty() => format!("{label}-{}", m.to_ascii_lowercase()),
            _ => label,
        };
        let extension = old.extension().and_then(|e| e.to_str()).unwrap_or("mp4");
        let new_path = folder.join(format!("{stem}.{extension}"));
        move_path(&old, &new_path)?;

        if extension == "m3u8" {
            let old_segments = old.with_extension("");
            let new_segments = folder.join(&stem);
            if old_segments.is_dir() {
                move_path(&old_segments, &new_segments)?;
            }
            // Older playlists used bare segment names; point them at the sibling folder.
            if let Ok(text) = std::fs::read_to_string(&new_path) {
                let rewritten: String = text
                    .lines()
                    .map(|line| {
                        let t = line.trim();
                        if !t.is_empty() && !t.starts_with('#') && !t.contains('/') {
                            format!("{stem}/{t}")
                        } else {
                            line.to_string()
                        }
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                let _ = std::fs::write(&new_path, format!("{rewritten}\n"));
            }
        }

        let size = size_of(&new_path);
        manifest.items.insert(
            0,
            DownloadEntry {
                id,
                kind: DownloadKind::Anime,
                title_id,
                title: if legacy.title.is_empty() { "Untitled".to_string() } else { legacy.title },
                poster: None,
                poster_url: None,
                season: None,
                episode,
                episode_title: None,
                mode,
                source: None,
                quality: None,
                path: new_path.to_string_lossy().to_string(),
                size,
                downloaded_at: if legacy.timestamp == 0 { now_ms() } else { legacy.timestamp },
                status: "complete".to_string(),
            },
        );
        added += 1;
    }

    save_manifest(&app, &manifest)?;
    emit_changed(&app);
    Ok(added)
}

#[tauri::command]
pub fn download_paths(app: AppHandle) -> Result<String, String> {
    let root = downloads_root(&app)?;
    Ok(root.to_string_lossy().to_string())
}
