"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { getMovieWatchlist, getTVEpCache, setTVEpCache, addMovieNotification } from "@/lib/storage";
import { posterUrl } from "@/lib/movies";
import { resolveEpisodePosition, type TVDetailsLike } from "@/lib/tv-episode-position";

function posterForNotif(poster: string): string {
  return posterUrl(poster, "w185") ?? "";
}

const POLL_INTERVAL = 5 * 60 * 1000;

// Module-level sweep state: StrictMode/double-mount and rapid pathname flips
// must not launch overlapping sweeps (each sweep is N sequential fetches).
let sweeping = false;
let lastSweepAt = 0;

type TVDetails = TVDetailsLike;

async function fetchDetails(id: string): Promise<TVDetails | null> {
  try {
    const res = await fetch(`/api/movies/details?id=${encodeURIComponent(id)}&type=tv`);
    if (!res.ok) return null;
    return (await res.json()) as TVDetails;
  } catch {
    return null;
  }
}

export default function EpisodeNotifierMovies() {
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Polling pauses on watch pages so we don't race the page's own fetches.
  // Movie/TV watch pages live at /movies/[id]/watch (the anime ones start
  // with /watch/) — the old startsWith("/watch/") check never matched them,
  // so sweeps kept firing behind an actively playing show.
  const pathname = usePathname();
  const paused = pathname.startsWith("/watch/") || (pathname.startsWith("/movies/") && pathname.includes("/watch"));

  useEffect(() => {
    if (paused) return;
    let cancelled = false;

    async function checkEpisodes() {
      if (sweeping) return;
      if (Date.now() - lastSweepAt < POLL_INTERVAL) return;
      sweeping = true;
      lastSweepAt = Date.now();
      try {
        const watchlist = getMovieWatchlist().filter((i) => i.type === "tv");
        if (watchlist.length === 0) return;
        const cache = getTVEpCache();

        for (const item of watchlist) {
          if (cancelled) return;
          try {
            const res = await fetch(`/api/movies/tv-episodes?id=${encodeURIComponent(item.id)}`);
            if (cancelled) return;
            if (!res.ok) continue;
            const data = await res.json();
            if (cancelled) return;
            const total = data.total ?? 0;
            const prev = cache[item.id] ?? 0;

            if (prev > 0 && total > prev) {
              const newEps = total - prev;
              const details = await fetchDetails(item.id);
              if (cancelled) return;

              // Newest aired episode: TMDB's `last_episode_to_air` carries the
              // exact season/episode and the date it aired. The independent
              // providers have no such field, so the position is derived from
              // their episode list — otherwise the notice would point at the
              // first episode the counter gained.
              const position = resolveEpisodePosition(details, prev + 1);
              const { season, episode, airDate } = position;

              addMovieNotification({
                id: `tv-${item.id}-${total}`,
                title: item.title,
                body: `${newEps} new ${newEps === 1 ? "episode" : "episodes"} available`,
                thumbnail: posterForNotif(item.poster || ""),
                href: `/movies/${item.id}/watch?type=tv&season=${season}&episode=${episode}`,
                releasedAt: airDate,
                episodeLabel: `S${season}E${episode}`,
              });
            }
            setTVEpCache(item.id, total);
          } catch {
            /* skip */
          }
          await new Promise((r) => setTimeout(r, 500));
        }
      } finally {
        sweeping = false;
      }
    }

    checkEpisodes();
    timerRef.current = setInterval(checkEpisodes, POLL_INTERVAL);
    return () => {
      cancelled = true;
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [paused]);

  return null;
}
