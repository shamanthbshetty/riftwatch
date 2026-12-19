"use client";

import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { exportData, importData, getEpCache, refreshStore, subscribeStore } from "@/lib/storage";
import { briefNotes, formatNotes } from "@/components/ReleaseNotes";
import { useWatchlistItems } from "@/lib/useWatchlists";
import { useToast } from "@/lib/toast";
import {
  formatBytes,
  getDownloadsRoot,
  getDownloadsSnapshot,
  openDownloadsFolder,
  refreshDownloads,
  subscribeDownloads,
} from "@/lib/library";
import { checkForUpdate, getUpdateSnapshot, installUpdate, isTauriApp, subscribeUpdate } from "@/lib/updateStore";
import {
  getTelemetrySnapshot,
  hasTelemetryEndpoint,
  setTelemetryEnabled,
  subscribeTelemetry,
  track,
} from "@/lib/telemetry";

const RELEASES_URL = "https://github.com/shamanthbshetty/riftwatch/releases";
const SERVER_MANIFEST = { version: 1, items: [] };

function StorageSection() {
  const manifest = useSyncExternalStore(subscribeDownloads, getDownloadsSnapshot, () => SERVER_MANIFEST);
  const { toast } = useToast();
  const [root, setRoot] = useState<string | null>(null);

  useEffect(() => {
    // The counters must show what is really on disk, even when the app was
    // started after the download.
    void refreshDownloads();
    void getDownloadsRoot()
      .then(setRoot)
      .catch(() => setRoot(null));
  }, []);

  const size = manifest.items.reduce((sum, item) => sum + item.size, 0);

  function copyRoot() {
    if (!root) return;
    navigator.clipboard?.writeText(root).then(
      () => toast("Downloads path copied", "success"),
      () => toast("Couldn't copy path"),
    );
  }

  return (
    <section className="space-y-3">
      <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider flex items-center gap-2">
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M4 7v10a2 2 0 002 2h12a2 2 0 002-2V7M4 7l2-3h12l2 3M4 7h16"
          />
        </svg>
        Storage &amp; Downloads
      </h2>
      <div className="bg-surface rounded-xl p-4 space-y-3 border border-border/50">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-accent/5 p-2">
            <p className="text-lg font-bold text-accent">{manifest.items.length}</p>
            <p className="text-[11px] text-text-secondary">Saved items</p>
          </div>
          <div className="rounded-lg bg-accent/5 p-2">
            <p className="text-lg font-bold text-accent">{formatBytes(size)}</p>
            <p className="text-[11px] text-text-secondary">Used space</p>
          </div>
          <div className="rounded-lg bg-accent/5 p-2">
            <p className="text-lg font-bold text-accent">
              {manifest.items
                .filter((i) => i.kind === "anime" || i.kind === "tv")
                .reduce((n, i) => n + (i.episode ? 1 : 0), 0)}
            </p>
            <p className="text-[11px] text-text-secondary">Episodes</p>
          </div>
        </div>
        {/* One folder holds everything: anime, movies, tv and the poster cache
            live inside it. Listing the sub folders only added noise. */}
        <div className="border-t border-border/50 pt-2">
          <div className="flex items-center justify-between gap-3 py-1.5">
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground">Downloads folder</p>
              <p className="truncate font-mono text-[11px] text-text-muted">{root ?? "Loading…"}</p>
            </div>
            <button
              type="button"
              disabled={!root}
              onClick={() => void openDownloadsFolder()}
              className="shrink-0 rounded-lg border border-border px-3 py-1.5 text-xs text-text-muted transition-colors hover:text-foreground disabled:opacity-50"
            >
              Open
            </button>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={!root}
            onClick={copyRoot}
            className="rounded-lg border border-border px-3 py-1.5 text-xs text-text-muted transition-colors hover:text-foreground disabled:opacity-50"
          >
            Copy downloads path
          </button>
        </div>
      </div>
    </section>
  );
}

function TelemetrySection() {
  const enabled = useSyncExternalStore(subscribeTelemetry, getTelemetrySnapshot, () => true);
  const configured = hasTelemetryEndpoint();

  function toggle() {
    const next = !enabled;
    setTelemetryEnabled(next);
    track("telemetry_changed", { enabled: next ? 1 : 0 });
  }

  return (
    <section className="space-y-3">
      <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider flex items-center gap-2">
        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"
          />
        </svg>
        Privacy
      </h2>
      <div className="bg-surface rounded-xl p-4 border border-border/50">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium">Anonymous usage telemetry</p>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              Sends event names and counts only — never titles, watch history or file paths. On by default; turn it off
              any time.
            </p>
            {!configured && (
              <p className="mt-1 text-xs text-text-muted">
                No telemetry endpoint is configured, so nothing is currently sent.
              </p>
            )}
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="Anonymous usage telemetry"
            onClick={toggle}
            className={`relative h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
              enabled ? "bg-accent" : "bg-border"
            }`}
          >
            <span
              className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                enabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>
    </section>
  );
}

export default function SettingsPage() {
  const { toast } = useToast();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  // useSyncExternalStore renders the server snapshot during hydration and swaps
  // to localStorage afterwards, so no "mounted" flag is needed here.
  const watchlist = useWatchlistItems();
  // "Tracking notifications" = ep-cache entries for shows still on the
  // watchlist. Going through the external store keeps the server snapshot (0)
  // and client snapshot aligned — reading getEpCache() directly in render gave
  // the server 0 and the client N (hydration mismatch).
  const [release, setRelease] = useState<{
    tag: string;
    body: string;
    url: string;
    date: string;
  } | null>(null);
  const updateStatus = useSyncExternalStore(subscribeUpdate, getUpdateSnapshot, getUpdateSnapshot);
  // The app's own version, read from the bundle metadata rather than the
  // update store — that only knows the version after a network check.
  const [appVersion, setAppVersion] = useState<string | null>(null);
  // The backend owns the log file, so it is the only place that knows where it
  // ended up on this machine.
  const [logPath, setLogPath] = useState<string | null>(null);

  useEffect(() => {
    if (!isTauriApp()) return;
    let cancelled = false;
    invoke<string>("get_app_version")
      .then((v) => {
        if (!cancelled) setAppVersion(v);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/logs/path")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { path?: string | null } | null) => {
        if (cancelled) return;
        setLogPath(data?.path ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  function copyLogPath() {
    if (!logPath) return;
    navigator.clipboard
      ?.writeText(logPath)
      .then(() => toast("Log path copied", "success"))
      .catch(() => toast("Couldn't copy the log path"));
  }

  useEffect(() => {
    let cancelled = false;
    fetch("/api/releases/latest")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setRelease({
          tag: data.tag_name ?? "",
          body: data.body ?? "No release notes.",
          url: data.html_url ?? "",
          date: (data.published_at ?? "").slice(0, 10),
        });
        localStorage.setItem("last-seen-release", data.tag_name ?? "");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const trackingCount = useSyncExternalStore(
    subscribeStore,
    () => Object.keys(getEpCache()).filter((id) => watchlist.some((w) => w.id === id)).length,
    () => 0,
  );

  function handleExport() {
    const blob = new Blob([exportData()], { type: "application/json" });
    const a = document.createElement("a");
    const href = URL.createObjectURL(blob);
    a.href = href;
    a.download = `riftwatch-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    // Revoking synchronously can cancel the download in some browsers — wait
    // until the navigation to the blob URL has had time to start.
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    toast("Exported!", "success");
  }

  function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = importData(reader.result as string);
      toast(result.ok ? "Imported!" : (result.error ?? "Import failed"), result.ok ? "success" : "error");
    };
    reader.readAsText(file);
    if (fileRef.current) fileRef.current.value = "";
  }

  function handleClearHistory() {
    if (!confirm("Clear all watch history?")) return;
    localStorage.removeItem("history");
    localStorage.removeItem("movie-history");
    // Out-of-band write: refreshStore drops cached snapshots so continue-watching
    // and history views re-render empty instead of showing stale rows.
    refreshStore();
    toast("History cleared", "success");
  }

  function handleClearAll() {
    if (!confirm("Clear all data? This cannot be undone.")) return;
    localStorage.clear();
    refreshStore();
    toast("All data cleared", "success");
  }

  const watchCount = watchlist.length;

  return (
    <div className="max-w-2xl mx-auto page-top px-4 pb-10 space-y-8">
      {/* Header with back */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => router.back()}
          className="text-text-muted hover:text-foreground transition-colors btn-tap"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <h1 className="text-xl font-semibold">Settings</h1>
      </div>

      {/* Data Management */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider flex items-center gap-2">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4V7M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4"
            />
          </svg>
          Data Management
        </h2>
        <p className="text-xs text-text-secondary -mt-1">
          Your data lives in this app&apos;s local storage. To bring over history or watchlists from the old web app or
          a previous desktop install, export them there first, then import the JSON file here.
        </p>
        <div className="bg-surface rounded-xl p-4 space-y-4 border border-border/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-accent/10 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-accent" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                  />
                </svg>
              </div>
              <div>
                <p className="text-sm font-medium">Export Data</p>
                <p className="text-xs text-text-secondary">Download your watchlist, history & notifications</p>
              </div>
            </div>
            <button
              onClick={handleExport}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-accent hover:bg-accent-hover text-white transition-colors btn-tap"
            >
              Export
            </button>
          </div>
          <div className="border-t border-border/50" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-surface-hover flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-text-muted" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12"
                  />
                </svg>
              </div>
              <div>
                <p className="text-sm font-medium">Import Data</p>
                <p className="text-xs text-text-secondary">Restore from a previously exported JSON file</p>
              </div>
            </div>
            <button
              onClick={() => fileRef.current?.click()}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-surface-hover hover:bg-border text-text-muted border border-border transition-colors btn-tap"
            >
              Import
            </button>
            <input ref={fileRef} type="file" accept=".json" onChange={handleImport} className="hidden" />
          </div>
        </div>
      </section>

      {/* Storage / downloads */}
      <StorageSection />

      <TelemetrySection />

      {/* Stats */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider flex items-center gap-2">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
            />
          </svg>
          Statistics
        </h2>
        <div className="bg-surface rounded-xl p-4 grid grid-cols-2 gap-4 border border-border/50">
          <div className="text-center p-3 rounded-lg bg-accent/5">
            <p className="text-2xl font-bold text-accent">{watchCount}</p>
            <p className="text-xs text-text-secondary mt-1">Watchlist items</p>
          </div>
          <div className="text-center p-3 rounded-lg bg-accent/5">
            <p className="text-2xl font-bold text-accent">{trackingCount}</p>
            <p className="text-xs text-text-secondary mt-1">Tracking notifications</p>
          </div>
        </div>
      </section>

      {/* Keyboard shortcuts */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider flex items-center gap-2">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          Keyboard Shortcuts
        </h2>
        <div className="bg-surface rounded-xl p-4 border border-border/50 space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-text-secondary">Open search</span>
            <kbd className="px-2 py-0.5 bg-surface-hover border border-border rounded text-xs font-mono text-text-muted">
              Ctrl K
            </kbd>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-text-secondary">Close overlay</span>
            <kbd className="px-2 py-0.5 bg-surface-hover border border-border rounded text-xs font-mono text-text-muted">
              ESC
            </kbd>
          </div>
        </div>
      </section>

      {/* Software update */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider">Software Update</h2>
        <div className="bg-surface rounded-xl p-4 space-y-3 border border-border/50">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-foreground">Check for updates</p>
              <p className="text-xs text-text-secondary">
                {!isTauriApp()
                  ? "Updates are handled by the desktop app"
                  : updateStatus.kind === "available"
                    ? `RiftWatch ${updateStatus.info.version} is available`
                    : updateStatus.kind === "checking"
                      ? "Checking…"
                      : updateStatus.kind === "none"
                        ? "You're up to date"
                        : updateStatus.kind === "error"
                          ? updateStatus.message
                          : updateStatus.kind === "installing"
                            ? "Installing…"
                            : "Check GitHub for a newer version"}
              </p>
              {appVersion && <p className="text-xs text-text-muted mt-1">Current version: {appVersion}</p>}
            </div>
            <button
              type="button"
              // `manual` clears an earlier "Later", so the prompt can come back
              // once the user comes looking for it.
              onClick={() => void checkForUpdate({ manual: true })}
              disabled={!isTauriApp() || updateStatus.kind === "checking" || updateStatus.kind === "installing"}
              className="rounded-lg border border-border bg-surface-hover px-3 py-2 text-xs font-medium text-text-muted transition-colors hover:text-foreground disabled:opacity-50"
            >
              Check now
            </button>
          </div>
          {isTauriApp() && updateStatus.kind === "available" && (
            <div className="flex items-center justify-between gap-3 border-t border-border/50 pt-3">
              <p className="text-xs text-text-secondary">
                {updateStatus.info.notes
                  ? formatNotes(updateStatus.info.notes).slice(0, 120)
                  : "A newer version is ready."}
              </p>
              <button
                type="button"
                // One click installs: the card above already shows the size.
                onClick={() => void installUpdate()}
                className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                Install update
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Diagnostics */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider">Diagnostics</h2>
        <div className="bg-surface rounded-xl p-4 space-y-3 border border-border/50">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Backend log</p>
              <p className="text-xs text-text-secondary">
                Attach this file when you report a problem — it shows what each provider actually returned.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void copyLogPath()}
              disabled={!logPath}
              className="shrink-0 rounded-lg border border-border bg-surface-hover px-3 py-2 text-xs font-medium text-text-muted transition-colors hover:text-foreground disabled:opacity-50"
            >
              Copy path
            </button>
          </div>
          <p className="rounded-control border border-border bg-background px-3 py-2 font-mono text-[11px] leading-snug text-text-secondary break-all">
            {logPath ?? "The log file is not available in this build."}
          </p>
        </div>
      </section>

      {/* What's New */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider">What&apos;s New</h2>
        <div className="bg-surface rounded-xl p-4 border border-border/50">
          {release ? (
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-foreground">{release.tag}</p>
                  <p className="text-xs text-text-muted">{release.date}</p>
                </div>
                <p className="text-xs leading-relaxed text-text-secondary">{briefNotes(release.body)}</p>
                <button
                  onClick={() => void invoke("open_external", { url: RELEASES_URL })}
                  className="pt-0.5 text-xs font-medium text-accent hover:underline"
                >
                  View full release →
                </button>
              </div>
              <span className="shrink-0 rounded-full bg-accent/10 px-2 py-1 text-[0.65rem] font-semibold uppercase tracking-wider text-accent">
                Latest
              </span>
            </div>
          ) : (
            <p className="text-xs text-text-secondary">Couldn&apos;t load release notes.</p>
          )}
        </div>
      </section>

      {/* Danger Zone — last, below everything else. */}
      <section className="space-y-3">
        <h2 className="text-xs font-semibold text-red-500 uppercase tracking-wider flex items-center gap-2">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z"
            />
          </svg>
          Danger Zone
        </h2>
        <div className="bg-surface rounded-xl p-4 space-y-4 border border-red-600/10">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-600/10 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </div>
              <div>
                <p className="text-sm font-medium">Clear History</p>
                <p className="text-xs text-text-secondary">Remove all watch history and continue watching data</p>
              </div>
            </div>
            <button
              onClick={handleClearHistory}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-red-600/10 hover:bg-red-600/20 text-red-500 border border-red-600/20 transition-colors btn-tap"
            >
              Clear
            </button>
          </div>
          <div className="border-t border-red-600/10" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-red-600/10 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-red-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                  />
                </svg>
              </div>
              <div>
                <p className="text-sm font-medium">Clear All Data</p>
                <p className="text-xs text-text-secondary">
                  Delete everything: watchlist, history, notifications, caches
                </p>
              </div>
            </div>
            <button
              onClick={handleClearAll}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-red-600 hover:bg-red-700 text-white transition-colors btn-tap"
            >
              Delete All
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
