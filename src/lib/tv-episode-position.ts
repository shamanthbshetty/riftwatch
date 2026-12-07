// Episode positioning for the "new episode" notices.
//
// TMDB answers with `last_episode_to_air`, which names the newest episode
// exactly. The independent fallback providers (Cinemeta, TVMaze) do not have
// that field — they expose a flat episode list instead — so the position has
// to be derived from the provider data.

export interface TVSeasonCount {
  season_number: number;
  episode_count: number;
}

export interface TVEpisodeEntry {
  season_number?: number | null;
  episode_number?: number | null;
  air_date?: string | null;
}

export interface TVLastEpisode {
  season_number?: number | null;
  episode_number?: number | null;
  air_date?: string | null;
}

export interface TVDetailsLike {
  seasons?: TVSeasonCount[] | null;
  last_episode_to_air?: TVLastEpisode | null;
  episodes?: TVEpisodeEntry[] | null;
}

export interface EpisodePosition {
  season: number;
  episode: number;
  /** ISO date the episode aired, when the provider knows one. */
  airDate?: string;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A usable season/episode number: a whole number of at least 1. */
function positive(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) return null;
  return Math.floor(value);
}

function isoDate(value: unknown): string | undefined {
  return typeof value === "string" && ISO_DATE.test(value) ? value : undefined;
}

/**
 * Map an absolute episode index onto a season/episode pair using the
 * per-season episode counts.
 */
export function mapAbsoluteEpisode(
  seasons: TVSeasonCount[] | null | undefined,
  absoluteEp: number,
): { season: number; episode: number } {
  let ep = absoluteEp;
  for (const s of (seasons ?? []).filter((x) => x.season_number > 0)) {
    if (ep <= s.episode_count) return { season: s.season_number, episode: ep };
    ep -= s.episode_count;
  }
  return { season: 1, episode: absoluteEp };
}

/**
 * Highest-numbered regular episode of the provider's episode list.
 *
 * Specials (season 0) are skipped: they are not part of the episode counter
 * the notice compares against.
 */
export function newestProviderEpisode(details: TVDetailsLike | null | undefined): EpisodePosition | null {
  let best: EpisodePosition | null = null;
  for (const item of details?.episodes ?? []) {
    const season = positive(item.season_number);
    const episode = positive(item.episode_number);
    if (season == null || episode == null) continue;
    if (best && (season < best.season || (season === best.season && episode <= best.episode))) continue;
    best = { season, episode, airDate: isoDate(item.air_date) };
  }
  return best;
}

/**
 * Season/episode a "new episode" notice should point at.
 *
 * `last_episode_to_air` wins when the source provides it (TMDB). Otherwise
 * the provider's episode list decides, and only if that is unavailable too
 * does the absolute counter get mapped onto the season sizes.
 */
export function resolveEpisodePosition(details: TVDetailsLike | null | undefined, absoluteEp: number): EpisodePosition {
  const last = details?.last_episode_to_air ?? null;
  const season = positive(last?.season_number);
  const episode = positive(last?.episode_number);
  if (season != null && episode != null) {
    return { season, episode, airDate: isoDate(last?.air_date) };
  }
  const provider = newestProviderEpisode(details);
  if (provider) return provider;
  const mapped = mapAbsoluteEpisode(details?.seasons, absoluteEp);
  return { season: mapped.season, episode: mapped.episode };
}
