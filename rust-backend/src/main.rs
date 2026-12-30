use axum::{
    extract::State,
    response::{IntoResponse, Json},
    routing::get,
    Router,
};
use serde_json::json;
use std::net::SocketAddr;
use tower_http::{cors::CorsLayer, trace::TraceLayer};

use providers::ProviderConfig;
use upstream::Upstream;

mod allanime_client;
mod anilist;
mod catalogue;
mod config;
mod genre;
mod logging;
mod media_alias;
mod media_id;
mod media_probe;
mod movie_providers;
mod providers;
mod routes;
mod safe_url;
mod scrapers;
#[allow(dead_code)]
mod subtitle_sources;
mod subtitles;
mod title_score;
mod tmdb;
mod upstream;

#[derive(Clone)]
pub struct AppState {
    pub http: reqwest::Client,
    /// Same client but with redirects disabled — proxies re-validate every hop
    /// through `safe_url::safe_get` instead of following them blindly.
    pub http_safe: reqwest::Client,
    /// Media streaming client: no total request timeout. A total timeout cuts
    /// long downloads off mid-body (a 30s cap severed every video stream and
    /// looked like an endless buffering stall). Idle reads are still bounded so
    /// a dead connection cannot hang a player forever.
    pub http_stream: reqwest::Client,
    /// Shared provider client with per-service pacing, retries and caches.
    pub upstream: Upstream,
    /// Configurable independent metadata provider endpoints.
    pub providers: ProviderConfig,
}

// Desktop app: a handful of worker threads is plenty and keeps idle CPU/memory low.
#[tokio::main(flavor = "multi_thread", worker_threads = 2)]
async fn main() {
    config::load_env();
    logging::init();
    anilist::memo_load();
    media_alias::load();

    let client = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36")
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .expect("http client");

    let client_safe = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36")
        .timeout(std::time::Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("http safe client");

    let client_stream = reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36")
        .connect_timeout(std::time::Duration::from_secs(15))
        // Per-read idle timeout only — never a total body deadline.
        .read_timeout(std::time::Duration::from_secs(25))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("http stream client");

    let state = AppState {
        upstream: Upstream::new(client.clone()),
        providers: ProviderConfig::from_env(),
        http: client,
        http_safe: client_safe,
        http_stream: client_stream,
    };

    let app = Router::new()
        .route("/health", get(health))
        // Where the backend writes its log, so the app can show users the path
        // when they report a problem. Only the path is exposed, never the
        // contents.
        .route("/api/logs/path", get(log_path))
        // Phase 1: proxy routes
        .route("/api/movies/m3u8-proxy", get(routes::m3u8_proxy::handler))
        .route("/api/movies/mp4-proxy", get(routes::mp4_proxy::handler))
        .route(
            "/api/movies/subtitle-proxy",
            get(routes::subtitle_proxy::handler),
        )
        .route("/api/proxy", get(routes::generic_proxy::handler))
        // Offline library files, with the Range support the player needs.
        .route("/api/library/file", get(routes::library_file::handler))
        .route("/api/episodes", get(routes::episodes::handler))
        // Movie/TV JSON API (was Next.js route handlers)
        .route("/api/movies/details", get(routes::movies_api::details))
        .route("/api/movies/episodes", get(routes::movies_api::episodes))
        .route("/api/movies/popular", get(routes::movies_api::popular))
        .route(
            "/api/movies/recommendations",
            get(routes::movies_api::recommendations),
        )
        .route("/api/movies/search", get(routes::movies_api::search))
        .route("/api/movies/top-rated", get(routes::movies_api::top_rated))
        .route("/api/movies/trending", get(routes::movies_api::trending))
        .route(
            "/api/movies/tv-episodes",
            get(routes::movies_api::tv_episodes),
        )
        .route("/api/movies/videos", get(routes::movies_api::videos))
        .route("/api/movies/trailer", get(routes::movies_api::trailer))
        .route("/api/movies/stream", get(routes::movies_api::stream))
        // Upstream calls the webview cannot make itself. Routing them through
        // the sidecar keeps the browser origin out of the picture and gives
        // them the shared pacing, caching and circuit breaking.
        .route("/api/skip-times", get(routes::skip_times::handler))
        .route("/api/releases/latest", get(routes::releases::handler))
        // Anime discovery JSON API (was Next.js route handlers)
        .route("/api/health", get(routes::anime_api::health))
        .route("/api/jikan-anime", get(routes::anime_api::jikan_anime))
        .route("/api/anime/ep-date", get(routes::anime_api::ep_date))
        .route("/api/relations", get(routes::anime_api::relations))
        .route("/api/anime/trailer", get(routes::anime_api::trailer))
        .route(
            "/api/anime/recommendations",
            get(routes::anime_api::recommendations),
        )
        .route("/api/titles", get(routes::anime_api::titles))
        .route("/api/schedule", get(routes::anime_api::schedule))
        .route("/api/browse", get(routes::anime_api::browse))
        .route("/api/anime/airing", get(routes::anime_api::airing_rail))
        .route("/api/az", get(routes::anime_api::az_list))
        .route("/api/search", get(routes::anime_api::search))
        .route("/api/spotlight", get(routes::anime_api::spotlight))
        .route("/api/trending", get(routes::anime_api::trending))
        .route("/api/popular", get(routes::anime_api::popular))
        .route("/api/top-rated", get(routes::anime_api::top_rated))
        .route("/api/random", get(routes::anime_api::random))
        .route("/api/stream", get(routes::stream::handler))
        // WebView2 enforces Private Network Access: requests from the
        // riftwatch:// page to 127.0.0.1 need this header or they stall.
        .layer(CorsLayer::permissive().allow_private_network(true))
        .layer(TraceLayer::new_for_http())
        .with_state(state);

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3001);
    // Desktop sidecars bind loopback only (RIFTWATCH_BIND=127.0.0.1); the dev
    // server keeps 0.0.0.0 so LAN access still works.
    let bind: std::net::IpAddr = std::env::var("RIFTWATCH_BIND")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(std::net::IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED));
    let addr = SocketAddr::new(bind, port);
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    let bound = listener.local_addr().unwrap();
    // The local playlists point at their files with absolute URLs, so the
    // sidecar needs to know the port it ended up on.
    routes::library_file::set_port(bound.port());
    tracing::info!("riftwatch-backend listening on {}", bound);
    // Machine-readable line for the Tauri sidecar supervisor. PORT=0 lets the
    // OS pick a free port; the desktop app reads this to build its API base URL.
    println!("RIFTWATCH_PORT={}", bound.port());
    axum::serve(listener, app).await.unwrap();
}

async fn health(State(state): State<AppState>) -> impl IntoResponse {
    // The catalogue configuration is part of the diagnostics: a user whose
    // movies are empty needs to know whether TMDB is configured and which
    // independent providers are standing in for it. No secret is exposed.
    let tmdb_configured = !config::env_str("TMDB_API_KEY", "").is_empty();
    Json(json!({
        "ok": true,
        "catalogue": {
            "tmdb": tmdb_configured,
            "primary": if tmdb_configured { "tmdb" } else { "cinemeta" },
            "fallbacks": ["cinemeta", "tvmaze", "wikidata"],
            "providers": {
                "cinemeta": state.providers.cinemeta_base,
                "tvmaze": state.providers.tvmaze_base,
                "wikidata": state.providers.wikidata_base,
            },
        },
    }))
}

async fn log_path() -> impl IntoResponse {
    Json(json!({ "path": logging::log_file_path() }))
}
