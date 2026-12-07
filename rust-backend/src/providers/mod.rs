// Independent movie/TV metadata providers used when TMDB is unavailable.
//
// Each adapter returns TMDB-shaped JSON so the existing frontend contracts do
// not need a second response format. Provider-native identities remain
// explicit (`imdb:...` / `tvmaze:...`) and never collide with legacy numeric
// TMDB IDs.

pub mod cinemeta;
pub mod tvmaze;
pub mod wikidata;

use crate::config;

#[derive(Clone, Debug)]
pub struct ProviderConfig {
    pub cinemeta_base: String,
    pub tvmaze_base: String,
    pub wikidata_base: String,
    /// AnimeSkip base used for crowd-sourced OP/ED skip times.
    pub aniskip_base: String,
    /// GitHub REST API base used for the release feed.
    pub github_api_base: String,
    /// `owner/repo` of the published releases.
    pub github_repo: String,
}

impl ProviderConfig {
    pub fn from_env() -> Self {
        Self {
            cinemeta_base: config::normalize_base(&config::env_str(
                "CINEMETA_BASE_URL",
                "https://v3-cinemeta.strem.io",
            )),
            tvmaze_base: config::normalize_base(&config::env_str(
                "TVMAZE_BASE_URL",
                "https://api.tvmaze.com",
            )),
            wikidata_base: config::normalize_base(&config::env_str(
                "WIKIDATA_BASE_URL",
                "https://query.wikidata.org/sparql",
            )),
            aniskip_base: config::normalize_base(&config::env_str(
                "ANISKIP_BASE_URL",
                "https://api.aniskip.com",
            )),
            github_api_base: config::normalize_base(&config::env_str(
                "GITHUB_API_BASE_URL",
                "https://api.github.com",
            )),
            github_repo: config::env_str("GITHUB_REPO", "shamanthbshetty/riftwatch"),
        }
    }
}

impl Default for ProviderConfig {
    fn default() -> Self {
        Self::from_env()
    }
}
