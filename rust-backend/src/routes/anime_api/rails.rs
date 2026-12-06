// The home-page shelves: spotlight, trending, popular and top rated.

use axum::{extract::State, response::IntoResponse, Json};

use crate::anilist;
use crate::AppState;

use super::err_502;

// ── /api/spotlight ──

pub async fn spotlight(State(state): State<AppState>) -> impl IntoResponse {
    match anilist::get_ani_spotlight(&state.http).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/trending ──

pub async fn trending(State(state): State<AppState>) -> impl IntoResponse {
    match anilist::get_ani_trending(&state.http).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/popular ──

pub async fn popular(State(state): State<AppState>) -> impl IntoResponse {
    match anilist::get_ani_popular(&state.http).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}

// ── /api/top-rated ──

pub async fn top_rated(State(state): State<AppState>) -> impl IntoResponse {
    match anilist::get_ani_top_rated(&state.http).await {
        Ok(v) => Json(v).into_response(),
        Err(e) => err_502(&e),
    }
}
