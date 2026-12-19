// The client-side store entry point: preferences, the backup/restore format
// and the theme.
//
// The low-level localStorage plumbing lives in store-core.ts, the anime
// watchlist and history in store-anime.ts, saved playback positions in
// store-resume.ts, the bell notifications in store-notifications.ts and the
// movie/TV side in store-movies.ts. This module re-exports the lot so
// `import { ... } from "@/lib/storage"` stays the only import path the app
// needs.

import { cachedSnapshot, get, invalidate, invalidatePrefix, set } from "./store-core";
import { getHistory, getWatchlist } from "./store-anime";
import { getEpCache, RESUME_KEY } from "./store-resume";
import { getNotifications } from "./store-notifications";
import { getMovieHistory, getMovieNotifications, getMovieWatchlist, getTVEpCache } from "./store-movies";

export type {
  AppNotification,
  HistoryItem,
  MovieHistoryItem,
  MovieWatchlistItem,
  WatchlistItem,
  WatchStatus,
} from "./store-core";
export { subscribeStore, setShowCache, setTitlesCache } from "./store-core";
export {
  addToHistory,
  addToWatchlist,
  getAllHistory,
  getAllHistorySnapshot,
  getContinueWatching,
  getContinueWatchingSnapshot,
  getLastWatched,
  getWatchedUpTo,
  getWatchedUpToSnapshot,
  getWatchlist,
  getWatchlistSnapshot,
  removeFromHistory,
  removeFromWatchlist,
  removeShowFromHistory,
  setWatchlistStatus,
} from "./store-anime";
export {
  clearResumePos,
  formatMediaTime,
  getEpCache,
  getResumeForMovie,
  getResumeForMovieSnapshot,
  getResumeForShow,
  getResumeForShowSnapshot,
  getResumePos,
  saveResumePos,
  setEpCache,
  setFullEpCache,
} from "./store-resume";
export type { MovieResume, ShowResume } from "./store-resume";
export {
  addNotification,
  getNotifications,
  markAllRead,
  markNotificationRead,
  removeNotification,
  unreadCount,
  getNotificationsSnapshot,
} from "./store-notifications";
export {
  addToMovieWatchlist,
  addToMovieHistory,
  getContinueWatchingMovies,
  getContinueWatchingMoviesSnapshot,
  getMovieNotifications,
  getMovieNotificationsSnapshot,
  getMovieSeasonWatched,
  getMovieSeasonWatchedSnapshot,
  getMovieWatchedUpTo,
  getMovieWatchedUpToSnapshot,
  getMovieWatchlist,
  getMovieWatchlistSnapshot,
  getTVEpCache,
  isInMovieWatchlist,
  markAllMovieRead,
  markMovieNotificationRead,
  markSeasonWatched,
  removeFromMovieHistory,
  removeFromMovieWatchlist,
  removeMovieNotification,
  setMovieWatchlistStatus,
  setTVEpCache,
  unreadMovieCount,
  addMovieNotification,
} from "./store-movies";

// ponytail: autoplay preference (shared by anime + movie watch pages).
// Plain localStorage, read once per page mount — no subscription needed.
const AUTOPLAY_KEY = "autoplay";

export function getAutoplayPref(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(AUTOPLAY_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setAutoplayPref(on: boolean) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(AUTOPLAY_KEY, on ? "1" : "0");
  } catch {
    /* quota exceeded */
  }
  invalidate("autoplay");
}

export const getAutoplaySnapshot = (): boolean => cachedSnapshot("autoplay", getAutoplayPref);

// ponytail: auto OP/ED skip preference (anime watch page).
// Default ON — auto-skip only ever jumps within intervals the AniSkip
// crowd-sourced data reports, and users overwhelmingly expect it.
const SKIP_KEY = "autoskip";

export function getSkipPref(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(SKIP_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setSkipPref(on: boolean) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SKIP_KEY, on ? "1" : "0");
  } catch {
    /* quota exceeded */
  }
  invalidate("autoskip");
}

export const getSkipSnapshot = (): boolean => cachedSnapshot("autoskip", getSkipPref);

// Resume-where-you-left-off preference. Default ON — the saved position is
// only ever applied when it is more than a few seconds in.
const RESUME_PREF_KEY = "resume-playback";

export function getResumePref(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(RESUME_PREF_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setResumePref(on: boolean) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(RESUME_PREF_KEY, on ? "1" : "0");
  } catch {
    /* quota exceeded */
  }
  invalidate("resume-pref");
}

export const getResumePrefSnapshot = (): boolean => cachedSnapshot("resume-pref", getResumePref);

/**
 * Raw JSON signature of every key refreshStore() re-reads. Cheap (no JSON.parse)
 * — lets the periodic poller skip notifying all subscribers when nothing changed.
 */
export function storeSignature(): string {
  if (typeof window === "undefined") return "";
  try {
    return [
      "watchlist",
      "movie-watchlist",
      "history",
      "movie-history",
      "notifications",
      "movie-notifications",
      "resume-pos",
      "theme",
      "ep-cache",
      "tv-ep-cache",
    ]
      .map((k) => `${k}=${localStorage.getItem(k) ?? ""}`)
      .join("|");
  } catch {
    return "";
  }
}

/** Re-read localStorage after an out-of-band write (e.g. another browser tab). */
export function refreshStore() {
  invalidatePrefix("resume:");
  invalidatePrefix("movie-watched:");
  invalidatePrefix("watched:");
  invalidate(
    "watchlist",
    "movie-watchlist",
    "history",
    "anime-continue",
    "movie-continue",
    "movie-history",
    "notifications",
    "movie-notifications",
    "theme",
    "title-lang",
  );
}

export function exportData(): string {
  return JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      watchlist: getWatchlist(),
      history: getHistory(),
      notifications: getNotifications(),
      movieWatchlist: getMovieWatchlist(),
      movieHistory: getMovieHistory(),
      movieNotifications: getMovieNotifications(),
      // Everything below was added after v1 shipped; importData skips missing
      // fields so old backups still load. Kept at version 1 on purpose.
      resumePositions: get<Record<string, unknown>>(RESUME_KEY) ?? {},
      prefs: {
        autoplay: getAutoplayPref(),
        autoSkip: getSkipPref(),
        resume: getResumePref(),
      },
      epCache: getEpCache(),
      tvEpCache: getTVEpCache(),
      theme: getTheme(),
      titleLang: getTitleLang(),
    },
    null,
    2,
  );
}

function isItemArray(v: unknown): v is Record<string, unknown>[] {
  return Array.isArray(v) && v.every((i) => i !== null && typeof i === "object");
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

// Resume entries are { t: seconds, at: epochMs, d?: seconds }. Anything else
// would be read by getResumePos() and fed to the player as a seek target.
function isResumeMap(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  return Object.values(v).every((e) => isPlainObject(e) && typeof e.t === "number" && typeof e.at === "number");
}

// ep-cache values are either a plain count or { sub, dub }.
function isEpCache(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  return Object.values(v).every(
    (e) => typeof e === "number" || (isPlainObject(e) && typeof e.sub === "number" && typeof e.dub === "number"),
  );
}

export function importData(json: string): { ok: boolean; error?: string } {
  try {
    const data = JSON.parse(json);
    if (data.version !== 1) return { ok: false, error: "Unsupported export version" };
    // Shape-check every section: importData writes raw arrays that later get
    // `.map`'d by renderers — a hand-edited file would crash every page.
    const sections: [string, string][] = [
      ["watchlist", "watchlist"],
      ["history", "history"],
      ["notifications", "notifications"],
      ["movieWatchlist", "movie-watchlist"],
      ["movieHistory", "movie-history"],
      ["movieNotifications", "movie-notifications"],
    ];
    for (const [field, key] of sections) {
      const v = data[field];
      if (v === undefined || v === null) continue;
      if (!isItemArray(v)) return { ok: false, error: `Invalid "${field}" section` };
      set(key, v);
    }

    // Optional extras — same skip-if-absent rule as the lists above, so a
    // pre-extension backup imports cleanly.
    const resume = data.resumePositions;
    if (resume !== undefined && resume !== null) {
      if (!isResumeMap(resume)) return { ok: false, error: 'Invalid "resumePositions" section' };
      set(RESUME_KEY, resume);
    }
    const epCache = data.epCache;
    if (epCache !== undefined && epCache !== null) {
      if (!isEpCache(epCache)) return { ok: false, error: 'Invalid "epCache" section' };
      set("ep-cache", epCache);
    }
    const tvEpCache = data.tvEpCache;
    if (tvEpCache !== undefined && tvEpCache !== null) {
      if (!isPlainObject(tvEpCache) || !Object.values(tvEpCache).every((e) => typeof e === "number")) {
        return { ok: false, error: 'Invalid "tvEpCache" section' };
      }
      set("tv-ep-cache", tvEpCache);
    }
    const prefs = data.prefs;
    if (prefs !== undefined && prefs !== null) {
      if (!isPlainObject(prefs)) return { ok: false, error: 'Invalid "prefs" section' };
      if (typeof prefs.autoplay === "boolean") setAutoplayPref(prefs.autoplay);
      if (typeof prefs.autoSkip === "boolean") setSkipPref(prefs.autoSkip);
      if (typeof prefs.resume === "boolean") setResumePref(prefs.resume);
    }
    const theme = data.theme;
    if (theme !== undefined && theme !== null) {
      if (theme !== "dark" && theme !== "light") {
        return { ok: false, error: 'Invalid "theme" section' };
      }
      setTheme(theme);
    }
    // Title language is a preference, so it must survive export/import too.
    const titleLang = data.titleLang;
    if (titleLang !== undefined && titleLang !== null) {
      if (titleLang !== "en" && titleLang !== "jp") {
        return { ok: false, error: 'Invalid "titleLang" section' };
      }
      setTitleLang(titleLang);
    }

    // Snapshots are cached — without this every mounted view keeps rendering
    // the pre-import list until a full reload.
    refreshStore();
    return { ok: true };
  } catch {
    return { ok: false, error: "Invalid JSON file" };
  }
}

// ponytail: theme persistence
export function getTheme(): "dark" | "light" {
  if (typeof window === "undefined") return "dark";
  const t = localStorage.getItem("theme");
  if (t === "light" || t === "dark") return t;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function setTheme(theme: "dark" | "light") {
  if (typeof window === "undefined") return;
  localStorage.setItem("theme", theme);
  document.documentElement.setAttribute("data-theme", theme);
  invalidate("theme");
}

export const getThemeSnapshot = (): "dark" | "light" => cachedSnapshot("theme", getTheme);

// Anime title language: English or romaji. Japanese script is never used.
export function getTitleLang(): "en" | "jp" {
  if (typeof window === "undefined") return "en";
  return localStorage.getItem("title-lang") === "jp" ? "jp" : "en";
}

export function setTitleLang(lang: "en" | "jp") {
  if (typeof window === "undefined") return;
  localStorage.setItem("title-lang", lang);
  invalidate("title-lang");
}

export const getTitleLangSnapshot = (): "en" | "jp" => cachedSnapshot("title-lang", getTitleLang);
