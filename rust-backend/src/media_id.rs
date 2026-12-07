// Source-aware movie/TV identifiers.
//
// Bare decimal IDs predate the fallback catalogue and always mean TMDB. New
// titles from independent providers use an explicit source prefix so their
// native ID can never be mistaken for a TMDB ID by a playback provider.

use serde_json::Value;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MediaKind {
    Movie,
    Tv,
}

impl MediaKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Movie => "movie",
            Self::Tv => "tv",
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub enum MediaId {
    Tmdb(u32),
    Imdb(String),
    Tvmaze(u32),
}

impl MediaId {
    /// Parse the `id` query/path value used by the movie and TV routes.
    pub fn parse(raw: &str) -> Result<Self, String> {
        let value = raw.trim();
        if value.is_empty() {
            return Err("id required".into());
        }
        // `|` is a delimiter in localStorage resume/history keys. Reject it
        // instead of allowing two catalogue identities to collide there.
        if value.len() > 160 || value.contains('|') {
            return Err("invalid id".into());
        }

        if let Some(native) = value.strip_prefix("tmdb:") {
            return parse_tmdb(native);
        }
        if let Some(native) = value.strip_prefix("imdb:") {
            return parse_imdb(native);
        }
        if let Some(native) = value.strip_prefix("tvmaze:") {
            return parse_tvmaze(native);
        }
        if value.contains(':') {
            return Err("unknown media id source".into());
        }

        // Backwards compatibility: every existing bare ID is a TMDB ID.
        parse_tmdb(value)
    }

    pub fn as_tmdb(&self) -> Option<u32> {
        match self {
            Self::Tmdb(id) => Some(*id),
            _ => None,
        }
    }

    pub fn as_imdb(&self) -> Option<&str> {
        match self {
            Self::Imdb(id) => Some(id),
            _ => None,
        }
    }

    /// Canonical value persisted in watchlists, history, and resume keys.
    pub fn canonical(&self) -> String {
        match self {
            Self::Tmdb(id) => id.to_string(),
            Self::Imdb(id) => format!("imdb:{id}"),
            Self::Tvmaze(id) => format!("tvmaze:{id}"),
        }
    }

    /// JSON representation that keeps legacy TMDB IDs numeric.
    pub fn to_json(&self) -> Value {
        match self {
            Self::Tmdb(id) => Value::from(*id),
            _ => Value::String(self.canonical()),
        }
    }
}

fn parse_tmdb(raw: &str) -> Result<MediaId, String> {
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err("invalid TMDB id".into());
    }
    let id = raw
        .parse::<u32>()
        .map_err(|_| "invalid TMDB id".to_string())?;
    if id == 0 {
        return Err("invalid TMDB id".into());
    }
    Ok(MediaId::Tmdb(id))
}

fn parse_imdb(raw: &str) -> Result<MediaId, String> {
    let id = raw.trim();
    let Some(digits) = id.strip_prefix("tt") else {
        return Err("invalid IMDb id".into());
    };
    if !(7..=10).contains(&digits.len()) || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err("invalid IMDb id".into());
    }
    Ok(MediaId::Imdb(id.to_string()))
}

fn parse_tvmaze(raw: &str) -> Result<MediaId, String> {
    if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err("invalid TVMaze id".into());
    }
    let id = raw
        .parse::<u32>()
        .map_err(|_| "invalid TVMaze id".to_string())?;
    if id == 0 {
        return Err("invalid TVMaze id".into());
    }
    Ok(MediaId::Tvmaze(id))
}

#[cfg(test)]
#[path = "media_id_tests.rs"]
mod tests;
