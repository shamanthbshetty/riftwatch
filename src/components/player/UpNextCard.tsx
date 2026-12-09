"use client";

// The up-next card — appears for the last 8% of the episode and never covers
// the controls.

import { Play, X } from "lucide-react";

export interface UpNextCardProps {
  nextTitle?: string;
  nextLabel?: string;
  /** True when the episode auto-advances, which adds the countdown. */
  autoNext: boolean;
  nextCountdown: number | null;
  onPlay: () => void;
  onDismiss: () => void;
}

export default function UpNextCard({
  nextTitle,
  nextLabel,
  autoNext,
  nextCountdown,
  onPlay,
  onDismiss,
}: UpNextCardProps) {
  return (
    <div className="absolute bottom-[92px] right-3 z-30 w-[260px] animate-fade-in-up rounded-surface border border-white/15 bg-black/80 p-3 backdrop-blur-md">
      <div className="flex items-center justify-between">
        <p className="text-2xs font-semibold uppercase tracking-wider text-white/55">
          {autoNext ? "Up next" : "Next episode"}
        </p>
        <button
          onClick={onDismiss}
          aria-label="Dismiss up-next card"
          className="rounded p-0.5 text-white/50 transition-colors hover:text-white"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <p className="mt-1 line-clamp-2 text-sm font-semibold leading-snug text-white">
        {nextTitle || nextLabel || "Next episode"}
      </p>
      <div className="mt-2.5 flex items-center gap-2">
        <button
          onClick={onPlay}
          className="inline-flex items-center gap-1.5 rounded-control bg-white px-2.5 py-1.5 text-xs font-semibold text-black transition-colors hover:bg-white/85"
        >
          <Play className="h-3 w-3 fill-black" aria-hidden />
          Play now
        </button>
        {autoNext && (
          <span className="text-2xs tabular-nums text-white/55">in {Math.max(0, nextCountdown ?? 10)}s</span>
        )}
      </div>
    </div>
  );
}
