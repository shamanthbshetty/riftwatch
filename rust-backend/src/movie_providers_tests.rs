// Tests for `movie_providers.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn movie_embeds_point_at_the_movie_page() {
    let sources = embed_sources(550, "movie", None, None);
    assert_eq!(sources.len(), 4);
    assert_eq!(sources[0]["name"], "VidSrc");
    assert_eq!(sources[0]["embedUrl"], "https://vidsrc.sh/embed/movie/550");
    assert_eq!(sources[0]["isEmbed"], true);
    assert_eq!(sources[0]["source"], "vidsrcsh");
}

#[test]
fn tv_embeds_include_season_and_episode() {
    let sources = embed_sources(1396, "tv", Some(1), Some(4));
    assert_eq!(sources.len(), 4);
    assert_eq!(
        sources[0]["embedUrl"],
        "https://vidsrc.sh/embed/tv/1396/1/4"
    );
}

#[test]
fn tv_embeds_default_to_the_first_episode() {
    let sources = embed_sources(1396, "tv", None, None);
    assert_eq!(
        sources[0]["embedUrl"],
        "https://vidsrc.sh/embed/tv/1396/1/1"
    );
}
