// Movie and TV store: watchlist, history, notifications and the episode-count
// cache that drives "new episode" alerts.

import { posterUrl } from "./movies";
import { pruneNotifications } from "./store-notifications";
import {
  cachedSnapshot,
  get,
  invalidate,
  invalidatePrefix,
  set,
  type AppNotification,
  type MovieHistoryItem,
  type MovieWatchlistItem,
  type WatchStatus,
} from "./store-core";

// History rows have been written with both raw TMDB paths and full URLs.
function normalizePoster(poster: string): string {
  if (!poster) return "";
  if (poster.startsWith("http://") || poster.startsWith("https://")) return poster;
  return posterUrl(poster) ?? "";
}
// ponytail: movie watchlist & history
export function getMovieWatchlist(): MovieWatchlistItem[] {
  return get<MovieWatchlistItem[]>("movie-watchlist") ?? [];
}

export const getMovieWatchlistSnapshot = (): MovieWatchlistItem[] =>
  cachedSnapshot("movie-watchlist", getMovieWatchlist);

export function addToMovieWatchlist(item: Omit<MovieWatchlistItem, "timestamp">) {
  const list = getMovieWatchlist().filter((i) => i.id !== item.id);
  list.unshift({ ...item, timestamp: Date.now() });
  set("movie-watchlist", list);
  invalidate("movie-watchlist");
}

export function removeFromMovieWatchlist(id: string) {
  set(
    "movie-watchlist",
    getMovieWatchlist().filter((i) => i.id !== id),
  );
  const cache = getTVEpCache();
  delete cache[id];
  set("tv-ep-cache", cache);
  invalidate("movie-watchlist");
}

export function setMovieWatchlistStatus(id: string, status: WatchStatus) {
  const list = getMovieWatchlist();
  const item = list.find((i) => i.id === id);
  if (!item || item.status === status) return;
  item.status = status;
  set("movie-watchlist", list);
  invalidate("movie-watchlist");
}

export function isInMovieWatchlist(id: string): boolean {
  return getMovieWatchlist().some((i) => i.id === id);
}

export function getMovieHistory(): MovieHistoryItem[] {
  return get<MovieHistoryItem[]>("movie-history") ?? [];
}

export function addToMovieHistory(item: Omit<MovieHistoryItem, "timestamp">) {
  const hist = getMovieHistory().filter(
    (i) => !(i.id === item.id && i.season === item.season && i.episode === item.episode),
  );
  hist.unshift({ ...item, timestamp: Date.now() });
  if (hist.length > 50) hist.length = 50;
  set("movie-history", hist);
  invalidatePrefix("movie-watched:");
  invalidate("movie-history", "movie-continue");
}

export function getContinueWatchingMovies(): MovieHistoryItem[] {
  const hist = getMovieHistory();
  const seen = new Set<string>();
  return hist
    .map((h) => ({ ...h, poster: normalizePoster(h.poster) }))
    .filter((h) => {
      if (seen.has(h.id)) return false;
      seen.add(h.id);
      return true;
    })
    .slice(0, 12);
}

export const getContinueWatchingMoviesSnapshot = (): MovieHistoryItem[] =>
  cachedSnapshot("movie-continue", getContinueWatchingMovies);

export function removeFromMovieHistory(id: string, season?: number, episode?: number) {
  set(
    "movie-history",
    getMovieHistory().filter((i) => {
      if (i.id !== id) return true;
      if (season !== undefined && i.season !== season) return true;
      if (episode !== undefined && i.episode !== episode) return true;
      return false;
    }),
  );
  invalidatePrefix("movie-watched:");
  invalidate("movie-history", "movie-continue");
}

/** Episodes of one season that have been opened (the red watched tiles). */
export function getMovieSeasonWatched(id: string, season: number): number {
  return getMovieHistory().filter((h) => h.id === id && h.season === season && h.episode != null).length;
}

export const getMovieSeasonWatchedSnapshot = (id: string, season: number): number =>
  cachedSnapshot(`movie-watched:${id}:${season}`, () => getMovieSeasonWatched(id, season));

/** Bulk-mark every episode of a season as watched (skips ones already there). */
export function markSeasonWatched(id: string, season: number, episodes: number[], title: string, poster: string) {
  const history = getMovieHistory();
  const existing = new Set(history.filter((h) => h.id === id && h.season === season).map((h) => h.episode));
  const now = Date.now();
  const additions = episodes
    .filter((ep) => !existing.has(ep))
    .map((ep, index) => ({
      id,
      title,
      poster: normalizePoster(poster),
      type: "tv" as const,
      season,
      episode: ep,
      timestamp: now + index,
    }));
  if (additions.length === 0) return;
  set("movie-history", [...history, ...additions]);
  invalidate("movie-history", "movie-continue");
}

/** Latest-viewed season/episode for a TV show (view-based high-water mark,
    mirroring getWatchedUpTo for anime). */
export function getMovieWatchedUpTo(id: string): { season?: number; episode?: number } | null {
  const hist = getMovieHistory().filter((h) => h.id === id);
  if (hist.length === 0) return null;
  const latest = hist.reduce((a, h) => (h.timestamp > a.timestamp ? h : a));
  return { season: latest.season, episode: latest.episode };
}

export const getMovieWatchedUpToSnapshot = (id: string): { season?: number; episode?: number } | null =>
  cachedSnapshot(`movie-watched:${id}:latest`, () => getMovieWatchedUpTo(id));

// ponytail: movie notifications
export function getMovieNotifications(): AppNotification[] {
  const list = get<AppNotification[]>("movie-notifications") ?? [];
  const pruned = pruneNotifications(list);
  if (pruned.length < list.length) set("movie-notifications", pruned);
  return pruned;
}

export function addMovieNotification(n: Omit<AppNotification, "read" | "timestamp">) {
  const list = getMovieNotifications();
  if (list.some((x) => x.id === n.id)) return;
  list.unshift({ ...n, read: false, timestamp: Date.now() });
  while (list.length > 14) {
    const lastRead = list.findLastIndex((x) => x.read);
    if (lastRead === -1) break;
    list.splice(lastRead, 1);
  }
  set("movie-notifications", list);
  invalidate("movie-notifications");
}

export function markAllMovieRead() {
  set(
    "movie-notifications",
    getMovieNotifications().map((n) => ({ ...n, read: true })),
  );
  invalidate("movie-notifications");
}

export function markMovieNotificationRead(id: string) {
  set(
    "movie-notifications",
    getMovieNotifications().map((n) => (n.id === id ? { ...n, read: true } : n)),
  );
  invalidate("movie-notifications");
}

export function removeMovieNotification(id: string) {
  set(
    "movie-notifications",
    getMovieNotifications().filter((n) => n.id !== id),
  );
  invalidate("movie-notifications");
}

export function unreadMovieCount(): number {
  return getMovieNotifications().filter((n) => !n.read).length;
}

export const getMovieNotificationsSnapshot = (): AppNotification[] =>
  cachedSnapshot("movie-notifications", getMovieNotifications);

// ponytail: TV show episode count cache (for new episode notifications)
export function getTVEpCache(): Record<string, number> {
  return (get("tv-ep-cache") as Record<string, number> | null) ?? {};
}

export function setTVEpCache(id: string, count: number) {
  const cache = getTVEpCache();
  cache[id] = count;
  set("tv-ep-cache", cache);
  invalidate("tv-ep-cache");
}
