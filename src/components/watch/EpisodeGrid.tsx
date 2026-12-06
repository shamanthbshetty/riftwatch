"use client";

import type { ShowInfo } from "./types";

const EP_PAGE_SIZE = 100;

// The episode grid: paging, the "unwatched only" filter and the jump box.
// All three operate on the filtered list, so the toolbar can never point at a
// hidden episode.
export default function EpisodeGrid({
  showInfo,
  mode,
  epTitles,
  currentEp,
  watchedUpTo,
  epPage,
  setEpPage,
  epJump,
  setEpJump,
  epUnwatched,
  setEpUnwatched,
  goTo,
}: {
  showInfo: ShowInfo;
  mode: "sub" | "dub";
  epTitles: Record<string, string>;
  currentEp: number;
  watchedUpTo: number;
  epPage: number;
  setEpPage: (p: number) => void;
  epJump: string;
  setEpJump: (v: string) => void;
  epUnwatched: boolean;
  setEpUnwatched: (v: boolean | ((v: boolean) => boolean)) => void;
  goTo: (ep: number, mode: "sub" | "dub") => void;
}) {
  const primaryEps = mode === "sub" ? showInfo.allSubEps : showInfo.allDubEps;
  const fallbackEps = mode === "sub" ? showInfo.allDubEps : showInfo.allSubEps;
  const allEps = primaryEps.length > 0 ? primaryEps : fallbackEps;
  if (allEps.length === 0) return null;

  // Filter first — paging, the jump box and the count all follow the
  // filtered list so the toolbar can't point at a hidden episode.
  const eps = epUnwatched && watchedUpTo > 0 ? allEps.filter((n) => n > watchedUpTo || n === currentEp) : allEps;
  const totalPages = Math.ceil(eps.length / EP_PAGE_SIZE);
  // Clamp: the dub list can be shorter than the sub list, so a page index
  // that was valid a render ago may now be out of range.
  const page = Math.min(epPage, Math.max(0, totalPages - 1));
  const start = page * EP_PAGE_SIZE;
  const visible = eps.slice(start, start + EP_PAGE_SIZE);
  const currentOnDifferentPage = !visible.includes(currentEp) && totalPages > 1;
  const hasUnwatched = watchedUpTo > 0 && allEps.some((n) => n > watchedUpTo);

  function submitJump(e: React.FormEvent) {
    e.preventDefault();
    const n = Number.parseInt(epJump, 10);
    if (!Number.isFinite(n) || !allEps.includes(n)) return;
    if (!eps.includes(n)) setEpUnwatched(false);
    setEpPage(Math.floor(allEps.indexOf(n) / EP_PAGE_SIZE));
    setEpJump("");
    goTo(n, mode);
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-text-muted uppercase tracking-wide">Episodes</h2>
        <span className="text-xs text-text-muted tabular-nums">
          {eps.length === allEps.length ? `${allEps.length} eps` : `${eps.length} of ${allEps.length} eps`}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <form onSubmit={submitJump} className="flex items-center gap-1.5">
          <label htmlFor="ep-jump" className="text-2xs font-medium uppercase tracking-wide text-text-secondary">
            Jump to ep
          </label>
          <input
            id="ep-jump"
            type="number"
            min={1}
            inputMode="numeric"
            value={epJump}
            onChange={(e) => setEpJump(e.target.value)}
            placeholder={String(allEps[allEps.length - 1])}
            className="w-16 rounded-control border border-border bg-surface px-2 py-1.5 text-xs tabular-nums text-foreground placeholder:text-text-secondary focus:border-accent/50 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!epJump}
            className="rounded-control border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-hover hover:text-foreground disabled:opacity-40"
          >
            Go
          </button>
        </form>
        {hasUnwatched && (
          <button
            type="button"
            aria-pressed={epUnwatched}
            onClick={() => setEpUnwatched((v) => !v)}
            className={`rounded-chip border px-2.5 py-1.5 text-xs font-medium transition-colors ${
              epUnwatched
                ? "border-accent bg-accent/15 text-accent"
                : "border-border bg-surface text-text-muted hover:text-foreground"
            }`}
          >
            Unwatched only
          </button>
        )}
      </div>
      {totalPages > 1 && (
        <div className="flex items-center gap-2 flex-wrap">
          {Array.from({ length: totalPages }, (_, i) => {
            const lo = i * EP_PAGE_SIZE + 1;
            const hi = Math.min((i + 1) * EP_PAGE_SIZE, eps.length);
            return (
              <button
                key={i}
                onClick={() => setEpPage(i)}
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 border ${
                  i === page
                    ? "bg-accent text-white border-accent shadow-md shadow-accent/20"
                    : "bg-surface text-text-muted border-border hover:border-accent/40 hover:text-foreground"
                }`}
              >
                {lo}–{hi}
              </button>
            );
          })}
          {currentOnDifferentPage && (
            <button
              onClick={() => setEpPage(Math.floor(allEps.indexOf(currentEp) / EP_PAGE_SIZE))}
              className="px-3 py-1.5 rounded-full text-xs font-medium bg-accent/15 text-accent border border-accent/30 hover:bg-accent/25 transition-colors"
            >
              Jump to Ep {currentEp}
            </button>
          )}
        </div>
      )}
      {eps.length === 0 && (
        <p className="rounded-control border border-border bg-surface px-3 py-4 text-center text-xs text-text-secondary">
          You&apos;ve watched every available episode.
        </p>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {visible.map((epNum) => {
          const isActive = epNum === currentEp;
          const isWatched = watchedUpTo > 0 && epNum <= watchedUpTo && !isActive;
          const title = epTitles[String(epNum)];
          return (
            <button
              key={epNum}
              onClick={() => goTo(epNum, mode)}
              className={`group relative flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-all duration-200 hover:-translate-y-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${
                isActive
                  ? "bg-accent/15 border-accent shadow-lg shadow-accent/10"
                  : isWatched
                    ? "bg-surface/50 border-border/40 opacity-75 hover:opacity-100"
                    : "bg-surface border-border hover:border-accent/40 hover:bg-surface-hover"
              }`}
            >
              <span
                className={`flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center text-sm font-bold tabular-nums ${
                  isActive
                    ? "bg-accent text-white"
                    : isWatched
                      ? "bg-emerald-500/15 text-emerald-500"
                      : "bg-surface-hover text-foreground/80"
                }`}
              >
                {epNum}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`text-[11px] font-semibold uppercase tracking-wider ${isActive ? "text-accent" : "text-text-muted"}`}
                  >
                    Episode {epNum}
                  </span>
                  {isWatched && (
                    <svg
                      className="w-3 h-3 text-emerald-500 flex-shrink-0"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </div>
                {title && (
                  <p
                    className={`text-xs leading-snug line-clamp-1 mt-0.5 ${isActive ? "text-accent/80" : "text-text-muted"}`}
                  >
                    {title}
                  </p>
                )}
              </div>
              {isActive && (
                <span className="text-[9px] font-bold uppercase tracking-wider text-accent flex-shrink-0">Now</span>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
