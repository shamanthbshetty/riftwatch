// Low-level localStorage plumbing shared by the store modules.
//
// Everything here is deliberately dumb: it reads and writes keys, keeps a
// cache of derived snapshots and tells subscribers when something changed.
// The features built on top (watchlist, history, notifications, movies) live
// in storage.ts and its sibling modules.

// Watchlist status. Optional on stored items — entries saved before this
// existed read as "watching", so no migration step is needed.
export type WatchStatus = "watching" | "completed" | "on-hold" | "planned";

export interface WatchlistItem {
  id: string;
  title: string;
  englishName?: string;
  thumbnail: string;
  malId: string;
  lastEp: number;
  mode: "sub" | "dub";
  status?: WatchStatus;
  timestamp: number;
}

export interface HistoryItem {
  id: string;
  title: string;
  englishName?: string;
  thumbnail: string;
  malId: string;
  ep: number;
  mode: "sub" | "dub";
  timestamp: number;
}

export interface MovieWatchlistItem {
  id: string;
  title: string;
  poster: string;
  type: "movie" | "tv";
  status?: WatchStatus;
  timestamp: number;
}

export interface MovieHistoryItem {
  id: string;
  title: string;
  poster: string;
  type: "movie" | "tv";
  season?: number;
  episode?: number;
  timestamp: number;
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  thumbnail: string;
  href: string;
  hrefSub?: string;
  hrefDub?: string;
  subCount?: number;
  dubCount?: number;
  releasedAt?: string;
  episodeLabel?: string;
  read: boolean;
  timestamp: number;
}

export function get<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function set(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota exceeded */
  }
}

// Per-show metadata/title caches can get large (one show with 1000+ episode
// names is ~100 KB). Keep a bounded, most-recently-used set so a heavy user
// can't fill the webview's localStorage quota over time.
const CACHE_INDEX_KEY = "rw:cache-index";
const SHOW_CACHE_LIMIT = 25;

function pruneShowCaches(): void {
  if (typeof window === "undefined") return;
  try {
    let index: Record<string, number> = {};
    try {
      index = JSON.parse(localStorage.getItem(CACHE_INDEX_KEY) || "{}") || {};
    } catch {
      /* ignore */
    }
    const ids = Object.keys(index).sort((a, b) => index[b] - index[a]);
    let changed = false;
    for (const id of ids.slice(SHOW_CACHE_LIMIT)) {
      localStorage.removeItem(`rw:show:${id}`);
      localStorage.removeItem(`rw:titles:${id}`);
      delete index[id];
      changed = true;
    }
    if (changed) localStorage.setItem(CACHE_INDEX_KEY, JSON.stringify(index));
  } catch {
    /* quota exceeded */
  }
}

/** Write a show-info cache entry, evicting the least recently used shows. */
export function setShowCache(id: string, info: unknown): void {
  try {
    let index: Record<string, number> = {};
    try {
      index = JSON.parse(localStorage.getItem(CACHE_INDEX_KEY) || "{}") || {};
    } catch {
      /* ignore */
    }
    index[id] = Date.now();
    localStorage.setItem(CACHE_INDEX_KEY, JSON.stringify(index));
  } catch {
    /* ignore */
  }
  pruneShowCaches();
  try {
    localStorage.setItem(`rw:show:${id}`, JSON.stringify(info));
  } catch {
    /* quota exceeded */
  }
}

/** Write an episode-title cache entry, evicting the least recently used shows. */
export function setTitlesCache(id: string, titles: Record<string, string>): void {
  try {
    let index: Record<string, number> = {};
    try {
      index = JSON.parse(localStorage.getItem(CACHE_INDEX_KEY) || "{}") || {};
    } catch {
      /* ignore */
    }
    index[id] = Date.now();
    localStorage.setItem(CACHE_INDEX_KEY, JSON.stringify(index));
  } catch {
    /* ignore */
  }
  pruneShowCaches();
  try {
    localStorage.setItem(`rw:titles:${id}`, JSON.stringify(titles));
  } catch {
    /* quota exceeded */
  }
}

// Clean up caches written by older versions on first load.
if (typeof window !== "undefined") pruneShowCaches();

// ponytail: external-store plumbing. Components read localStorage through
// useSyncExternalStore (see useWatchlists.ts) so a write in one place re-renders
// every other mounted view instead of leaving them stale until their own reload.
type StoreListener = () => void;
const storeListeners = new Set<StoreListener>();
const snapshotCache = new Map<string, unknown>();

export function cachedSnapshot<T>(key: string, compute: () => T): T {
  if (!snapshotCache.has(key)) snapshotCache.set(key, compute());
  return snapshotCache.get(key) as T;
}

export function subscribeStore(listener: StoreListener): () => void {
  storeListeners.add(listener);
  return () => {
    storeListeners.delete(listener);
  };
}

/** Drop cached snapshots for `keys` and notify subscribers. */
export function invalidate(...keys: string[]) {
  for (const key of keys) snapshotCache.delete(key);
  for (const listener of storeListeners) listener();
}

/** Drop every cached snapshot whose key starts with `prefix` (no notify). */
export function invalidatePrefix(prefix: string) {
  for (const key of [...snapshotCache.keys()]) {
    if (key.startsWith(prefix)) snapshotCache.delete(key);
  }
}
