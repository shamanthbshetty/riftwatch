import { backendMediaUrl } from "./api-base";

export interface MovieResult {
  /**
   * TMDB IDs are numeric. Fallback metadata providers use prefixed IDs such
   * as `imdb:tt0111161` and `tvmaze:169`, so the UI must preserve them as
   * strings instead of coercing every title to a number.
   */
  id: number | string;
  title: string;
  name?: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average: number;
  media_type?: string;
  genre_ids?: number[];
  /** Provider-native genre names; used when TMDB genre IDs are unavailable. */
  genre_names?: string[];
}

export interface MovieDetail extends MovieResult {
  imdb_id: string | null;
  /** Numeric TMDB ID when the fallback providers know the title. */
  tmdb_id?: number | null;
  runtime: number | null;
  genres?: { id?: number; name: string }[];
  seasons?: { season_number: number; episode_count: number; name: string }[];
  number_of_seasons?: number;
  number_of_episodes?: number;
  status: string;
  tagline: string;
  belongs_to_collection?: { id: number; name: string; poster_path: string | null } | null;
  cast?: { id: number | string; name: string; character: string; profile_path: string | null }[];
}

const IMG_BASE = "https://image.tmdb.org/t/p";

/**
 * Canonical form of a catalogue identity.
 *
 * `tmdb:603` and `603` name the same title, so the key used for the
 * watchlist, the history and the resume position must not depend on how the
 * user reached the page. Prefixed IDs keep their prefix because their native
 * ID is the only thing that identifies them.
 */
export function canonicalMovieId(id: number | string): string {
  if (typeof id === "number") return String(id);
  const raw = id.trim();
  if (raw.startsWith("tmdb:")) return raw.slice("tmdb:".length);
  return raw;
}

/**
 * Build an image URL from either a legacy TMDB path or an absolute URL
 * returned by a fallback metadata provider.
 */
function imageUrl(path: string | null, size: string): string | null {
  const value = path?.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  if (value.startsWith("/api/")) return value;
  const normalized = value.startsWith("/") ? value : `/${value}`;
  return `${IMG_BASE}/${size}${normalized}`;
}

/**
 * Artwork URL ready to be handed to an `<Image src>`.
 *
 * A backend path (`/api/...`) is served by the local sidecar; the webview's
 * custom-protocol origin cannot serve it, so the path has to be pointed at the
 * sidecar first. Absolute URLs (TMDB, Cinemeta, TVMaze) pass through.
 *
 * The helper is deliberately separate from `posterUrl`/`backdropUrl`:
 * those results are also stored in the watchlist and the history, where a
 * sidecar URL with a session-specific port would be wrong to persist.
 */
export function mediaImageUrl(url: string | null): string {
  if (!url) return "";
  return backendMediaUrl(url);
}

export function posterUrl(path: string | null, size = "w500"): string | null {
  return imageUrl(path, size);
}

export function backdropUrl(path: string | null, size = "w1280"): string | null {
  return imageUrl(path, size);
}

export function profileUrl(path: string | null, size = "w185"): string | null {
  return imageUrl(path, size);
}
