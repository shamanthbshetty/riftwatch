// Normalize fallback-provider genre names into TMDB's numeric genre
// vocabulary. The existing home filters still use TMDB genre IDs, so keeping
// this mapping in the backend preserves those filters without a data migration.

pub fn movie_genre_id(name: &str) -> Option<u32> {
    let normalized = name
        .trim()
        .to_lowercase()
        .replace(['&', '/'], " and ")
        .replace('-', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let id = match normalized.as_str() {
        "action" => 28,
        "adventure" => 12,
        "animation" => 16,
        "comedy" => 35,
        "crime" => 80,
        "documentary" => 99,
        "drama" => 18,
        "family" => 10751,
        "fantasy" => 14,
        "history" => 36,
        "horror" => 27,
        "music" | "musical" => 10402,
        "mystery" => 9648,
        "romance" => 10749,
        "sci fi"
        | "science fiction"
        | "sci fi and fantasy"
        | "sci-fi and fantasy"
        | "science fiction and fantasy" => 878,
        "tv movie" => 10770,
        "thriller" => 53,
        "war" | "war and politics" => 10752,
        "western" => 37,
        _ => return None,
    };
    Some(id)
}

pub fn movie_genre_ids(names: &[String]) -> Vec<u32> {
    let mut ids = Vec::new();
    for name in names {
        let Some(id) = movie_genre_id(name) else {
            continue;
        };
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    ids
}

/// TMDB uses different IDs for a few TV genres (notably Sci-Fi & Fantasy),
/// so TV payloads must not reuse the movie mapping verbatim.
pub fn tv_genre_id(name: &str) -> Option<u32> {
    let normalized = name
        .trim()
        .to_lowercase()
        .replace(['&', '/'], " and ")
        .replace('-', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    let id = match normalized.as_str() {
        "action" | "action and adventure" => 10759,
        "animation" => 16,
        "comedy" => 35,
        "crime" => 80,
        "documentary" => 99,
        "drama" => 18,
        "family" => 10751,
        "mystery" => 9648,
        "news" => 10768,
        "reality" => 10764,
        "sci fi" | "science fiction" | "sci fi and fantasy" | "science fiction and fantasy" => {
            10765
        }
        "soap" => 10766,
        "talk" => 10767,
        "thriller" => 53,
        "war" | "war and politics" => 10752,
        "western" => 37,
        _ => return None,
    };
    Some(id)
}

pub fn tv_genre_ids(names: &[String]) -> Vec<u32> {
    let mut ids = Vec::new();
    for name in names {
        let Some(id) = tv_genre_id(name) else {
            continue;
        };
        if !ids.contains(&id) {
            ids.push(id);
        }
    }
    ids
}

#[cfg(test)]
#[path = "genre_tests.rs"]
mod tests;
