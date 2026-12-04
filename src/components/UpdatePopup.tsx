"use client";

import { useEffect, useSyncExternalStore } from "react";
import { checkForUpdate, dismissUpdate, getUpdateSnapshot, installUpdate, isUpdateDismissed, subscribeUpdate } from "@/lib/updateStore";

/**
 * Turn the release body's markdown into plain lines the popup can show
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

/**
 * Themed in-app update prompt. Replaces Tauri's native dialog: checks once on
 * startup, shows a styled modal, and remembers a dismissal for this session so
 * it doesn't nag again until the user looks for it in Settings.
 */
export default function UpdatePopup() {
  const status = useSyncExternalStore(subscribeUpdate, getUpdateSnapshot, getUpdateSnapshot);

  useEffect(() => {
    if (isUpdateDismissed()) return;
    const t = setTimeout(() => { void checkForUpdate(); }, 2500);
    return () => clearTimeout(t);
  }, []);

  if (status.kind === "installing") {
    return (
      <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-2xl">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          <p className="mt-4 text-sm font-medium text-foreground">Installing update…</p>
          <p className="mt-1 text-xs text-text-secondary">RiftWatch will restart automatically. Keep this window open.</p>
        </div>
      </div>
    );
  }

  if (status.kind !== "available" || isUpdateDismissed()) return null;

  const later = () => { dismissUpdate(); };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" />
            </svg>
          </div>
          <div>
            <h2 className="text-lg font-semibold text-foreground">Update available</h2>
            <p className="text-xs text-text-secondary">
              RiftWatch {status.info.version} is ready to install
            </p>
          </div>
        </div>

        {status.info.notes && formatNotes(status.info.notes) && (
          <pre className="mt-4 max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg bg-background/60 p-3 text-xs leading-relaxed text-text-secondary">
            {formatNotes(status.info.notes)}
          </pre>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={later}
            className="rounded-lg border border-border bg-surface-hover px-4 py-2 text-xs font-medium text-text-muted transition-colors hover:text-foreground"
          >
            Later
          </button>
          <button
            type="button"
            onClick={() => void installUpdate()}
            className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            Install now
          </button>
        </div>
      </div>
    </div>
  );
}
