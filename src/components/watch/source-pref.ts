import type { Source } from "./types";

const EMPTY_TITLES: Record<string, string> = {};
export const TITLES_CACHE_PREFIX = "rw:titles:";
export const SOURCE_PREF_KEY = "rw:source-pref";

/** Remember the provider the user picked so it survives episode/show changes. */
export function preferredSourceIndex(sources: Source[]): number {
  try {
    const name = localStorage.getItem(SOURCE_PREF_KEY);
    if (!name) return 0;
    const index = sources.findIndex((s) => s.sourceName === name);
    return index >= 0 ? index : 0;
  } catch {
    return 0;
  }
}

// Episode names come from a separate upstream lookup. Keep them next to the
// cached show info so repeat visits can render names instantly, before the
// network responds.
export function readCachedTitles(id: string): Record<string, string> {
  if (typeof window === "undefined") return EMPTY_TITLES;
  try {
    return JSON.parse(localStorage.getItem(`${TITLES_CACHE_PREFIX}${id}`) || "{}") || EMPTY_TITLES;
  } catch {
    return EMPTY_TITLES;
  }
}
