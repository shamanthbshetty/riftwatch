"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { getWatchlist, getEpCache, setEpCache, setFullEpCache, addNotification } from "@/lib/storage";

const POLL_INTERVAL = 5 * 60 * 1000;

// Module-level sweep state: StrictMode/double-mount and rapid pathname flips
// must not launch overlapping sweeps (each sweep is N sequential fetches).
let sweeping = false;
let lastSweepAt = 0;

/** Highest episode number in an AllAnime id list ("1".."12"); falls back to
 *  the count when a provider returns opaque ids instead of numbers. */
function latestEpisode(list: string[]): number {
  let max = 0;
  for (const v of list) {
    if (/^\d+$/.test(v)) max = Math.max(max, Number(v));
  }
  return max || list.length;
}

export default function EpisodeNotifier() {
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Polling pauses on watch pages so we don't race the page's own episode
  // fetches / burn quota while the user is actively watching.
  const pathname = usePathname();
  const paused = pathname.startsWith("/watch/");

  useEffect(() => {
    if (paused) return;
    let cancelled = false;

    async function checkEpisodes() {
      if (sweeping) return;
      if (Date.now() - lastSweepAt < POLL_INTERVAL) return;
      sweeping = true;
      lastSweepAt = Date.now();
      try {
        const watchlist = getWatchlist();
        if (watchlist.length === 0) return;
        const cache = getEpCache();
        const watchIds = new Set(watchlist.map((w) => w.id));

        let pruned = false;
        for (const id of Object.keys(cache)) {
          if (!watchIds.has(id)) {
            delete cache[id];
            pruned = true;
          }
        }
        if (pruned) {
          try {
            setFullEpCache(cache);
          } catch {}
        }

        for (const item of watchlist) {
          if (cancelled) return;
          try {
            const res = await fetch(`/api/episodes?id=${encodeURIComponent(item.id)}`);
            if (cancelled) return;
            if (!res.ok) continue;
            const data = await res.json();
            if (cancelled) return;
            // The backend invents 1..N lists when a provider has no episode
            // ids (Fool Night, transient AllAnime failures). Those numbers are
            // for the episode grid only — never report them as new releases.
            if (data.episodesEstimated === true) continue;

            const subEps: string[] = data.availableEpisodesDetail?.sub ?? [];
            const dubEps: string[] = data.availableEpisodesDetail?.dub ?? [];
            const latestSub = latestEpisode(subEps);
            const latestDub = latestEpisode(dubEps);
            if (latestSub === 0 && latestDub === 0) continue;
            const title = data.englishName || data.name || item.englishName || item.title;

            const prev = cache[item.id];
            let prevSub = 0;
            let prevDub = 0;
            if (typeof prev === "object" && prev !== null) {
              prevSub = prev.sub;
              prevDub = prev.dub;
            } else if (typeof prev === "number") {
              prevSub = prev;
            }

            // Compare episode NUMBERS, not array lengths: providers can reorder
            // or drop entries, which used to read as phantom new episodes.
            const newSub = latestSub > prevSub ? latestSub - prevSub : 0;
            const newDub = latestDub > prevDub ? latestDub - prevDub : 0;

            // A failed upstream lookup can cache 0/0; the next good response
            // must reseed silently instead of looking like a huge new drop.
            const reseed = prev !== undefined && prevSub === 0 && prevDub === 0;
            // A jump this big means the cache was stale/reseeded (or the
            // provider changed shape), not 25 episodes in one 5-minute poll.
            if (reseed || newSub > 25 || newDub > 25) {
              setEpCache(item.id, { sub: latestSub, dub: latestDub });
              continue;
            }

            if (prev !== undefined && (newSub > 0 || newDub > 0)) {
              const subEp = newSub > 0 ? latestSub : 0;
              const dubEp = newDub > 0 ? latestDub : 0;
              const notifyEp = subEp || dubEp;
              const parts: string[] = [];
              if (newSub > 0) parts.push(`${newSub} sub`);
              if (newDub > 0) parts.push(`${newDub} dub`);

              // Release date: only fetch when a notification is actually created,
              // so the per-poll path never spends AniList calls.
              let releasedAt: string | undefined;
              if (data.malId && notifyEp > 0) {
                try {
                  const r = await fetch(`/api/anime/ep-date?malId=${encodeURIComponent(data.malId)}&ep=${notifyEp}`);
                  if (r.ok) {
                    const d = await r.json();
                    if (typeof d?.airDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.airDate)) releasedAt = d.airDate;
                  }
                } catch {
                  /* skip */
                }
              }

              addNotification({
                id: `${item.id}-${latestSub}-${latestDub}`,
                title,
                body: `New: ${parts.join(", ")}`,
                thumbnail: item.thumbnail,
                href: `/watch/${item.id}?ep=${notifyEp}&mode=${newSub > 0 ? "sub" : "dub"}`,
                hrefSub: newSub > 0 ? `/watch/${item.id}?ep=${latestSub}&mode=sub` : undefined,
                hrefDub: newDub > 0 ? `/watch/${item.id}?ep=${latestDub}&mode=dub` : undefined,
                subCount: newSub,
                dubCount: newDub,
                releasedAt,
                episodeLabel: notifyEp > 0 ? `Ep ${notifyEp}` : undefined,
              });
            }
            setEpCache(item.id, { sub: latestSub, dub: latestDub });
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
