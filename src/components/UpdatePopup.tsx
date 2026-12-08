"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import {
  cancelInstall,
  checkForUpdate,
  dismissUpdate,
  getUpdateSnapshot,
  installUpdate,
  isUpdateDismissed,
  requestInstall,
  subscribeUpdate,
} from "@/lib/updateStore";
import { formatNotes } from "@/components/ReleaseNotes";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * True while the user is watching something: on a watch page, or with a
 * video actually playing anywhere in the app.
 *
 * The update offer must never take the screen away from them, so in this
 * state it collapses to a single quiet bullet in the corner.
 */
function useWatching(): boolean {
  const pathname = usePathname() ?? "";
  const onWatchPage = pathname.startsWith("/watch/") || /^\/movies\/[^/]+\/watch/.test(pathname);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const evaluate = () => {
      for (const video of document.querySelectorAll("video")) {
        if (!video.paused && !video.ended && video.currentTime > 0) {
          setPlaying(true);
          return;
        }
      }
      setPlaying(false);
    };
    evaluate();
    // `play`/`pause` do not bubble, but a capture listener still sees them.
    document.addEventListener("play", evaluate, true);
    document.addEventListener("pause", evaluate, true);
    document.addEventListener("ended", evaluate, true);
    const timer = window.setInterval(evaluate, 3000);
    return () => {
      document.removeEventListener("play", evaluate, true);
      document.removeEventListener("pause", evaluate, true);
      document.removeEventListener("ended", evaluate, true);
      window.clearInterval(timer);
    };
  }, []);

  return onWatchPage || playing;
}

/**
 * In-app update prompt. Replaces Tauri's native dialog.
 *
 * It is deliberately a small non-blocking card in the corner rather than a
 * full-screen modal: installing an update replaces the running application,
 * so it must never be one stray click away, and the prompt must not take the
 * app away from the user while they are watching something. While something
 * is playing the whole card collapses to one icon until they ask for it.
 */
export default function UpdatePopup() {
  const status = useSyncExternalStore(subscribeUpdate, getUpdateSnapshot, getUpdateSnapshot);
  const watching = useWatching();
  const [open, setOpen] = useState(false);

  // One quiet check shortly after startup. Settings has its own explicit
  // "Check now", and a "Later" dismissal lasts for this session only.
  useEffect(() => {
    if (isUpdateDismissed()) return;
    const t = setTimeout(() => {
      void checkForUpdate();
    }, 2500);
    return () => clearTimeout(t);
  }, []);

  // The offer only exists for this session — a closed card is folded away
  // together with it.
  const closeCard = () => {
    setOpen(false);
    if (!watching) dismissUpdate();
  };

  if (status.kind === "idle" || status.kind === "checking" || status.kind === "none") {
    return null;
  }
  if (status.kind === "available" && isUpdateDismissed()) return null;

  // ---- installing --------------------------------------------------------
  if (status.kind === "installing") {
    const pct =
      status.total && status.total > 0 ? Math.min(100, Math.round((status.downloaded / status.total) * 100)) : null;
    return (
      <div
        className="pointer-events-none fixed bottom-6 left-6 z-[95] w-[min(22rem,calc(100vw-3rem))]"
        data-testid="update-card"
      >
        <div className="pointer-events-auto rounded-2xl border border-border bg-surface/95 p-4 shadow-2xl shadow-black/40 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <div className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
            <div>
              <p className="text-sm font-semibold text-foreground">Downloading update…</p>
              <p className="text-xs text-text-secondary">
                {pct !== null
                  ? `${pct}% · ${formatBytes(status.downloaded)}${status.total ? ` of ${formatBytes(status.total)}` : ""}`
                  : formatBytes(status.downloaded)}
              </p>
            </div>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-background/70">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200"
              style={{ width: pct !== null ? `${pct}%` : "100%" }}
            />
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
            RiftWatch will restart on its own once the update is ready.
          </p>
        </div>
      </div>
    );
  }

  // ---- failed ------------------------------------------------------------
  if (status.kind === "error") {
    return (
      <div
        className="pointer-events-none fixed bottom-6 left-6 z-[95] w-[min(22rem,calc(100vw-3rem))]"
        data-testid="update-card"
      >
        <div className="pointer-events-auto rounded-2xl border border-red-500/30 bg-surface/95 p-4 shadow-2xl shadow-black/40 backdrop-blur-xl">
          <p className="text-sm font-semibold text-foreground">Update failed</p>
          <p className="mt-1 break-words text-xs text-text-secondary">{status.message}</p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => void checkForUpdate({ manual: true })}
              className="rounded-lg border border-border bg-surface-hover px-3 py-1.5 text-xs font-medium text-text-muted transition-colors hover:text-foreground"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={dismissUpdate}
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ---- update on offer ----------------------------------------------------
  const { info, confirm } = status;

  // Watching something: the offer is just a bullet in the corner. The card
  // only comes back when they click it (or confirm the install).
  if (watching && !open && !confirm) {
    return (
      <div className="fixed bottom-6 left-6 z-[95]">
        <button
          type="button"
          data-testid="update-bullet"
          aria-label={`Update available: RiftWatch ${info.version}`}
          title={`RiftWatch ${info.version} is ready to install`}
          onClick={() => setOpen(true)}
          className="relative flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface/90 text-accent shadow-2xl shadow-black/40 backdrop-blur-xl transition duration-300 hover:scale-110 hover:border-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <svg
            className="h-5 w-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" />
          </svg>
          <span
            className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-accent ring-2 ring-surface"
            aria-hidden="true"
          />
        </button>
      </div>
    );
  }

  const notes = info.notes ? formatNotes(info.notes) : "";

  return (
    <div
      className="pointer-events-none fixed bottom-6 left-6 z-[95] w-[min(22rem,calc(100vw-3rem))]"
      data-testid="update-card"
      role="dialog"
      aria-label="Update available"
    >
      <div className="pointer-events-auto rounded-2xl border border-border bg-surface/95 p-4 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              {confirm ? "Install this update?" : "Update available"}
            </p>
            <p className="text-xs text-text-secondary">
              {confirm
                ? `RiftWatch ${info.version} will be installed and the app will restart.`
                : `RiftWatch ${info.version} is ready to install`}
            </p>
          </div>
        </div>

        {!confirm && notes && (
          <pre className="mt-3 max-h-32 overflow-y-auto whitespace-pre-wrap rounded-lg bg-background/60 p-2.5 text-[11px] leading-relaxed text-text-secondary">
            {notes}
          </pre>
        )}

        <div className="mt-3 flex justify-end gap-2">
          {confirm ? (
            <>
              <button
                type="button"
                onClick={cancelInstall}
                className="rounded-lg border border-border bg-surface-hover px-3 py-1.5 text-xs font-medium text-text-muted transition-colors hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void installUpdate()}
                className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                Download & install
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                // While something is playing "Later" only folds the card back
                // into the corner icon — the offer stays within reach.
                onClick={closeCard}
                className="rounded-lg border border-border bg-surface-hover px-3 py-1.5 text-xs font-medium text-text-muted transition-colors hover:text-foreground"
              >
                Later
              </button>
              <button
                type="button"
                onClick={requestInstall}
                className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                Install
              </button>
            </>
          )}
        </div>
        {!confirm && (
          // "Later" must not be a dead end — say where the update is still
          // waiting for them.
          <p className="mt-2 text-[11px] leading-relaxed text-text-muted">
            You can install it any time from Settings → Software update.
          </p>
        )}
      </div>
    </div>
  );
}
