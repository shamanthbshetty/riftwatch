// Anime discovery JSON routes (ports of src/app/api/{health,jikan-anime,
// relations,titles,schedule,search,spotlight,trending,popular,top-rated,
// random}/route.ts). Owned by the anime migration. Shapes must match TS.
//
// The routes are grouped by feature so every file stays readable:
//   health_route    — the upstream probe behind /api/health
//   catalogue       — per-title lookups (jikan, relations, trailer, titles)
//   airing          — the airing schedule and the episode rails
//   az_catalogue    — the alphabetical catalogue
//   browse_search   — the filter browser and the search endpoint
//   rails           — the spotlight / trending / popular / top-rated shelves
//   random_pick     — the "surprise me" picker

use axum::{http::StatusCode, response::IntoResponse, Json};
use serde_json::json;

mod airing;
mod az_catalogue;
mod browse_search;
mod catalogue;
mod health_route;
mod rails;
mod random_pick;

pub use airing::{airing_rail, schedule};
pub use az_catalogue::az_list;
pub use browse_search::{browse, search};
pub use catalogue::{ep_date, jikan_anime, recommendations, relations, titles, trailer};
pub use health_route::health;
pub use rails::{popular, spotlight, top_rated, trending};
pub use random_pick::random;

// TS String(e) on an Error yields "Error: <message>".
pub(crate) fn err_502(msg: &str) -> axum::response::Response {
    (
        StatusCode::BAD_GATEWAY,
        Json(json!({ "error": format!("Error: {}", msg) })),
    )
        .into_response()
}
