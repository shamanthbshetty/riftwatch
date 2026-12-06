// Saved playback positions, per episode and per movie.

import { cachedSnapshot, get, invalidate, invalidatePrefix, set } from "./store-core";

// ponytail: playback-position resume (per episode/movie key → seconds)
interface ResumeEntry {
  t: number;
  at: number;
  /** Media duration in seconds, when the player knew it. Enables a real progress bar. */
  d?: number;
}
type ResumeMap = Record<string, ResumeEntry>;

export const RESUME_KEY = "resume-pos";
const RESUME_MAX_ENTRIES = 300;
const RESUME_MAX_AGE = 90 * 24 * 60 * 60 * 1000;

function getResumeMap(): ResumeMap {
  return get<ResumeMap>(RESUME_KEY) ?? {};
}

/** Saved playback position in seconds (0 when none/unknown). */
export function getResumePos(key: string): number {
  return getResumeMap()[key]?.t ?? 0;
}

export function saveResumePos(key: string, time: number, duration?: number) {
  if (!Number.isFinite(time) || time < 5) return;
  const map = getResumeMap();
  map[key] = {
    t: time,
    at: Date.now(),
    ...(Number.isFinite(duration) && (duration ?? 0) > 0 ? { d: duration } : {}),
  };
  // Prune: drop stale entries, then cap the map so it can't grow unbounded.
  const now = Date.now();
  let entries = Object.entries(map).filter(([, e]) => now - e.at < RESUME_MAX_AGE);
  if (entries.length > RESUME_MAX_ENTRIES) {
    entries.sort((a, b) => b[1].at - a[1].at);
    entries = entries.slice(0, RESUME_MAX_ENTRIES);
  }
  set(RESUME_KEY, Object.fromEntries(entries));
  invalidatePrefix("resume:");
  invalidate();
}

export function clearResumePos(key: string) {
  const map = getResumeMap();
  if (!(key in map)) return;
  delete map[key];
  set(RESUME_KEY, map);
  invalidatePrefix("resume:");
  invalidate();
}

// ── Resume lookup for detail pages ("Continue from where you left off") ──

export interface ShowResume {
  ep: number;
  mode: "sub" | "dub";
  t: number;
  /** Duration of that episode in seconds, when known. */
  d?: number;
}

export interface MovieResume {
  type: "movie" | "tv";
  season?: number;
  episode?: number;
  t: number;
  /** Duration in seconds, when known. */
  d?: number;
}

/** Newest saved playback position across any episode of the show. */
export function getResumeForShow(showId: string): ShowResume | null {
  const prefix = `anime|${showId}|`;
  let best: ShowResume | null = null;
  let bestAt = -1;
  for (const [k, e] of Object.entries(getResumeMap())) {
    if (!k.startsWith(prefix)) continue;
    const parts = k.split("|");
    const mode = parts[2];
    const ep = Number(parts[3]);
    if ((mode !== "sub" && mode !== "dub") || !Number.isInteger(ep) || ep < 1) continue;
    if (e.at > bestAt) {
      bestAt = e.at;
      best = { ep, mode, t: e.t, ...(e.d ? { d: e.d } : {}) };
    }
  }
  return best;
}

export const getResumeForShowSnapshot = (showId: string): ShowResume | null =>
  cachedSnapshot(`resume:show:${showId}`, () => getResumeForShow(showId));

/** Saved playback position for a movie (or a TV episode, with season/episode). */
export function getResumeForMovie(id: string): MovieResume | null {
  const prefix = `movie|${id}|`;
  let best: MovieResume | null = null;
  let bestAt = -1;
  for (const [k, e] of Object.entries(getResumeMap())) {
    if (!k.startsWith(prefix)) continue;
    const parts = k.split("|");
    let entry: MovieResume | null = null;
    if (parts[2] === "movie") {
      entry = { type: "movie", t: e.t, ...(e.d ? { d: e.d } : {}) };
    } else if (parts[2] === "tv") {
      const season = Number(parts[3]);
      const episode = Number(parts[4]);
      if (Number.isInteger(season) && Number.isInteger(episode)) {
        entry = { type: "tv", season, episode, t: e.t, ...(e.d ? { d: e.d } : {}) };
      }
    }
    if (entry && e.at > bestAt) {
      bestAt = e.at;
      best = entry;
    }
  }
  return best;
}

export const getResumeForMovieSnapshot = (id: string): MovieResume | null =>
  cachedSnapshot(`resume:movie:${id}`, () => getResumeForMovie(id));

/** "12:34" or "1:02:03" for resume labels. */
export function formatMediaTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

export function getEpCache(): Record<string, number | { sub: number; dub: number }> {
  return (get("ep-cache") as Record<string, number | { sub: number; dub: number }> | null) ?? {};
}

export function setEpCache(id: string, count: number | { sub: number; dub: number }) {
  const cache = getEpCache();
  cache[id] = count;
  set("ep-cache", cache);
  invalidate("ep-cache");
}

// ponytail: set entire ep-cache (for pruning stale entries)
export function setFullEpCache(cache: Record<string, number | { sub: number; dub: number }>) {
  set("ep-cache", cache);
  invalidate("ep-cache");
}
