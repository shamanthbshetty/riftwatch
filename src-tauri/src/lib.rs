pub mod downloads;

use std::sync::Mutex;
use std::time::Duration;
use tauri::http::{header, Response, StatusCode};
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, Position, RunEvent, Size,
    WebviewWindow, WindowEvent,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_shell::{process::CommandChild, ShellExt};
use tauri_plugin_updater::UpdaterExt;

struct BackendChild(Mutex<Option<CommandChild>>);
struct BackendPort(Mutex<Option<u16>>);
/// The update found by the last `check_update` call, kept so `install_update`
/// can install exactly what the user was shown instead of asking the feed a
/// second time (which could report a different or missing release).
#[derive(Default)]
struct PendingUpdate(Mutex<Option<tauri_plugin_updater::Update>>);

/// Event the frontend listens to while the installer downloads.
const UPDATE_PROGRESS_EVENT: &str = "update-progress";

/// How much of the installer has been downloaded so far.
#[derive(Clone, serde::Serialize)]
struct UpdateProgress {
    downloaded: u64,
    total: Option<u64>,
}

fn asset_response(asset: tauri::Asset) -> Response<Vec<u8>> {
    Response::builder()
        .header(header::CONTENT_TYPE, asset.mime_type)
        .header(header::CACHE_CONTROL, "no-cache")
        .body(asset.bytes)
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

fn not_found() -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::NOT_FOUND)
        .header(header::CONTENT_TYPE, "text/plain")
        .body(b"Not found".to_vec())
        .unwrap_or_else(|_| Response::new(Vec::new()))
}

/// Tauri's asset resolver falls back to `index.html` for *every* unknown path
/// (its SPA fallback). For dynamic routes that means the first candidate would
/// serve the home page instead of the `_` placeholder. Compare against the real
/// index asset and treat it as a miss so the next candidate gets a chance.
fn get_exact_asset<R: tauri::Runtime>(
    resolver: &tauri::AssetResolver<R>,
    candidate: &str,
    index: Option<&tauri::Asset>,
) -> Option<tauri::Asset> {
    resolver.get(candidate.to_string()).filter(|asset| {
        candidate == "index.html" || index.is_none_or(|i| i.bytes != asset.bytes)
    })
}

/// Resolves a path from the bundled static export.
///
/// Next.js static export can only emit one file per dynamic route, so this app
/// builds them with a `_` placeholder (`anime/_.html`, `movies/_/watch.html`).
/// Any unknown id under those routes falls back to the placeholder file; the
/// client component reads the real id from the URL via `useRouteParam`.
fn resolve_asset(app: &AppHandle, request_path: &str) -> Option<tauri::Asset> {
    let resolver = app.asset_resolver();
    let path = request_path.trim_start_matches('/');
    if path.is_empty() {
        return resolver.get("index.html".to_string());
    }

    let index = resolver.get("index.html".to_string());
    let mut candidates = vec![path.to_string()];
    if !path.contains('.') {
        candidates.push(format!("{path}.html"));
        candidates.push(format!("{path}/index.html"));
    }

    let segments: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if segments.len() >= 2 {
        let mut fallback = segments.clone();
        fallback[1] = "_";
        candidates.push(format!("{}.html", fallback.join("/")));
    }

    candidates
        .into_iter()
        .find_map(|candidate| get_exact_asset(&resolver, &candidate, index.as_ref()))
}

/// Next's client router asks for `.txt` RSC payloads. Static routes have them;
/// dynamic placeholders do not, so the router falls back to a full page load
/// (which `resolve_asset` can serve). The index fallback must be filtered here
/// too, otherwise an RSC request would receive HTML instead of a 404.
/// Candidate asset paths for an RSC request.
///
/// In `output: export` mode Next appends `.txt` to the pathname itself before
/// fetching a payload (it cannot rely on headers), while also sending the
/// `RSC: 1` header. So the path may arrive bare (`/watchlist`) or already
/// suffixed (`/watchlist.txt`); both must resolve to `watchlist.txt`.
pub fn rsc_candidates(request_path: &str) -> Vec<String> {
    let path = request_path.trim_start_matches('/').trim_end_matches('/');
    if path.is_empty() || path == "index.txt" {
        vec!["index.txt".to_string()]
    } else if let Some(stem) = path.strip_suffix(".txt") {
        vec![format!("{stem}.txt")]
    } else {
        vec![format!("{path}.txt"), format!("{path}/index.txt")]
    }
}

fn resolve_rsc_asset(app: &AppHandle, request_path: &str) -> Option<tauri::Asset> {
    let resolver = app.asset_resolver();
    let candidates = rsc_candidates(request_path);
    let index = resolver.get("index.html".to_string());
    candidates
        .into_iter()
        .find_map(|candidate| get_exact_asset(&resolver, &candidate, index.as_ref()))
}

fn handle_asset_request(app: &AppHandle, request: &tauri::http::Request<Vec<u8>>) -> Response<Vec<u8>> {
    let path = request.uri().path();
    let wants_rsc = request
        .uri()
        .query()
        .is_some_and(|query| query.contains("_rsc="))
        || request.headers().contains_key("RSC");

    if wants_rsc {
        return resolve_rsc_asset(app, path)
            .map(asset_response)
            .unwrap_or_else(not_found);
    }

    match resolve_asset(app, path) {
        Some(asset) => {
            // Inject the sidecar port into HTML pages so the frontend can
            // reach the backend without relying on Tauri IPC (which can hang
            // during early load). The port is already known by the time any
            // page is served.
            if asset.mime_type.starts_with("text/html") {
                let port = app
                    .try_state::<BackendPort>()
                    .and_then(|s| *s.0.lock().unwrap());
                if let Some(port) = port {
                    let script = format!(
                        "<script>window.__RIFTWATCH_PORT__={};</script>",
                        port
                    );
                    let html = String::from_utf8_lossy(&asset.bytes);
                    let injected = html.replacen("<head>", &format!("<head>{}", script), 1);
                    return Response::builder()
                        .header(header::CONTENT_TYPE, asset.mime_type)
                        .header(header::CACHE_CONTROL, "no-cache")
                        .body(injected.into_bytes())
                        .unwrap_or_else(|_| Response::new(Vec::new()));
                }
            }
            asset_response(asset)
        }
        None => not_found(),
    }
}


/// Copies a `.env.local` from the checkout (or next to the executable) into the
/// per-user config dir the first time the desktop app runs. Installed users can
/// also drop the file there manually.
fn seed_env_file(config_dir: &std::path::Path) {
    let dest = config_dir.join(".env.local");
    if dest.exists() {
        return;
    }

    let mut candidates: Vec<std::path::PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.clone());
        if let Some(parent) = cwd.parent() {
            candidates.push(parent.to_path_buf());
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut dir = exe.parent().map(|p| p.to_path_buf());
        for _ in 0..5 {
            let Some(current) = dir else { break };
            candidates.push(current.clone());
            dir = current.parent().map(|p| p.to_path_buf());
        }
    }

    for dir in candidates {
        let src = dir.join(".env.local");
        if src.exists() {
            let _ = std::fs::copy(&src, &dest);
            return;
        }
    }
}


/// Spawns the Rust backend sidecar and watches its stdout for the port marker.
///
/// The backend is started with `PORT=0` so the OS assigns a free port; this
/// avoids clashing with a stale backend or a dev server on 3001. The frontend
/// asks for the port through the `get_backend_port` command.
fn spawn_backend(app: &AppHandle) -> Result<CommandChild, Box<dyn std::error::Error>> {
    let mut command = app.shell().sidecar("riftwatch-backend")?;

    // The backend reads `.env.local` from its working directory. In the
    // desktop app that is the per-user config dir. Seed it from the repo the
    // first time the app runs from a checkout, then let the user edit it.
    if let Ok(config_dir) = app.path().app_config_dir() {
        let _ = std::fs::create_dir_all(&config_dir);
        seed_env_file(&config_dir);
        command = command.current_dir(&config_dir);
    }

    command = command.env("PORT", "0").env("RIFTWATCH_BIND", "127.0.0.1");

    // The sidecar serves the offline library over HTTP: the webview cannot
    // read those files with the byte ranges the player needs.
    if let Ok(root) = downloads::downloads_root(app) {
        command = command.env("RIFTWATCH_DOWNLOADS_DIR", root.to_string_lossy().to_string());
    }

    let (mut rx, child) = command.spawn()?;

    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        use tauri_plugin_shell::process::CommandEvent;
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(bytes) => {
                    let line = String::from_utf8_lossy(&bytes);
                    if let Some(port) = line.trim().strip_prefix("RIFTWATCH_PORT=")
                        && let Ok(port) = port.parse::<u16>()
                            && let Some(state) = handle.try_state::<BackendPort>() {
                                *state.0.lock().unwrap() = Some(port);
                            }
                }
                CommandEvent::Terminated(_) => break,
                _ => {}
            }
        }
    });

    Ok(child)
}

fn kill_backend(app: &AppHandle) {
    if let Some(state) = app.try_state::<BackendChild>()
        && let Some(child) = state.0.lock().unwrap().take() {
            let _ = child.kill();
        }
}

#[tauri::command]
fn get_backend_port(state: tauri::State<BackendPort>) -> Option<u16> {
    *state.0.lock().unwrap()
}

/// The running app's own version, straight from the bundle metadata.
///
/// The update store only knows the version after a (network) update check, so
/// Settings queries this separately to always show what is actually installed.
#[tauri::command]
fn get_app_version() -> String {
    // The Tauri crate's version is kept in lockstep with the bundle version.
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn check_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
) -> Result<Option<serde_json::Value>, String> {
    // GitHub's asset CDN resolves to several IPs; on networks where one is
    // unreachable the default connect timeout stalls the check for ~20s
    // before reqwest tries the next one. Fail over quickly instead.
    let updater = app
        .updater_builder()
        .configure_client(|client| client.connect_timeout(Duration::from_secs(3)))
        .build()
        .map_err(|e| e.to_string())?;
    let update = updater.check().await.map_err(|e| e.to_string())?;
    let Some(update) = update else {
        *pending.0.lock().unwrap() = None;
        return Ok(None);
    };
    // The feed carries the installer size per platform. Tauri's Update object
    // keeps the raw feed JSON, so read the entry whose URL matches the update
    // we are offering — no second network request is needed.
    let size = update
        .raw_json
        .get("platforms")
        .and_then(|platforms| platforms.as_object())
        .and_then(|platforms| {
            platforms
                .values()
                .find(|entry| {
                    entry
                        .get("url")
                        .and_then(|u| u.as_str())
                        .is_some_and(|u| u == update.download_url.as_str())
                })
                .or_else(|| {
                    let wanted = update.target.replace('-', "_");
                    platforms
                        .iter()
                        .find(|(key, _)| key.replace('-', "_").contains(&wanted))
                        .map(|(_, value)| value)
                })
        })
        .and_then(|entry| entry.get("size"))
        .and_then(|size| size.as_u64());
    let payload = serde_json::json!({
        "version": update.version,
        "currentVersion": update.current_version,
        "notes": update.body,
        "date": update.date.map(|d| d.to_string()),
        "size": size,
    });
    // Remember it so `install_update` installs exactly what we just showed.
    *pending.0.lock().unwrap() = Some(update);
    Ok(Some(payload))
}

#[tauri::command]
async fn install_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, PendingUpdate>,
) -> Result<(), String> {
    // Prefer the update the user was shown. Only fall back to asking the
    // feed again when we have nothing pending (e.g. the app restarted between
    // the check and the click).
    // Take the pending update out of the mutex first: holding the guard
    // across an `.await` would make this future non-Send.
    let pending_update = pending.0.lock().unwrap().take();
    let update = match pending_update {
        Some(update) => update,
        None => {
            let updater = app
                .updater_builder()
                .configure_client(|client| client.connect_timeout(Duration::from_secs(3)))
                .build()
                .map_err(|e| e.to_string())?;
            updater
                .check()
                .await
                .map_err(|e| e.to_string())?
                .ok_or_else(|| "No update available".to_string())?
        }
    };
    // Stop the sidecar before the installer replaces files in place.
    kill_backend(&app);
    // Report download progress so the prompt can show a real bar. The
    // updater hands us the size of each chunk, so we add it up ourselves and
    // only emit every 64 KB to keep the event stream small.
    let progress_app = app.clone();
    let downloaded = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let reported = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let downloaded_cb = downloaded.clone();
    let reported_cb = reported.clone();
    let result = update
        .download_and_install(
            move |chunk, total| {
                let seen = downloaded_cb
                    .fetch_add(chunk as u64, std::sync::atomic::Ordering::Relaxed)
                    + chunk as u64;
                let last = reported_cb.load(std::sync::atomic::Ordering::Relaxed);
                if seen - last < 64 * 1024 {
                    return;
                }
                reported_cb.store(seen, std::sync::atomic::Ordering::Relaxed);
                let _ = progress_app.emit(
                    UPDATE_PROGRESS_EVENT,
                    UpdateProgress {
                        downloaded: seen,
                        total,
                    },
                );
            },
            || {},
        )
        .await;
    if let Err(err) = result {
        // Keep the app usable if the install fails.
        if let Ok(child) = spawn_backend(&app)
            && let Some(state) = app.try_state::<BackendChild>() {
                *state.0.lock().unwrap() = Some(child);
            }
        return Err(err.to_string());
    }
    Ok(())
}

#[derive(serde::Serialize, serde::Deserialize)]
struct SavedWindow {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    #[serde(default)]
    maximized: bool,
}

fn window_state_path(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("window-state.json"))
}

fn load_saved_window(app: &AppHandle) -> Option<SavedWindow> {
    let bytes = std::fs::read(window_state_path(app).ok()?).ok()?;
    serde_json::from_slice::<SavedWindow>(&bytes).ok()
}

/// Shows the main window and applies the saved placement (or maximized state).
///
/// A hidden Tauri window starts at off-screen/minimized coordinates on
/// Windows, so it has to be centred and shown *before* maximizing or moving it
/// — calling `maximize()` on the hidden window leaves it invisible.
fn show_with_saved_window_state(app: &AppHandle, saved: Option<SavedWindow>) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.center();
    let _ = window.show();
    match saved {
        Some(saved) if saved.maximized => {
            let _ = window.maximize();
        }
        // A minimized window is reported at (-32000, -32000) with a zero inner
        // size, and a window that was on a monitor which is no longer attached
        // sits outside every screen. Restoring either one would open the app
        // where nobody can see it, so fall back to a centered window instead.
        Some(saved) if is_usable_window_state(&saved) && is_on_a_screen(&window, &saved) => {
            // We saved outer pixels; set_position uses physical coordinates so
            // DPI scaling cannot drift the placement on restore.
            let _ = window.set_position(Position::Physical(PhysicalPosition {
                x: saved.x as i32,
                y: saved.y as i32,
            }));
            // `saved.width/height` are the logical *inner* size; set_size uses
            // inner dimensions too, so the window frame is added exactly once.
            let _ = window.set_size(Size::Logical(LogicalSize {
                width: saved.width,
                height: saved.height,
            }));
        }
        _ => {
            let _ = window.set_size(Size::Logical(LogicalSize {
                width: 1180.0,
                height: 700.0,
            }));
            let _ = window.center();
        }
    }
    let _ = window.set_focus();
}

/// True when the saved rectangle describes a window a person could use.
fn is_usable_window_state(saved: &SavedWindow) -> bool {
    saved.width >= 320.0 && saved.height >= 240.0 && saved.x > -10_000.0 && saved.y > -10_000.0
}

/// True when the saved position still lands on one of the attached screens.
fn is_on_a_screen(window: &WebviewWindow, saved: &SavedWindow) -> bool {
    let Ok(monitors) = window.available_monitors() else {
        return true;
    };
    if monitors.is_empty() {
        return true;
    }
    let scale = window.scale_factor().unwrap_or(1.0);
    let width = saved.width * scale;
    let height = saved.height * scale;
    monitors.iter().any(|monitor| {
        let position = monitor.position();
        let size = monitor.size();
        let left = position.x as f64;
        let top = position.y as f64;
        let right = left + size.width as f64;
        let bottom = top + size.height as f64;
        saved.x < right && saved.x + width > left && saved.y < bottom && saved.y + height > top
    })
}

fn save_window_state(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    // A minimized window has no meaningful geometry: Windows reports a zero
    // inner size and an off-screen position. Saving that would make the next
    // launch open the app invisibly.
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    if size.width == 0 || size.height == 0 {
        return;
    }
    let scale = window.scale_factor().unwrap_or(1.0);
    let saved = SavedWindow {
        x: position.x as f64,
        y: position.y as f64,
        width: size.width as f64 / scale,
        height: size.height as f64 / scale,
        maximized: window.is_maximized().unwrap_or(false),
    };
    if let Ok(bytes) = serde_json::to_vec(&saved)
        && let Ok(path) = window_state_path(app) {
            let _ = std::fs::write(path, bytes);
        }
}

fn safe_download_name(filename: &str) -> String {
    filename
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' })
        .collect()
}

fn downloads_dir(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Ask the user where to save an episode. Returns None when cancelled.
#[tauri::command]
async fn pick_save_location(app: AppHandle, filename: String) -> Option<String> {
    let (tx, rx) = std::sync::mpsc::channel();
    app.dialog()
        .file()
        .set_title("Save episode")
        .set_file_name(&filename)
        .add_filter("Video", &["mp4"])
        .save_file(move |path| {
            let _ = tx.send(path.and_then(|p| p.into_path().ok())
                .map(|p| p.to_string_lossy().to_string()));
        });
    rx.recv().ok().flatten()
}

fn absolute_url(base: &str, reference: &str) -> Result<String, String> {
    let parsed = reqwest::Url::parse(base).map_err(|e| e.to_string())?;
    parsed
        .join(reference)
        .map(|url| url.to_string())
        .map_err(|e| e.to_string())
}

/// Save a direct media stream (MP4) to the per-user downloads folder.
#[tauri::command]
async fn download_offline(
    app: AppHandle,
    url: String,
    filename: String,
    destination: Option<String>,
) -> Result<String, String> {
    use futures_util::StreamExt;
    use tokio::io::AsyncWriteExt;

    let path = match destination {
        Some(p) => std::path::PathBuf::from(p),
        None => downloads_dir(&app)?.join(safe_download_name(&filename)),
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let response = reqwest::get(&url).await.map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("download failed: {}", response.status()));
    }
    let mut file = tokio::fs::File::create(&path).await.map_err(|e| e.to_string())?;
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
    }
    file.flush().await.map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

/// Download an HLS stream without any external tools: pick the best variant,
/// fetch every segment next to a rewritten local playlist. Encrypted streams
/// are rejected rather than producing a broken offline copy.
#[tauri::command]
async fn download_hls(
    app: AppHandle,
    url: String,
    filename: String,
    destination: Option<String>,
) -> Result<String, String> {
    let safe = safe_download_name(&filename);
    let (root, base) = match destination {
        Some(p) => {
            let chosen = std::path::PathBuf::from(p);
            let base = chosen
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| safe.trim_end_matches(".mp4").to_string());
            let dir = chosen.parent().unwrap_or(std::path::Path::new(".")).to_path_buf();
            (dir, base)
        }
        None => (
            downloads_dir(&app)?,
            safe.strip_suffix(".mp4").unwrap_or(&safe).to_string(),
        ),
    };
    let segment_dir = root.join(&base);
    std::fs::create_dir_all(&segment_dir).map_err(|e| e.to_string())?;
    let playlist_path = root.join(format!("{base}.m3u8"));

    let master = reqwest::get(&url)
        .await
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    if master.contains("#EXT-X-KEY") {
        return Err("encrypted HLS streams are not supported".to_string());
    }

    // Master playlist → choose the highest-bandwidth variant.
    let media_url = if master.contains("#EXT-X-STREAM-INF") {
        let mut best: Option<(u64, String)> = None;
        let mut bandwidth = 0u64;
        for line in master.lines() {
            let line = line.trim();
            if let Some(info) = line.strip_prefix("#EXT-X-STREAM-INF:") {
                bandwidth = info
                    .split(',')
                    .find_map(|part| part.trim().strip_prefix("BANDWIDTH="))
                    .and_then(|v| v.parse().ok())
                    .unwrap_or(0);
            } else if !line.is_empty() && !line.starts_with('#') {
                let candidate = (bandwidth, line.to_string());
                if best.as_ref().is_none_or(|b| candidate.0 > b.0) {
                    best = Some(candidate);
                }
            }
        }
        match best {
            Some((_, variant)) => absolute_url(&url, &variant)?,
            None => return Err("no playable variant in playlist".to_string()),
        }
    } else {
        url.clone()
    };

    let playlist = if media_url == url {
        master
    } else {
        reqwest::get(&media_url)
            .await
            .map_err(|e| e.to_string())?
            .text()
            .await
            .map_err(|e| e.to_string())?
    };
    if playlist.contains("#EXT-X-KEY") {
        return Err("encrypted HLS streams are not supported".to_string());
    }

    let mut local = String::from("#EXTM3U\n#EXT-X-VERSION:3\n");
    let mut index = 0usize;
    let mut last_info = String::new();
    for line in playlist.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("#EXTINF:") {
            last_info = trimmed.to_string();
        } else if trimmed.starts_with("#EXT-X-TARGETDURATION")
            || trimmed.starts_with("#EXT-X-MEDIA-SEQUENCE")
            || trimmed.starts_with("#EXT-X-PLAYLIST-TYPE")
        {
            local.push_str(trimmed);
            local.push('\n');
        } else if !trimmed.is_empty() && !trimmed.starts_with('#') {
            let segment_url = absolute_url(&media_url, trimmed)?;
            let bytes = reqwest::get(&segment_url)
                .await
                .map_err(|e| e.to_string())?
                .bytes()
                .await
                .map_err(|e| e.to_string())?;
            let name = format!("seg_{index:05}.ts");
            std::fs::write(segment_dir.join(&name), bytes).map_err(|e| e.to_string())?;
            if !last_info.is_empty() {
                local.push_str(&last_info);
                local.push('\n');
                last_info.clear();
            }
            local.push_str(&name);
            local.push('\n');
            index += 1;
        }
    }
    if index == 0 {
        return Err("playlist contained no segments".to_string());
    }
    local.push_str("#EXT-X-ENDLIST\n");
    std::fs::write(&playlist_path, local).map_err(|e| e.to_string())?;
    Ok(playlist_path.to_string_lossy().to_string())
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    open::that(&url).map_err(|e| e.to_string())
}

#[tauri::command]
fn reset_window(app: AppHandle) -> Result<(), String> {
    let _ = std::fs::remove_file(window_state_path(&app)?);
    if let Some(window) = app.get_webview_window("main") {
        // A maximized window ignores set_size/center; leave maximized state
        // first so "Reset window" actually restores the default windowed size.
        let _ = window.unmaximize();
        let _ = window.set_size(Size::Logical(LogicalSize {
            width: 1180.0,
            height: 700.0,
        }));
        let _ = window.center();
        let _ = window.set_focus();
    }
    Ok(())
}

/// Periodic snapshot of the webview's localStorage export. Keeps the newest
/// five so a bad import or a crash never destroys the only copy.
#[tauri::command]
fn save_auto_backup(app: AppHandle, contents: String) -> Result<(), String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("backups");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    std::fs::write(dir.join(format!("auto-{stamp}.json")), contents)
        .map_err(|e| e.to_string())?;

    let mut snapshots: Vec<std::path::PathBuf> = std::fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with("auto-") && n.ends_with(".json")))
        .collect();
    snapshots.sort();
    while snapshots.len() > 5 {
        let _ = std::fs::remove_file(snapshots.remove(0));
    }
    Ok(())
}

/// The NSIS installer stamps this AppUserModelID on our shortcuts. Set it on
/// the process too: when an update relaunches the exe directly (not through
/// the shortcut) Windows otherwise invents a different identity and shows a
/// second taskbar icon, forcing the user to unpin and re-pin.
#[cfg(target_os = "windows")]
fn set_app_user_model_id(id: &str) {
    use windows_sys::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
    let wide: Vec<u16> = id.encode_utf16().chain(std::iter::once(0)).collect();
    // A failure only affects taskbar grouping, never the app itself.
    unsafe { SetCurrentProcessExplicitAppUserModelID(wide.as_ptr()); }
}

/// Hand the unused pages of the WebView2 processes back to Windows.
///
/// Chromium keeps a lot of memory resident even when the app has been open for
/// hours: the GPU process alone can sit on a hundred megabytes of textures and
/// caches that nothing is using. Trimming the working set moves those pages
/// out of physical RAM - they stay in the process, so nothing is lost, and the
/// OS faults them back in when the user interacts with the app again.
#[cfg(target_os = "windows")]
fn trim_webview_working_sets() {
    use std::collections::HashSet;
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::ProcessStatus::EmptyWorkingSet;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_SET_QUOTA,
    };

    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut processes: Vec<(u32, u32)> = Vec::new();
        if Process32FirstW(snapshot, &mut entry) != 0 {
            loop {
                processes.push((entry.th32ProcessID, entry.th32ParentProcessID));
                if Process32NextW(snapshot, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snapshot);

        // The WebView2 browser process is our own child; the renderer, the GPU
        // process and the utility processes are its children.
        let own = std::process::id();
        let mut targets: HashSet<u32> = HashSet::new();
        for (pid, parent) in &processes {
            if *parent == own {
                targets.insert(*pid);
            }
        }
        let roots: Vec<u32> = targets.iter().copied().collect();
        for (pid, parent) in &processes {
            if roots.contains(parent) {
                targets.insert(*pid);
            }
        }

        for pid in targets {
            let handle = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_INFORMATION, 0, pid);
            if !handle.is_null() {
                EmptyWorkingSet(handle);
                CloseHandle(handle);
            }
        }
    }
}

/// Other platforms have no equivalent knob, so this is a no-op there.
#[cfg(not(target_os = "windows"))]
fn trim_webview_working_sets() {}

/// Release the webview's idle memory back to the operating system.
///
/// The frontend calls this when the app has been sitting in the background:
/// nothing is lost, but the machine gets the pages back instead of the app
/// holding on to them for hours.
#[tauri::command]
fn trim_memory() {
    trim_webview_working_sets();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .register_uri_scheme_protocol("riftwatch", |ctx, request| {
            handle_asset_request(ctx.app_handle(), &request)
        })
        .manage(BackendChild(Mutex::new(None)))
        .manage(BackendPort(Mutex::new(None)))
        .manage(PendingUpdate::default())
        .invoke_handler(tauri::generate_handler![
            get_backend_port,
            get_app_version,
            check_update,
            install_update,
            save_auto_backup,
            reset_window,
            trim_memory,
            open_external,
            download_offline,
            download_hls,
            pick_save_location,
            downloads::download_to_library,
            downloads::list_downloads,
            downloads::open_downloads_folder,
            downloads::remove_download,
            downloads::clear_downloads,
            downloads::import_legacy_downloads,
            downloads::download_paths
        ])
        .setup(|app| {
            #[cfg(target_os = "windows")]
            set_app_user_model_id(&app.config().identifier);
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            // Restore the last window placement (including maximized state)
            // if we have one; otherwise center it so it can never open
            // behind the taskbar / off-screen.
            let saved = load_saved_window(app.handle());
            show_with_saved_window_state(app.handle(), saved);

            // System media keys. The frontend turns these events into the same
            // actions as the player's keyboard shortcuts.
            let shortcut_handle = app.handle().clone();
            for (shortcut, event) in [
                ("MediaPlayPause", "rw-media-play-pause"),
                ("MediaNextTrack", "rw-media-next"),
                ("MediaPrevTrack", "rw-media-prev"),
            ] {
                let handle = shortcut_handle.clone();
                let name = event.to_string();
                if let Err(error) =
                    app.global_shortcut()
                        .on_shortcut(shortcut, move |_app, _shortcut, state| {
                            if state.state == ShortcutState::Pressed {
                                let _ = handle.emit(&name, ());
                            }
                        })
                {
                    log::debug!("could not register media shortcut {shortcut}: {error}");
                }
            }

            let child = spawn_backend(app.handle())?;
            if let Some(state) = app.try_state::<BackendChild>() {
                *state.0.lock().unwrap() = Some(child);
            }

            // Update checks are driven from the frontend (check_update /
            // install_update) so the prompt matches the app's own design.
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|handle, event| {
        match event {
            // The window is still alive here, so its position/size are valid.
            RunEvent::WindowEvent {
                event: WindowEvent::CloseRequested { .. },
                ..
            } => save_window_state(handle),
            RunEvent::Exit => {
                save_window_state(handle);
                kill_backend(handle);
            }
            _ => {}
        }
    });
}
