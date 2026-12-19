"use client";

import { Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Check, Clapperboard, Download, FolderOpen, HardDrive, Layers, Play, Trash2, X } from "lucide-react";
import EmptyState from "@/components/Skeleton";
import { useToast } from "@/lib/toast";
import { useRouter } from "@/lib/tauri-router";
import {
  clearDownloads,
  episodeLabel,
  formatBytes,
  getDownloadsRoot,
  getDownloadProgressSnapshot,
  getDownloadsSnapshot,
  groupDownloads,
  offlineHref,
  openDownloadsFolder,
  posterSrcSync,
  progressGroups,
  refreshDownloads,
  removeDownload,
  subscribeDownloadProgress,
  subscribeDownloads,
  type DownloadEntry,
  type DownloadKind,
  type DownloadProgress,
  type LibraryGroup,
  type LibraryTab,
} from "@/lib/library";

const TABS: { id: LibraryTab; label: string }[] = [
  { id: "anime", label: "Anime" },
  { id: "tv", label: "TV" },
  { id: "movie", label: "Movies" },
  { id: "all", label: "All" },
];

const KIND_LABEL: Record<DownloadKind, string> = { anime: "Anime", tv: "TV", movie: "Movie" };
const SERVER_MANIFEST = { version: 1, items: [] };
const NO_PROGRESS: Record<string, DownloadProgress> = {};

/** Circular progress ring shown in the middle of a downloading poster. */
function ProgressRing({ fraction }: { fraction: number }) {
  const radius = 26;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.round(fraction * 100);
  return (
    <div className="flex flex-col items-center gap-1 text-white">
      <div className="relative h-16 w-16">
        <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90 drop-shadow-lg" aria-hidden="true">
          <circle cx="32" cy="32" r={radius} fill="rgba(0,0,0,.45)" stroke="rgba(255,255,255,.2)" strokeWidth="4" />
          <circle
            cx="32"
            cy="32"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - fraction)}
            className="rw-progress-ring"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums">{pct}%</span>
      </div>
      <span className="text-2xs font-semibold uppercase tracking-wide">Downloading</span>
    </div>
  );
}

/**
 * Poster artwork.
 *
 * A plain <img> is used on purpose: the source can be a local file served
 * through Tauri's asset protocol, a proxied remote address or a data URL, and
 * the Next image pipeline rejects all three.
 *
 * The source is resolved synchronously. The cards are re-mounted whenever the
 * tab changes, and an asynchronous lookup made every card show its
 * placeholder first, which looked like the page was reloading.
 */
function UseSyncImage({ path, alt, className }: { path: string | null; alt: string; className?: string }) {
  // The path that failed to load, so a new path gets a fresh attempt.
  const [broken, setBroken] = useState<string | null>(null);
  const src = posterSrcSync(path);

  if (!src || broken === path) {
    return (
      <div
        className={`flex items-center justify-center bg-[radial-gradient(120%_80%_at_50%_20%,rgba(225,29,72,.22),transparent_70%),linear-gradient(160deg,#16161e,#0e0e13)] ${className ?? ""}`}
      >
        <span className="font-display text-3xl font-bold text-foreground/20">{alt.slice(0, 2).toUpperCase()}</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setBroken(path)}
      className={className ?? "object-cover"}
    />
  );
}

/** The badge that says how much of the title is saved. */
function countBadge(group: LibraryGroup) {
  if (group.progress) {
    return {
      icon: <Download className="h-3 w-3" aria-hidden />,
      label: group.progress.label,
      title: `${group.title} is downloading`,
    };
  }
  if (group.kind === "movie") {
    const quality = group.items.find((i) => i.quality)?.quality;
    return {
      icon: <Clapperboard className="h-3 w-3" aria-hidden />,
      label: quality ?? "Film",
      title: "Saved movie",
    };
  }
  return {
    icon: <Layers className="h-3 w-3" aria-hidden />,
    label: `${group.items.length} EP`,
    title: `${group.items.length} episode${group.items.length === 1 ? "" : "s"} downloaded`,
  };
}

function GroupCard({ group, selected, onSelect }: { group: LibraryGroup; selected: boolean; onSelect: () => void }) {
  const badge = countBadge(group);
  const pending = group.progress;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={pending ? `Downloading ${group.title} ${pending.label}` : `Open ${group.title}`}
      className={`group relative w-full rounded-surface text-left transition-transform duration-200 hover:-translate-y-0.5 ${selected ? "ring-2 ring-accent" : ""}`}
    >
      <div className="relative aspect-[3/4] overflow-hidden rounded-surface bg-surface">
        <UseSyncImage
          path={group.poster}
          alt={group.title}
          className={`h-full w-full object-cover ${pending ? "opacity-35 grayscale" : ""}`}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/95 via-black/15 to-transparent" />
        {pending && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/25">
            <ProgressRing fraction={pending.fraction} />
          </div>
        )}
        <span className="absolute left-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-2xs font-semibold text-white ring-1 ring-white/20">
          {KIND_LABEL[group.kind]}
        </span>
        <span
          title={badge.title}
          className="absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-2xs font-bold text-white ring-1 ring-white/20 backdrop-blur-sm"
        >
          {badge.icon}
          {badge.label}
        </span>
        <div className="absolute inset-x-0 bottom-0 p-2.5">
          <p className="line-clamp-2 text-sm font-semibold leading-snug text-white">{group.title}</p>
          {pending ? (
            <p className="mt-1 text-2xs font-medium text-accent">
              {pending.label} · {formatBytes(pending.downloaded)}
              {pending.total ? ` / ${formatBytes(pending.total)}` : ""}
            </p>
          ) : (
            <div className="mt-1.5 flex items-center gap-1.5">
              <span className="flex items-center gap-1 rounded-full bg-white/10 px-1.5 py-0.5 text-2xs font-medium text-white/85 ring-1 ring-white/10">
                <HardDrive className="h-3 w-3" aria-hidden />
                {formatBytes(group.size)}
              </span>
              <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-2xs font-medium text-white/85 ring-1 ring-white/10">
                Offline
              </span>
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

function EpisodeRow({ item, index }: { item: DownloadEntry; index: number }) {
  const router = useRouter();
  const { toast } = useToast();
  const href = offlineHref(item);
  return (
    <div
      className="rw-episode-in flex items-center gap-3 rounded-control border border-border bg-surface/70 p-2.5"
      style={{ animationDelay: `${Math.min(index, 8) * 35}ms` }}
    >
      <button
        type="button"
        onClick={() => router.push(href)}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
        aria-label={`Play ${item.title} ${episodeLabel(item)}`}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
          <Play className="h-4 w-4 fill-current" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-foreground">{episodeLabel(item)}</span>
          <span className="block truncate text-2xs text-text-muted">
            {(item.mode ?? "sub").toUpperCase()}
            {item.quality ? ` · ${item.quality}` : ""} · {item.episodeTitle || item.source || "Offline"}
          </span>
        </span>
      </button>
      <span className="shrink-0 text-2xs tabular-nums text-text-muted">{formatBytes(item.size)}</span>
      <button
        type="button"
        onClick={async () => {
          await removeDownload(item.id);
          toast("Removed from library");
        }}
        aria-label={`Delete ${episodeLabel(item)}`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-red-500/10 hover:text-red-400"
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function LibraryContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const tabParam = searchParams.get("tab");
  const [tab, setTab] = useState<LibraryTab>(() => {
    if (tabParam === "tv" || tabParam === "movie" || tabParam === "all") return tabParam;
    return "anime";
  });
  const [selectedKey, setSelectedKey] = useState<string | null | undefined>(undefined);
  const [root, setRoot] = useState<string | null>(null);
  const manifest = useSyncExternalStore(subscribeDownloads, getDownloadsSnapshot, () => SERVER_MANIFEST);
  const progress = useSyncExternalStore(subscribeDownloadProgress, getDownloadProgressSnapshot, () => NO_PROGRESS);

  useEffect(() => {
    // Load the manifest from the backend: the Library must show what is
    // already on disk, even when the app was started after the download.
    void refreshDownloads();
    void getDownloadsRoot()
      .then(setRoot)
      .catch(() => setRoot(null));
  }, []);

  const groups = useMemo(() => groupDownloads(manifest.items, tab), [manifest.items, tab]);
  const pending = useMemo(() => progressGroups(progress, tab), [progress, tab]);
  const allGroups = useMemo(() => [...pending, ...groups], [pending, groups]);
  const selected = useMemo(() => {
    // `undefined` means nothing was picked yet, so the first title is shown.
    // `null` means the panel was closed with the X button and must stay
    // closed - falling back to the first title would make X a no-op.
    if (selectedKey === null) return null;
    if (selectedKey !== undefined) return allGroups.find((g) => g.key === selectedKey) ?? null;
    return allGroups[0] ?? null;
  }, [allGroups, selectedKey]);
  const totalSize = manifest.items.reduce((sum, item) => sum + item.size, 0);
  const counts = useMemo(
    () => ({
      anime:
        manifest.items.filter((i) => i.kind === "anime").length +
        Object.values(progress).filter((p) => p.kind === "anime" && p.status === "downloading").length,
      tv:
        manifest.items.filter((i) => i.kind === "tv").length +
        Object.values(progress).filter((p) => p.kind === "tv" && p.status === "downloading").length,
      movie:
        manifest.items.filter((i) => i.kind === "movie").length +
        Object.values(progress).filter((p) => p.kind === "movie" && p.status === "downloading").length,
    }),
    [manifest.items, progress],
  );

  const chooseTab = useCallback((next: LibraryTab) => {
    setTab(next);
    setSelectedKey(null);
    // The URL is updated without a Next.js navigation. A navigation suspends
    // `useSearchParams` and replaces the grid with the "Loading library..."
    // fallback for a moment, which made every tab switch look like a reload.
    const url = next === "anime" ? window.location.pathname : `${window.location.pathname}?tab=${next}`;
    window.history.replaceState(window.history.state, "", url);
  }, []);

  return (
    <div className="max-w-7xl mx-auto page-top px-4 md:px-8 pb-8 space-y-6">
      <div className="flex items-center gap-3">
        <button
          onClick={() => router.back()}
          className="text-text-muted hover:text-foreground transition-colors"
          title="Back"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
        </button>
        <div>
          <h1 className="text-xl font-semibold">My Library</h1>
          <p className="text-xs text-text-muted">
            {manifest.items.length} offline items · {formatBytes(totalSize)}
            {pending.length > 0 && <span className="ml-2 font-medium text-accent">· {pending.length} downloading</span>}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => chooseTab(t.id)}
            className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
              tab === t.id
                ? "bg-surface-hover text-foreground"
                : "text-text-muted hover:text-foreground hover:bg-surface-hover"
            }`}
          >
            {t.label}
            <span className="ml-1.5 text-2xs text-text-muted">
              {t.id === "all" ? manifest.items.length + pending.length : counts[t.id as DownloadKind]}
            </span>
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          {root && (
            <button
              onClick={() => void openDownloadsFolder(tab === "all" ? undefined : tab)}
              className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-text-muted transition-colors hover:text-foreground"
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden /> Open folder
            </button>
          )}
          {manifest.items.length > 0 && (
            <button
              onClick={() => {
                if (!confirm("Delete all offline downloads?")) return;
                void clearDownloads().then(() => toast("Library cleared"));
              }}
              className="flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs text-red-400 transition-colors hover:bg-red-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden /> Clear
            </button>
          )}
        </div>
      </div>

      {manifest.items.length === 0 && pending.length === 0 && (
        <EmptyState
          icon={<Download className="h-14 w-14" aria-hidden />}
          title="Your library is empty"
          description="Download an episode or movie from the player and it will appear here, ready offline."
          action={
            <Link href="/" className="text-sm font-medium text-accent hover:underline">
              Browse titles →
            </Link>
          }
        />
      )}

      {(manifest.items.length > 0 || pending.length > 0) && allGroups.length === 0 && (
        <EmptyState title="Nothing in this category" description="Choose another tab above." />
      )}

      {allGroups.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,380px)]">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-4">
            {allGroups.map((group, i) => (
              <div key={group.key} className="rw-card-in" style={{ animationDelay: `${Math.min(i, 10) * 30}ms` }}>
                <GroupCard
                  group={group}
                  selected={selected?.key === group.key}
                  onSelect={() => setSelectedKey(group.key)}
                />
              </div>
            ))}
          </div>

          {selected && (
            <aside className="rw-detail-in rounded-2xl border border-border bg-surface/60 p-4">
              <div className="flex items-start gap-3">
                <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-control bg-background">
                  <UseSyncImage path={selected.poster} alt={selected.title} className="h-full w-full object-cover" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-2xs font-semibold uppercase tracking-wider text-accent">
                    {KIND_LABEL[selected.kind]}
                  </p>
                  <h2 className="mt-1 line-clamp-2 text-lg font-semibold leading-snug">{selected.title}</h2>
                  <p className="mt-1 text-xs text-text-muted">
                    {selected.progress
                      ? `Downloading ${selected.progress.label} · ${Math.round(selected.progress.fraction * 100)}%`
                      : `${selected.items.length} saved · ${formatBytes(selected.size)}`}
                  </p>
                </div>
                <button
                  onClick={() => setSelectedKey(null)}
                  className="text-text-muted hover:text-foreground"
                  aria-label="Close details"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
              {selected.progress ? (
                <div className="mt-4">
                  <div className="h-2 overflow-hidden rounded-full bg-background/70">
                    <div
                      className="h-full rounded-full bg-accent transition-[width] duration-300"
                      style={{ width: `${Math.round(selected.progress.fraction * 100)}%` }}
                    />
                  </div>
                  <p className="mt-3 text-xs text-text-muted">
                    {formatBytes(selected.progress.downloaded)}
                    {selected.progress.total ? ` of ${formatBytes(selected.progress.total)}` : ""} saved so far. The
                    episode appears in your offline list as soon as it finishes.
                  </p>
                </div>
              ) : (
                <>
                  <div className="mt-4 space-y-2">
                    {selected.items.map((item, i) => (
                      <EpisodeRow key={item.id} item={item} index={i} />
                    ))}
                  </div>
                  {selected.items.length > 0 && (
                    <button
                      onClick={() => router.push(offlineHref(selected.items[0]))}
                      className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
                    >
                      <Play className="h-4 w-4 fill-current" aria-hidden /> Play latest
                    </button>
                  )}
                  <p className="mt-3 flex items-center gap-1.5 text-2xs text-text-muted">
                    <Check className="h-3 w-3 text-emerald-400" aria-hidden /> Available without internet
                  </p>
                </>
              )}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

export default function LibraryPage() {
  return (
    <Suspense fallback={<div className="max-w-7xl mx-auto py-8 text-text-muted px-4">Loading library...</div>}>
      <LibraryContent />
    </Suspense>
  );
}
