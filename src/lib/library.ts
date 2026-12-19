"use client";

// Client-side view of the Rust-managed offline library. The backend owns the
// manifest and files; this module only reads it, listens for progress and
// forwards actions. A localStorage preview keeps the UI testable in a browser.

import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { apiUrl, posterUrl } from "@/lib/api-base";
import { track } from "@/lib/telemetry";

export type DownloadKind = "anime" | "movie" | "tv";

export interface DownloadEntry {
  id: string;
  kind: DownloadKind;
  titleId: string;
  title: string;
  /** Local poster copy inside `downloads/posters`, when there is one. */
  poster: string | null;
  /** Original poster address, used when no local copy exists. */
  posterUrl?: string | null;
  season: number | null;
  episode: number | null;
  episodeTitle: string | null;
  mode: string | null;
  source: string | null;
  quality: string | null;
  path: string;
  size: number;
  downloadedAt: number;
  status: string;
}

export interface DownloadManifest {
  version: number;
  items: DownloadEntry[];
}

export interface DownloadProgress {
  id: string;
  kind: DownloadKind;
  titleId: string;
  title: string;
  poster: string | null;
  season: number | null;
  episode: number | null;
  label: string;
  downloaded: number;
  total: number | null;
  status: string;
}

interface LegacyDownload {
  id?: string;
  ep?: number;
  mode?: string;
  path?: string;
  title?: string;
  timestamp?: number;
}

export interface DownloadRequest {
  url: string;
  kind: DownloadKind;
  titleId: string;
  title: string;
  poster?: string | null;
  season?: number | null;
  episode?: number | null;
  episodeTitle?: string | null;
  mode?: string | null;
  source?: string | null;
  /** HLS level label chosen in the player, e.g. "720p". */
  quality?: string | null;
}

const PREVIEW_KEY = "riftwatch-library-preview";
const EMPTY: DownloadManifest = { version: 1, items: [] };
const NO_PROGRESS: Record<string, DownloadProgress> = {};
let snapshot: DownloadManifest = EMPTY;
let progressSnapshot: Record<string, DownloadProgress> = NO_PROGRESS;
const listeners = new Set<() => void>();
const progressListeners = new Set<() => void>();
let wired = false;
let previewWired = false;
let legacyImported = false;

export function isTauriApp(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function notify(next: DownloadManifest) {
  snapshot = next;
  listeners.forEach((fn) => fn());
}

function notifyProgress(next: Record<string, DownloadProgress>) {
  progressSnapshot = next;
  progressListeners.forEach((fn) => fn());
}

function previewManifest(): DownloadManifest {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = localStorage.getItem(PREVIEW_KEY);
    if (!raw) return EMPTY;
    const data = JSON.parse(raw);
    return Array.isArray(data?.items) ? { version: 1, items: data.items } : EMPTY;
  } catch {
    return EMPTY;
  }
}

function setPreview(data: DownloadManifest) {
  if (typeof window === "undefined") return;
  localStorage.setItem(PREVIEW_KEY, JSON.stringify(data));
  notify(data);
}

async function wireEvents() {
  if (wired || !isTauriApp()) return;
  wired = true;
  const { listen } = await import("@tauri-apps/api/event");
  await listen("library-changed", () => void refreshDownloads());
  await listen<DownloadProgress>("download-progress", (event) => {
    const p = event.payload;
    notifyProgress({ ...progressSnapshot, [p.id]: p });
    if (p.status === "complete" || p.status === "error") {
      window.setTimeout(() => {
        const next = { ...progressSnapshot };
        delete next[p.id];
        notifyProgress(next);
      }, 1600);
    }
  });
  // Pull the saved library once on startup: without this the Library page
  // would look empty until the next download finished.
  await refreshDownloads();
  await importStoredLegacy();
}

async function wirePreviewEvents() {
  if (previewWired || isTauriApp() || typeof window === "undefined") return;
  previewWired = true;
  window.addEventListener("storage", (event) => {
    if (event.key === PREVIEW_KEY) notify(previewManifest());
  });
  window.addEventListener("riftwatch-library-changed", () => notify(previewManifest()));
  window.addEventListener("riftwatch-download-progress", (event) => {
    const p = (event as CustomEvent<DownloadProgress>).detail;
    notifyProgress({ ...progressSnapshot, [p.id]: p });
    if (p.status === "complete" || p.status === "error") {
      window.setTimeout(() => {
        const next = { ...progressSnapshot };
        delete next[p.id];
        notifyProgress(next);
      }, 1600);
    }
  });
}

export function subscribeDownloads(fn: () => void): () => void {
  listeners.add(fn);
  void wireEvents();
  void wirePreviewEvents();
  return () => listeners.delete(fn);
}

export function getDownloadsSnapshot(): DownloadManifest {
  if (!isTauriApp() && snapshot === EMPTY) {
    const preview = previewManifest();
    if (preview.items.length) snapshot = preview;
  }
  return snapshot;
}

/**
 * True when this exact episode/movie is already in the offline Library.
 * Matched by the entry's fields rather than its generated id: the Rust side
 * sanitises the title id into that id, and re-deriving the exact sanitisation
 * here would be brittle (it keeps spaces and truncates).
 */
export function isEpisodeDownloaded(
  manifest: DownloadManifest,
  kind: DownloadKind,
  titleId: string,
  season: number | null,
  episode: number | null,
  mode: string | null,
): boolean {
  return manifest.items.some(
    (item) =>
      item.kind === kind &&
      item.titleId === titleId &&
      (item.season ?? null) === season &&
      (item.episode ?? null) === episode &&
      (item.mode ?? null) === (mode ?? null),
  );
}

export function subscribeDownloadProgress(fn: () => void): () => void {
  progressListeners.add(fn);
  void wireEvents();
  // The browser preview needs the same events, otherwise the activity dock
  // would never show up outside the desktop app.
  void wirePreviewEvents();
  return () => progressListeners.delete(fn);
}

export function getDownloadProgressSnapshot(): Record<string, DownloadProgress> {
  return progressSnapshot;
}

async function importStoredLegacy(): Promise<void> {
  if (legacyImported || !isTauriApp() || typeof window === "undefined") return;
  legacyImported = true;
  try {
    const raw = localStorage.getItem("offline-downloads");
    if (!raw) return;
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries) || entries.length === 0) return;
    await importLegacyDownloads(entries as LegacyDownload[]);
  } catch {
    /* a broken legacy list must never stop the app */
  }
}

export async function refreshDownloads(): Promise<DownloadManifest> {
  if (!isTauriApp()) {
    const preview = previewManifest();
    notify(preview);
    return preview;
  }
  try {
    const data = await invoke<DownloadManifest>("list_downloads");
    notify(data);
    return data;
  } catch {
    notify(EMPTY);
    return EMPTY;
  }
}

export async function downloadToLibrary(request: DownloadRequest): Promise<DownloadEntry> {
  if (!isTauriApp()) {
    const preview = previewManifest();
    const entry: DownloadEntry = {
      id: `${request.kind}:${request.titleId}:${request.season ?? 0}:${request.episode ?? 0}:${request.mode ?? ""}`,
      kind: request.kind,
      titleId: request.titleId,
      title: request.title,
      poster: request.poster ?? null,
      posterUrl: request.poster ?? null,
      season: request.season ?? null,
      episode: request.episode ?? null,
      episodeTitle: request.episodeTitle ?? null,
      mode: request.mode ?? null,
      source: request.source ?? null,
      quality: request.quality ?? null,
      path: `Preview/${request.kind}/${request.title}`,
      size: 0,
      downloadedAt: Date.now(),
      status: "complete",
    };
    setPreview({ ...preview, items: [entry, ...preview.items.filter((i) => i.id !== entry.id)] });
    return entry;
  }
  try {
    const entry = await invoke<DownloadEntry>("download_to_library", {
      url: request.url,
      kind: request.kind,
      titleId: request.titleId,
      title: request.title,
      poster: request.poster ?? null,
      season: request.season ?? null,
      episode: request.episode ?? null,
      episodeTitle: request.episodeTitle ?? null,
      mode: request.mode ?? null,
      source: request.source ?? null,
      quality: request.quality ?? null,
    });
    await refreshDownloads();
    track("download_complete", { kind: request.kind, quality: request.quality ? 1 : 0 });
    return entry;
  } catch (err) {
    // A failed download must not leave the activity dock spinning forever.
    const id = `${request.kind}:${request.titleId}:${request.season ?? 0}:${request.episode ?? 0}:${request.mode ?? ""}`;
    const next = { ...progressSnapshot };
    delete next[id];
    notifyProgress(next);
    throw err;
  }
}

export async function importLegacyDownloads(entries: LegacyDownload[]): Promise<number> {
  if (!isTauriApp()) return 0;
  const added = await invoke<number>("import_legacy_downloads", { entries });
  await refreshDownloads();
  if (typeof window !== "undefined") localStorage.removeItem("offline-downloads");
  return added;
}

export async function removeDownload(id: string): Promise<void> {
  if (!isTauriApp()) {
    const current = getDownloadsSnapshot();
    setPreview({ ...current, items: current.items.filter((item) => item.id !== id) });
    return;
  }
  await invoke("remove_download", { id });
  await refreshDownloads();
}

export async function clearDownloads(): Promise<void> {
  if (!isTauriApp()) {
    setPreview(EMPTY);
    return;
  }
  await invoke("clear_downloads");
  await refreshDownloads();
}

/** The folder that holds every download (anime, movies, tv and posters). */
export async function getDownloadsRoot(): Promise<string> {
  if (!isTauriApp()) return "Preview";
  return invoke<string>("download_paths");
}

export async function openDownloadsFolder(kind?: DownloadKind): Promise<void> {
  if (!isTauriApp()) return;
  await invoke("open_downloads_folder", { kind: kind ? (kind === "movie" ? "movies" : kind) : null });
}

export async function localFileUrl(path: string | null | undefined): Promise<string> {
  if (!path) return "";
  if (!isTauriApp()) return path;
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:")) return path;
  try {
    const core = await import("@tauri-apps/api/core");
    return core.convertFileSrc(path);
  } catch {
    return path;
  }
}

/**
 * The URL an offline file is played from.
 *
 * The sidecar serves the library over HTTP because the webview cannot read
 * those files with the byte ranges the player needs: Tauri's asset protocol
 * caps every range response at 1 MB, which truncates any episode fragment
 * bigger than that.
 */
export async function libraryFileUrl(path: string | null | undefined): Promise<string> {
  if (!path) return "";
  if (path.startsWith("http://") || path.startsWith("https://") || path.startsWith("data:")) return path;
  if (!isTauriApp()) return path;
  return apiUrl(`/api/library/file?path=${encodeURIComponent(path)}`);
}

/**
 * Turn a manifest poster into something an <img> can load, without waiting
 * for a promise.
 *
 * A local copy (inside `downloads/posters`) is served through the asset
 * protocol. When there is no local copy the remote address is used, proxied
 * through the sidecar so the webview is allowed to load it.
 *
 * The Library re-mounts its cards whenever the tab changes. Resolving the
 * artwork asynchronously made every card flash its placeholder first, which
 * looked like the page was reloading.
 */
export function posterSrcSync(path: string | null | undefined): string {
  if (!path) return "";
  if (path.startsWith("data:")) return path;
  if (path.startsWith("http://") || path.startsWith("https://")) {
    return isTauriApp() ? posterUrl(path) : path;
  }
  if (!isTauriApp()) return path;
  try {
    return convertFileSrc(path);
  } catch {
    return path;
  }
}

export async function posterSrc(path: string | null | undefined): Promise<string> {
  return posterSrcSync(path);
}

/** The best artwork available for an entry: local copy first, remote second. */
export function entryPoster(item: DownloadEntry): string | null {
  return item.poster || item.posterUrl || null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** i;
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export interface LibraryGroup {
  key: string;
  kind: DownloadKind;
  titleId: string;
  title: string;
  poster: string | null;
  items: DownloadEntry[];
  size: number;
  latest: number;
  /** Present for episodes still being saved; no manifest entry exists yet. */
  progress?: {
    fraction: number;
    label: string;
    downloaded: number;
    total: number | null;
  };
}

export type LibraryTab = DownloadKind | "all";

/**
 * Episodes that are downloading but not yet in the manifest. The Library shows
 * them as greyed cards with a progress ring so the grid reflects reality while
 * the file is still being written.
 */
export function progressGroups(progress: Record<string, DownloadProgress>, tab: LibraryTab): LibraryGroup[] {
  const groups = new Map<string, LibraryGroup>();
  for (const p of Object.values(progress)) {
    if (p.status !== "downloading") continue;
    if (tab !== "all" && p.kind !== tab) continue;
    const fraction = p.total && p.total > 0 ? Math.min(0.99, Math.max(0, p.downloaded / p.total)) : 0;
    // One card per title, even when several episodes download at once.
    const key = `pending:${p.kind}:${p.titleId}`;
    const existing = groups.get(key);
    if (existing) {
      const advanced = fraction > (existing.progress?.fraction ?? 0);
      groups.set(key, {
        ...existing,
        title: advanced ? p.title : existing.title,
        poster: (advanced ? p.poster : existing.poster) ?? existing.poster,
        progress: advanced ? { fraction, label: p.label, downloaded: p.downloaded, total: p.total } : existing.progress,
      });
      continue;
    }
    groups.set(key, {
      key,
      kind: p.kind,
      titleId: p.titleId,
      title: p.title,
      poster: p.poster ?? null,
      items: [],
      size: p.downloaded,
      latest: Date.now(),
      progress: { fraction, label: p.label, downloaded: p.downloaded, total: p.total },
    });
  }
  return [...groups.values()].sort((a, b) => b.latest - a.latest);
}

export function groupDownloads(items: DownloadEntry[], tab: LibraryTab = "all"): LibraryGroup[] {
  const groups = new Map<string, LibraryGroup>();
  for (const item of items) {
    if (tab !== "all" && item.kind !== tab) continue;
    const key = `${item.kind}:${item.titleId}`;
    const group = groups.get(key) ?? {
      key,
      kind: item.kind,
      titleId: item.titleId,
      title: item.title,
      poster: item.poster,
      items: [],
      size: 0,
      latest: 0,
    };
    group.items.push(item);
    group.size += item.size;
    group.latest = Math.max(group.latest, item.downloadedAt);
    if (!group.poster && item.poster) group.poster = item.poster;
    if (!group.poster && item.posterUrl) group.poster = item.posterUrl;
    groups.set(key, group);
  }
  const order: Record<DownloadKind, number> = { anime: 0, tv: 1, movie: 2 };
  return [...groups.values()]
    .map((group) => ({ ...group, items: [...group.items].sort((a, b) => (b.episode ?? 0) - (a.episode ?? 0)) }))
    .sort((a, b) => order[a.kind] - order[b.kind] || b.latest - a.latest || a.title.localeCompare(b.title));
}

export function episodeLabel(item: DownloadEntry): string {
  if (item.season && item.episode) return `S${item.season}E${item.episode}`;
  if (item.episode) return `EP${item.episode}`;
  return "Movie";
}

export function offlineHref(item: DownloadEntry): string {
  if (item.kind === "anime") {
    return `/watch/${encodeURIComponent(item.titleId)}?ep=${item.episode ?? 1}&mode=${item.mode ?? "sub"}&offline=${encodeURIComponent(item.id)}${item.title ? `&title=${encodeURIComponent(item.title)}` : ""}`;
  }
  if (item.kind === "tv") {
    return `/movies/${encodeURIComponent(item.titleId)}/watch?type=tv&season=${item.season ?? 1}&episode=${item.episode ?? 1}&offline=${encodeURIComponent(item.id)}`;
  }
  return `/movies/${encodeURIComponent(item.titleId)}/watch?type=movie&offline=${encodeURIComponent(item.id)}`;
}
