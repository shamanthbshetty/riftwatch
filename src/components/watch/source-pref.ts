const EMPTY_TITLES: Record<string, string> = {};
export const TITLES_CACHE_PREFIX = "rw:titles:";
/** Remembered provider for the anime watch page. */
export const SOURCE_PREF_KEY = "rw:source-pref";
/** Remembered provider for the movie/TV watch page (kept apart on purpose). */
export const MOVIE_SOURCE_PREF_KEY = "rw:source-pref:movie";

/**
 * A source list entry. The anime page names its servers `sourceName`, the
 * movie page names them `name` — both are accepted so the preference helpers
 * can be shared.
 */
export interface SourceLike {
  sourceName?: string;
  name?: string;
}

interface StoredPref {
  name: string;
  index: number;
}

/** Label of a source entry, whichever field carries it. */
export function sourceLabel(source: SourceLike): string {
  return source.sourceName ?? source.name ?? "";
}

/**
 * Read the remembered provider.
 *
 * The value used to be a bare provider name; it is now an object so the
 * position can be remembered as well. Both formats are understood.
 */
export function readSourcePref(key: string = SOURCE_PREF_KEY): StoredPref | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    if (raw.trimStart().startsWith("{")) {
      const parsed = JSON.parse(raw) as Partial<StoredPref>;
      if (typeof parsed?.name !== "string" || !parsed.name) return null;
      const index = typeof parsed.index === "number" && parsed.index >= 0 ? parsed.index : -1;
      return { name: parsed.name, index };
    }
    // Legacy format: the provider name only.
    return { name: raw, index: -1 };
  } catch {
    return null;
  }
}

/** Remember the provider the user picked so it survives episode/show changes. */
export function rememberSource(name: string, index: number, key: string = SOURCE_PREF_KEY): void {
  if (!name) return;
  try {
    localStorage.setItem(key, JSON.stringify({ name, index }));
  } catch {
    /* ignore */
  }
}

/**
 * Index of a provider by name, or -1 when it is not in the list.
 */
export function indexOfSource(sources: SourceLike[], name: string): number {
  if (!name) return -1;
  return sources.findIndex((s) => sourceLabel(s) === name);
}

/**
 * The source the user wants to play.
 *
 * The remembered provider wins when it is still offered. When it is gone the
 * remembered POSITION is reused (clamped to the list) instead of jumping back
 * to the first entry — a provider that dropped out of the list must not make
 * the player hop to a completely different server.
 */
export function preferredSourceIndex(sources: SourceLike[], key: string = SOURCE_PREF_KEY): number {
  if (sources.length === 0) return 0;
  const pref = readSourcePref(key);
  if (!pref) return 0;
  const byName = indexOfSource(sources, pref.name);
  if (byName >= 0) return byName;
  if (pref.index >= 0) return Math.min(pref.index, sources.length - 1);
  return 0;
}

/**
 * Keep the provider that is currently playing when the source list is
 * refreshed, so a re-resolve never moves the user to another server.
 *
 * Falls back to the remembered preference, then to the first entry.
 */
export function resolveSourceIndex(sources: SourceLike[], currentName: string, key: string = SOURCE_PREF_KEY): number {
  const current = indexOfSource(sources, currentName);
  if (current >= 0) return current;
  return preferredSourceIndex(sources, key);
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
