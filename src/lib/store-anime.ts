// Anime watchlist and history.

import {
  cachedSnapshot,
  get,
  invalidate,
  invalidatePrefix,
  set,
  type HistoryItem,
  type WatchlistItem,
  type WatchStatus,
} from "./store-core";
import { getEpCache } from "./store-resume";

// ponytail: anime watchlist & history
export function getWatchlist(): WatchlistItem[] {
  return get<WatchlistItem[]>("watchlist") ?? [];
}

export const getWatchlistSnapshot = (): WatchlistItem[] => cachedSnapshot("watchlist", getWatchlist);

export function addToWatchlist(item: Omit<WatchlistItem, "timestamp">) {
  const list = getWatchlist().filter((i) => i.id !== item.id);
  list.unshift({ ...item, timestamp: Date.now() });
  set("watchlist", list);
  invalidate("watchlist");
}

export function removeFromWatchlist(id: string) {
  set(
    "watchlist",
    getWatchlist().filter((i) => i.id !== id),
  );
  const cache = getEpCache();
  delete cache[id];
  set("ep-cache", cache);
  invalidate("watchlist");
}

export function setWatchlistStatus(id: string, status: WatchStatus) {
  const list = getWatchlist();
  const item = list.find((i) => i.id === id);
  if (!item || item.status === status) return;
  item.status = status;
  set("watchlist", list);
  invalidate("watchlist");
}

export function addToHistory(item: Omit<HistoryItem, "timestamp">) {
  // A malformed `ep` from the URL (ep=abc → Number → NaN) would poison the
  // list: dedupe/compare logic downstream silently never matches NaN.
  if (!Number.isFinite(item.ep)) return;

  // One show can arrive under several ids (AllAnime hash, AniList/MAL numeric,
  // kitsu-…). Drop an existing row for the same episode under ANY alias, not
  // just the exact id, or a revisit creates a second copy of the show.
  const row: HistoryItem = { ...item, timestamp: Date.now() };
  // Past bug: sub and dub rows for the same episode replaced each other, so
  // changing audio language made the previous language look unwatched.
  const hist = getHistory().filter((i) => !(i.ep === row.ep && i.mode === row.mode && sameHistoryShow(i, row)));
  hist.unshift(row);
  if (hist.length > 100) hist.length = 100;
  set("history", hist);
  invalidate("history", "anime-continue");
  invalidatePrefix("watched:");
}

export function removeFromHistory(id: string, ep: number) {
  const hist = getHistory();
  const group = historyGroups(hist).find((rows) => rows.some((h) => h.id === id));
  if (!group) return;
  const doomed = new Set(group);
  set(
    "history",
    hist.filter((h) => !(h.ep === ep && doomed.has(h))),
  );
  invalidate("history", "anime-continue");
  invalidatePrefix("watched:");
}

/** Remove EVERY episode row of one show (history page rows are per-show). */
export function removeShowFromHistory(id: string) {
  const hist = getHistory();
  const group = historyGroups(hist).find((rows) => rows.some((h) => h.id === id));
  if (!group) return;
  const doomed = new Set(group);
  set(
    "history",
    hist.filter((h) => !doomed.has(h)),
  );
  invalidate("history", "anime-continue");
  invalidatePrefix("watched:");
}

export function getHistory(): HistoryItem[] {
  return get<HistoryItem[]>("history") ?? [];
}

function validMalId(h: Pick<HistoryItem, "malId">): string {
  const malId = (h.malId || "").trim();
  return malId && malId !== "0" ? malId : "";
}

function normalizeText(value?: string): string {
  return (
    (value || "")
      // Past bug: the character class was double-escaped, so punctuation stayed
      // in title keys and aliases for the same show never grouped together.
      .normalize("NFKD")
      .replace(/([\p{Script=Latin}])\p{M}+/gu, "$1")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim()
  );
}

function titleKeys(h: HistoryItem): string[] {
  const keys = [normalizeText(h.title), normalizeText(h.englishName)].filter(Boolean);
  return [...new Set(keys)];
}

function posterKey(url?: string): string {
  const clean = (url || "").split("?")[0];
  return clean.slice(clean.lastIndexOf("/") + 1).trim();
}

function sameHistoryShow(a: HistoryItem, b: HistoryItem): boolean {
  if (a.id && a.id === b.id) return true;
  const am = validMalId(a);
  const bm = validMalId(b);
  if (am && bm && am === bm) return true;
  const ta = titleKeys(a);
  const tb = titleKeys(b);
  if (!ta.some((t) => tb.includes(t))) return false;
  const ap = posterKey(a.thumbnail);
  const bp = posterKey(b.thumbnail);
  if (!ap || !bp || ap === bp) return true;
  return !(am && bm && am !== bm);
}

function historyGroups(hist: HistoryItem[]): HistoryItem[][] {
  const parent = hist.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < hist.length; i++) {
    for (let j = i + 1; j < hist.length; j++) {
      if (!sameHistoryShow(hist[i], hist[j])) continue;
      const ri = find(i);
      const rj = find(j);
      if (ri !== rj) parent[rj] = ri;
    }
  }
  const groups = new Map<number, HistoryItem[]>();
  hist.forEach((item, i) => {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(item);
    else groups.set(root, [item]);
  });
  return [...groups.values()];
}

/** AniList/MAL ids are numeric; AllAnime hashes and `kitsu-…` are canonical. */
function isCanonicalAnimeId(id: string): boolean {
  return /^[0-9a-f]{16,}$/i.test(id) || id.startsWith("kitsu-");
}

/**
 * One row per show, newest first. Rows written before ids were canonicalised
 * (same show stored under a numeric id AND its AllAnime hash) collapse here,
 * and the surviving row points at the canonical id so resume keys still match.
 */
function dedupeHistory(hist: HistoryItem[]): HistoryItem[] {
  const out: HistoryItem[] = [];
  for (const rows of historyGroups(hist)) {
    let newest = rows[0];
    for (const r of rows) {
      if ((r.timestamp ?? 0) > (newest.timestamp ?? 0)) newest = r;
    }
    const canonical = isCanonicalAnimeId(newest.id) ? newest.id : rows.map((r) => r.id).find(isCanonicalAnimeId);
    out.push(canonical && canonical !== newest.id ? { ...newest, id: canonical } : newest);
  }
  return out.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
}

export function getAllHistory(): HistoryItem[] {
  return dedupeHistory(getHistory());
}

export function getContinueWatching(): HistoryItem[] {
  return dedupeHistory(getHistory()).slice(0, 12);
}

export const getContinueWatchingSnapshot = (): HistoryItem[] => cachedSnapshot("anime-continue", getContinueWatching);

export const getAllHistorySnapshot = (): HistoryItem[] => cachedSnapshot("history", getAllHistory);

function findShowGroup(hist: HistoryItem[], showId: string): HistoryItem[] | null {
  return historyGroups(hist).find((rows) => rows.some((h) => h.id === showId || validMalId(h) === showId)) ?? null;
}

export function getLastWatched(showId: string): HistoryItem | null {
  const group = findShowGroup(getHistory(), showId);
  if (!group) return null;
  return group.reduce((latest, h) => ((h.timestamp ?? 0) > (latest.timestamp ?? 0) ? h : latest));
}

export function getWatchedUpTo(showId: string, mode: "sub" | "dub"): number {
  const group = findShowGroup(getHistory(), showId);
  if (!group) return 0;
  const rows = group.filter((h) => h.mode === mode);
  if (rows.length === 0) return 0;
  return rows.reduce((latest, h) => ((h.timestamp ?? 0) > (latest.timestamp ?? 0) ? h : latest)).ep;
}

export const getWatchedUpToSnapshot = (showId: string, mode: "sub" | "dub"): number =>
  cachedSnapshot(`watched:${showId}:${mode}`, () => getWatchedUpTo(showId, mode));
