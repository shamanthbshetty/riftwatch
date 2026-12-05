"use client";

import { useEffect, useSyncExternalStore } from "react";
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

/**
 * Turn the release body's markdown into plain lines the prompt can show
 * without a markdown renderer: strip headings/emphasis, keep bullet order.
 */
function formatNotes(notes: string): string {
  return notes
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*#{1,6}\s*/, "")
        .replace(/\*\*/g, "")
        .replace(/__/g, "")
        .replace(/^\s*[-*]\s+/, "• ")
        .trimEnd(),
    )
    .filter((line, i, all) => line.length > 0 || (i > 0 && all[i - 1].length > 0))
    .join("\n")
    .trim();
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * In-app update prompt. Replaces Tauri's native dialog.
 *
 * It is deliberately a small non-blocking card in the corner rather than a
 * full-screen modal: installing an update replaces the running application,
 * so it must never be one stray click away, and the prompt must not take the
 * app away from the user while they are watching something.
 */
export default function UpdatePopup() {
  const status = useSyncExternalStore(subscribeUpdate, getUpdateSnapshot, getUpdateSnapshot);

  // One quiet check shortly after startup. Settings has its own explicit
  // "Check now", and a "Later" dismissal lasts for this session only.
  useEffect(() => {
    if (isUpdateDismissed()) return;
    const t = setTimeout(() => { void checkForUpdate(); }, 2500);
    return () => clearTimeout(t);
  }, []);

  if (status.kind === "idle" || status.kind === "checking" || status.kind === "none") {
    return null;
  }
  if (status.kind === "available" && isUpdateDismissed()) return null;

  // ---- installing --------------------------------------------------------
  if (status.kind === "installing") {
    const pct =
      status.total && status.total > 0
        ? Math.min(100, Math.round((status.downloaded / status.total) * 100))
        : null;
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
                onClick={dismissUpdate}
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
      </div>
    </div>
  );
}
