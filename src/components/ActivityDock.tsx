"use client";

// The one global activity dock: download progress lives bottom-right, above
// the update prompt. A click opens a small panel naming every title still
// downloading; a double-click opens the Library.

import { useSyncExternalStore, useState } from "react";
import { useRouter } from "@/lib/tauri-router";
import { getDownloadProgressSnapshot, subscribeDownloadProgress, type DownloadProgress } from "@/lib/library";

const NO_PROGRESS: Record<string, DownloadProgress> = {};

/** Percentage for one download. 100% is reserved for a finished file. */
function percent(p: DownloadProgress): number {
  if (p.status !== "downloading") return p.status === "complete" ? 100 : 0;
  if (!p.total || p.total <= 0) return 0;
  return Math.min(99, Math.max(0, Math.round((p.downloaded / p.total) * 100)));
}

/** A circular ring whose arc and number both show the overall percentage. */
function ProgressRing({ fraction }: { fraction: number }) {
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  return (
    <div className="relative flex h-12 w-12 items-center justify-center">
      <svg viewBox="0 0 48 48" className="absolute inset-0 h-12 w-12 -rotate-90" aria-hidden="true">
        <circle cx="24" cy="24" r={radius} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
        <circle
          cx="24"
          cy="24"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - fraction)}
          className="rw-progress-ring"
        />
      </svg>
      <span className="relative text-xs font-bold tabular-nums">{Math.round(fraction * 100)}%</span>
    </div>
  );
}

export default function ActivityDock() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const progress = useSyncExternalStore(subscribeDownloadProgress, getDownloadProgressSnapshot, () => NO_PROGRESS);
  const active = Object.values(progress).filter((p) => p.status === "downloading");
  // Nothing is downloading: the dock has no job left to do, so it leaves.
  if (active.length === 0) return null;

  const overall = Math.max(...active.map(percent));

  return (
    <div className="fixed bottom-6 right-6 z-[92] rw-dock-in">
      {open && (
        <div className="absolute bottom-full right-0 mb-3 w-72 rounded-xl border border-border bg-surface/95 p-3 text-xs shadow-2xl backdrop-blur-xl">
          <p className="mb-2 font-semibold text-foreground">Downloading</p>
          <ul className="space-y-3">
            {active.map((p) => {
              const pct = percent(p);
              return (
                <li key={p.id}>
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-foreground">{p.title}</span>
                      <span className="block text-text-muted">{p.label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-accent">{pct}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-background/70">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onDoubleClick={() => router.push("/library")}
        aria-label={`Downloads in progress: ${active.length}`}
        className="relative flex h-14 w-14 items-center justify-center rounded-full border border-border bg-surface/95 text-accent shadow-2xl shadow-black/40 backdrop-blur-xl transition duration-300 hover:scale-105"
      >
        <ProgressRing fraction={overall / 100} />
      </button>
    </div>
  );
}
