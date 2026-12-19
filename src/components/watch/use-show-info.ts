"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { playableEpisodeNumbers } from "@/lib/playable-episodes";
import { getLastWatched, getWatchlist, setShowCache, setTitlesCache } from "@/lib/storage";
import { readCachedTitles } from "./source-pref";
import type { ShowInfo } from "./types";

// Only used when the backend proves the id doesn't exist (404). A failed
// upstream lookup must not render this.
export const EP_NOT_FOUND = "This anime could not be found. The link may be outdated.";
const EP_UPSTREAM_DOWN = "Couldn't load this anime right now — the lookup service didn't respond. Try again.";

interface EpisodesState {
  id: string;
  titles: Record<string, string>;
  showInfo: ShowInfo | null;
  epError: string;
}

interface AniSchedule {
  status?: string;
  nextEpisode?: { episode?: number } | null;
}

/**
 * The catalogue often lists every announced episode of an unfinished series,
 * so a show that has not aired yet can offer episode 23. AniList's schedule is
 * the authority on what has actually been released: the next episode minus one
 * is the last one that can have aired. `NOT_YET_RELEASED` means none have.
 */
export function airedEpisodeLimit(schedule: AniSchedule | null | undefined): number | null {
  if (!schedule) return null;
  if (schedule.status === "NOT_YET_RELEASED") return 0;
  const next = schedule.nextEpisode?.episode;
  if (typeof next === "number" && Number.isInteger(next) && next > 0) return next - 1;
  return null;
}

function limitEpisodes(info: ShowInfo, limit: number | null): ShowInfo {
  if (limit === null) return info;
  return {
    ...info,
    allSubEps: info.allSubEps.filter((n) => n <= limit),
    allDubEps: info.allDubEps.filter((n) => n <= limit),
  };
}

// Loads the show metadata (name, thumbnail, available episode lists) and the
// episode titles. The upstream is flaky and goes down regularly, so every
// failure path falls back to whatever was cached locally.
export function useShowInfo(id: string, titleRef: React.RefObject<string>) {
  const [state, setState] = useState<EpisodesState | null>(null);
  const [epLoadKey, setEpLoadKey] = useState(0);
  const cachedEpTitles = useMemo(() => readCachedTitles(id), [id]);

  // The schedule is a second, slower lookup. Publish the episode list first,
  // then remove episodes that have not aired once AniList confirms the count.
  const applyAiredLimit = useCallback(async (showId: string, info: ShowInfo, isCancelled: () => boolean) => {
    if (!info.malId) return;
    try {
      const r = await fetch(`/api/jikan-anime?malId=${encodeURIComponent(info.malId)}`);
      if (!r.ok || isCancelled()) return;
      const limit = airedEpisodeLimit((await r.json()) as AniSchedule);
      if (limit === null || isCancelled()) return;
      const capped = limitEpisodes(info, limit);
      setState((prev) =>
        prev && prev.id === showId && prev.showInfo ? { ...prev, showInfo: limitEpisodes(prev.showInfo, limit) } : prev,
      );
      setShowCache(showId, capped);
    } catch {
      /* a failed schedule lookup must not hide the episode list */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadEpisodes(attempt = 0) {
      // Episode names are a separate lookup. Cache them so they are visible
      // immediately on the next visit, even if the upstream is down.
      const refreshTitles = (showId: string, malId?: string, name?: string) => {
        if (!malId) return;
        fetch(`/api/titles?malId=${encodeURIComponent(malId)}&title=${encodeURIComponent(name ?? "")}`)
          .then((r) => r.json())
          .then((t: Record<string, string>) => {
            if (cancelled) return;
            setTitlesCache(showId, t);
            setState((prev) => (prev && prev.id === showId ? { ...prev, titles: t } : prev));
          })
          .catch(() => {});
      };
      const tp = titleRef.current
        ? `&title=${encodeURIComponent(titleRef.current)}`
        : (() => {
            try {
              const c = JSON.parse(localStorage.getItem(`rw:show:${id}`) || "null");
              return c?.name ? `&title=${encodeURIComponent(c.name)}` : "";
            } catch {
              return "";
            }
          })();
      try {
        const r = await fetch(`/api/episodes?id=${encodeURIComponent(id)}${tp}`);
        if (!r.ok) {
          const status = r.status;
          if (attempt < 2) {
            setTimeout(() => loadEpisodes(attempt + 1), 800);
            return;
          }
          // Try to recover a title from watchlist/history and retry once.
          if (attempt === 2) {
            let recoveredTitle = "";
            try {
              const wl = getWatchlist().find((w) => w.id === id);
              if (wl?.title) recoveredTitle = wl.title;
              else {
                const last = getLastWatched(id);
                if (last?.title) recoveredTitle = last.title;
              }
            } catch {
              /* ignore */
            }
            if (recoveredTitle) {
              try {
                const r2 = await fetch(
                  `/api/episodes?id=${encodeURIComponent(id)}&title=${encodeURIComponent(recoveredTitle)}`,
                );
                if (r2.ok) {
                  const d2 = await r2.json();
                  if (d2?.name) {
                    // re-run the success path by treating d2 as d
                    // (fall through to normal handling below by assigning)
                    // We'll handle inline:
                    const allSubEps = playableEpisodeNumbers(d2.availableEpisodesDetail?.sub);
                    const allDubEps = playableEpisodeNumbers(d2.availableEpisodesDetail?.dub);
                    const info: ShowInfo = {
                      _id: d2._id ?? "",
                      name: d2.name,
                      englishName: d2.englishName,
                      thumbnail: d2.thumbnail,
                      malId: d2.malId,
                      sub: allSubEps.length,
                      dub: allDubEps.length,
                      allSubEps,
                      allDubEps,
                    };
                    if (!cancelled) {
                      setState({ id, titles: cachedEpTitles, showInfo: info, epError: "" });
                      setShowCache(id, info);
                      refreshTitles(id, info.malId, info.englishName || info.name);
                      void applyAiredLimit(id, info, () => cancelled);
                    }
                    return;
                  }
                }
              } catch {
                /* ignore */
              }
            }
          }
          // Permanent fallback: a previously loaded show stays playable even
          // when AllAnime is down (mirror rotation, DMCA, etc.).
          let cached: ShowInfo | null = null;
          try {
            cached = JSON.parse(localStorage.getItem(`rw:show:${id}`) || "null");
          } catch {
            /* ignore */
          }
          if (cached && !cancelled) {
            setState({ id, titles: cachedEpTitles, showInfo: cached, epError: "" });
            refreshTitles(id, cached.malId, cached.englishName || cached.name);
            void applyAiredLimit(id, cached, () => cancelled);
            return;
          }
          if (!cancelled)
            setState({
              id,
              titles: cachedEpTitles,
              showInfo: null,
              epError: status === 404 ? EP_NOT_FOUND : EP_UPSTREAM_DOWN,
            });
          return;
        }
        const d = await r.json();
        if (cancelled) return;
        if (d.error || !d._id) {
          if (attempt < 2) {
            setTimeout(() => loadEpisodes(attempt + 1), 800);
            return;
          }
          let cached: ShowInfo | null = null;
          try {
            cached = JSON.parse(localStorage.getItem(`rw:show:${id}`) || "null");
          } catch {
            /* ignore */
          }
          if (cached && !cancelled) {
            setState({ id, titles: cachedEpTitles, showInfo: cached, epError: "" });
            refreshTitles(id, cached.malId, cached.englishName || cached.name);
            void applyAiredLimit(id, cached, () => cancelled);
            return;
          }
          if (!cancelled) setState({ id, titles: cachedEpTitles, showInfo: null, epError: EP_UPSTREAM_DOWN });
          return;
        }
        const allSubEps = playableEpisodeNumbers(d.availableEpisodesDetail?.sub);
        const allDubEps = playableEpisodeNumbers(d.availableEpisodesDetail?.dub);
        const info: ShowInfo = {
          _id: d._id ?? "",
          name: d.name,
          englishName: d.englishName,
          thumbnail: d.thumbnail,
          malId: d.malId,
          sub: allSubEps.length,
          dub: allDubEps.length,
          allSubEps,
          allDubEps,
        };
        setState({ id, titles: cachedEpTitles, showInfo: info, epError: "" });
        setShowCache(id, info);
        refreshTitles(id, d.malId, d.englishName || d.name);
        void applyAiredLimit(id, info, () => cancelled);
      } catch {
        if (!cancelled && attempt < 2) setTimeout(() => loadEpisodes(attempt + 1), 800);
        else if (!cancelled) {
          let cached: ShowInfo | null = null;
          try {
            cached = JSON.parse(localStorage.getItem(`rw:show:${id}`) || "null");
          } catch {
            /* ignore */
          }
          if (cached) {
            setState({ id, titles: cachedEpTitles, showInfo: cached, epError: "" });
            refreshTitles(id, cached.malId, cached.englishName || cached.name);
            void applyAiredLimit(id, cached, () => cancelled);
          } else
            setState({
              id,
              titles: cachedEpTitles,
              showInfo: null,
              epError: "Failed to load anime info. Please try again later.",
            });
        }
      }
    }
    loadEpisodes();
    return () => {
      cancelled = true;
    };
  }, [id, epLoadKey, cachedEpTitles, titleRef, applyAiredLimit]);

  const meta = state?.id === id ? state : null;
  const showInfo = meta?.showInfo ?? null;
  // Fresh titles win; while they load (or on a cached/offline visit) show the
  // names saved from last time instead of blank rows.
  const epTitles = meta?.titles && Object.keys(meta.titles).length ? meta.titles : cachedEpTitles;
  const epError = meta?.epError ?? "";

  // The stream resolver can prove the id does not exist; surface that as an
  // error without discarding the metadata that is already loaded.
  const setEpError = useCallback(
    (message: string) => {
      setState((prev) => (prev && prev.id === id ? { ...prev, epError: message } : prev));
    },
    [id],
  );

  const reload = useCallback(() => {
    setState(null);
    setEpLoadKey((k) => k + 1);
  }, []);

  return { showInfo, epTitles, epError, setEpError, reload };
}
