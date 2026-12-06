"use client";

import { useEffect, useState } from "react";

export interface SkipInterval {
  start: number;
  end: number;
}

interface AniskipResult {
  skipType: string;
  interval: { startTime: number; endTime: number };
}

// Skip times are crowd-sourced and effectively static per episode — one
// network call per episode per session, cached for revisits.
const skipCache = new Map<string, { intro: SkipInterval | null; outro: SkipInterval | null }>();

// Skip intro/outro data from AniSkip (crowd-sourced OP/ED timings), keyed by
// MAL id + episode number. Best-effort: a miss just means no skip buttons.
export function useSkipIntervals(skipKey: string | null) {
  // The cache is read at render (static per key); state is only a re-render
  // trigger once a fetch lands.
  const [, bumpSkipTick] = useState(0);
  useEffect(() => {
    if (!skipKey || skipCache.has(skipKey)) return;
    let cancelled = false;
    const [mid, epn] = skipKey.split("|");
    fetch(`https://api.aniskip.com/v2/skip-times/${mid}/${epn}?types=op&types=ed&episodeLength=1440`)
      .then((r) => (r.ok ? (r.json() as Promise<{ found: boolean; results: AniskipResult[] } | null>) : null))
      .then((j) => {
        if (cancelled) return;
        let val: { intro: SkipInterval | null; outro: SkipInterval | null } = { intro: null, outro: null };
        if (j?.found && Array.isArray(j.results)) {
          const op = j.results.find((r) => r.skipType === "op");
          const ed = j.results.find((r) => r.skipType === "ed");
          val = {
            intro: op ? { start: op.interval.startTime, end: op.interval.endTime } : null,
            outro: ed ? { start: ed.interval.startTime, end: ed.interval.endTime } : null,
          };
        }
        skipCache.set(skipKey, val);
        bumpSkipTick((t) => t + 1);
      })
      .catch(() => {
        if (cancelled) return;
        skipCache.set(skipKey, { intro: null, outro: null });
        bumpSkipTick((t) => t + 1);
      });
    return () => {
      cancelled = true;
    };
  }, [skipKey]);
  return skipKey ? (skipCache.get(skipKey) ?? null) : null;
}
