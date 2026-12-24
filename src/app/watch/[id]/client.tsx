"use client";

import { useEffect, useState, useCallback, useMemo, useRef, useSyncExternalStore, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/tauri-router";
import { useRouteParam } from "@/lib/use-route-param";
import Link from "next/link";
import VideoPlayer from "@/components/VideoPlayer";
import IframePlayer from "@/components/IframePlayer";
import SubDubToggle from "@/components/SubDubToggle";
import WatchlistStatusButton, { STATUS_LABELS } from "@/components/WatchlistStatusButton";
import EpisodeGrid from "@/components/watch/EpisodeGrid";
import { rememberSource, resolveSourceIndex } from "@/components/watch/source-pref";
import { useShowInfo, EP_NOT_FOUND } from "@/components/watch/use-show-info";
import { useSkipIntervals } from "@/components/watch/use-skip-intervals";
import type { Source } from "@/components/watch/types";

import {
  addToHistory,
  getLastWatched,
  getWatchlist,
  addToWatchlist,
  removeFromWatchlist,
  setWatchlistStatus,
  setAutoplayPref,
  setSkipPref,
  type WatchStatus,
} from "@/lib/storage";
import { sameShow } from "@/lib/show-id";
import { showRefMatches } from "@/lib/show-match";
import { useWatchlistItems, useAllHistory, useWatchedUpTo, useAutoplayPref, useSkipPref } from "@/lib/useWatchlists";
import { useToast } from "@/lib/toast";
import { backendMediaUrl, backendUrl, posterUrl } from "@/lib/api-base";
import {
  downloadToLibrary,
  getDownloadsSnapshot,
  isEpisodeDownloaded,
  libraryFileUrl,
  refreshDownloads,
  subscribeDownloads,
} from "@/lib/library";

const EMPTY_SOURCES: Source[] = [];
const EMPTY_SUBTITLES: NonNullable<Source["subtitles"]> = [];

function WatchContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const id = useRouteParam("id");
  const epParam = searchParams.get("ep");
  const modeParam = searchParams.get("mode");

  // Malformed values from the URL collapse to defaults instead of propagating:
  // ep=abc → Number → NaN poisons history math; mode=banana silently breaks
  // the sub/dub switch (and would 400 server-side).
  const ep = epParam && /^\d{1,4}(\.\d{1,2})?$/.test(epParam) ? epParam : "1";
  const mode = modeParam === "dub" ? "dub" : "sub";
  const titleParam_url = searchParams.get("title");
  const offlineId = searchParams.get("offline");
  const [offlineSrc, setOfflineSrc] = useState("");

  const autoPlay = useAutoplayPref();
  // Page index stored WITH the series/mode it belongs to: adjusting during
  // render (the React-sanctioned "derived state" pattern) instead of in an
  // effect, so a show/mode switch starts at page 0 without a cascading effect.
  const epPageKey = `${id}|${mode}`;
  const [epPageState, setEpPageState] = useState<{ key: string; page: number }>({
    key: epPageKey,
    page: 0,
  });
  if (epPageState.key !== epPageKey) {
    setEpPageState({ key: epPageKey, page: 0 });
  }
  const epPage = epPageState.page;
  const setEpPage = (p: number) => setEpPageState({ key: epPageKey, page: p });
  const [retryKey, setRetryKey] = useState(0);
  const [epJump, setEpJump] = useState("");
  const [epUnwatched, setEpUnwatched] = useState(false);
  // Auto-resume: if no ep param, check history for last watched. The guard is a
  // ref because it's bookkeeping, not something we render.
  const resumedRef = useRef(false);
  useEffect(() => {
    if (epParam || resumedRef.current) return;
    resumedRef.current = true;
    const last = getLastWatched(id);
    if (last) {
      router.replace(
        `/watch/${id}?ep=${last.ep}&mode=${last.mode}${titleRef.current ? `&title=${encodeURIComponent(titleRef.current)}` : ""}`,
      );
    }
  }, [id, epParam, router]);

  const watchlist = useWatchlistItems();
  const history = useAllHistory();
  const { toast } = useToast();

  // Title is only a fallback for name resolution — capture whatever is
  // available when the fetch fires, but never refetch just because it arrived.
  // Updated in an effect (refs are not render-time values).
  const titleRef = useRef<string>(titleParam_url ? decodeURIComponent(titleParam_url) : "");

  // Series metadata is keyed by show id.
  const { showInfo, epTitles, epError, setEpError, reload } = useShowInfo(id, titleRef);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/immutability
    if (showInfo?.name) titleRef.current = showInfo.name;
  }, [showInfo?.name]);

  // The offline library decides whether this episode can be saved again.
  const downloads = useSyncExternalStore(subscribeDownloads, getDownloadsSnapshot, getDownloadsSnapshot);
  useEffect(() => {
    void refreshDownloads();
  }, []);
  const downloadTitleId = showInfo?._id || id;
  const alreadyDownloaded = useMemo(
    () => isEpisodeDownloaded(downloads, "anime", downloadTitleId, null, Number(ep), mode),
    [downloads, downloadTitleId, ep, mode],
  );

  // Matched against every identity this page can prove — the entry may have
  // been added from a different surface (detail page/spotlight/schedule) that
  // used another id namespace for the same show.
  const wlEntry = showInfo
    ? (watchlist.find((i) =>
        sameShow(i, { id, canonicalId: showInfo._id || undefined, malId: showInfo.malId || undefined }),
      ) ?? null)
    : null;
  const inWatchlist = wlEntry !== null;
  const wlStatus = wlEntry?.status ?? null;

  // Playback writes history, so this show is already "Watching" even when the
  // user never added it to the watchlist explicitly.
  const historyRow = showInfo
    ? (history.find((h) =>
        showRefMatches(h, {
          id,
          canonicalId: showInfo._id,
          malId: showInfo.malId,
          title: showInfo.name,
          englishName: showInfo.englishName,
        }),
      ) ?? null)
    : null;
  const historyStatus: WatchStatus | null = historyRow ? "watching" : null;

  // Stream state is keyed by the full request so switching episode/mode/series
  // can never render the previous request's sources. Deliberately NOT including
  // showInfo.name: when metadata lands late that would change the key, blank the
  // player and refire the fetch (double fetch + playback restart).
  const streamKey = `${id}|${ep}|${mode}|${retryKey}`;
  // Same request without the retry counter: identifies the episode/mode a
  // provider choice belongs to.
  const episodeKey = `${id}|${ep}|${mode}`;

  // Skip intro/outro data from AniSkip (crowd-sourced OP/ED timings), keyed by
  // MAL id + episode number. Best-effort: a miss just means no skip buttons.
  const autoSkipOn = useSkipPref();
  const malId = showInfo?.malId || null;
  const epNum = Math.round(Number(ep)) || 1;
  const skipKey = malId ? `${malId}|${epNum}` : null;
  const skip = useSkipIntervals(skipKey);

  const [stream, setStream] = useState<{
    key: string;
    sources: Source[];
    selection: number;
    loadError: string;
  } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  // Name of the server that is playing right now, plus the episode it belongs
  // to. A re-resolve of the SAME episode keeps it (when it is still offered)
  // instead of jumping to another provider; a new episode goes back to the
  // provider the user picked.
  const currentSourceRef = useRef({ name: "", episodeKey: "" });

  const currentStream = stream?.key === streamKey ? stream : null;
  const sources = currentStream?.sources ?? EMPTY_SOURCES;
  const selectedSource = currentStream?.selection ?? 0;
  const loadError = currentStream?.loadError ?? "";
  const loading = currentStream === null;
  const playerError = failedKey === streamKey;

  useEffect(() => {
    let cancelled = false;
    const titleParam = titleRef.current
      ? `&title=${encodeURIComponent(titleRef.current)}`
      : (() => {
          try {
            const c = JSON.parse(localStorage.getItem(`rw:show:${id}`) || "null");
            if (c?.name) return `&title=${encodeURIComponent(c.name)}`;
            const wl = getWatchlist().find((w) => w.id === id);
            if (wl?.title) return `&title=${encodeURIComponent(wl.title)}`;
            const last = getLastWatched(id);
            if (last?.title) return `&title=${encodeURIComponent(last.title)}`;
            return "";
          } catch {
            return "";
          }
        })();
    // retry=N (server skips the negative cache for N >= 1): the Retry button
    // must re-run the providers, not replay the cached 502 that failed it.
    fetch(
      `/api/stream?id=${encodeURIComponent(id)}&ep=${encodeURIComponent(ep)}&mode=${mode}${titleParam}&retry=${retryKey}`,
    )
      .then((r) => r.json())
      .then((data: { embedUrl?: string; serverName?: string; sourceUrls?: Source[]; error?: string }) => {
        if (cancelled) return;
        if (data.error) {
          const notFound =
            data.error.includes("not found") ||
            data.error.includes("Could not resolve") ||
            data.error.includes("Invalid ID");
          if (notFound) setEpError(data.error!);
          setStream({ key: streamKey, sources: EMPTY_SOURCES, selection: 0, loadError: notFound ? "" : data.error });
          return;
        }
        if (data.embedUrl) {
          setStream({
            key: streamKey,
            sources: [
              { sourceName: data.serverName || "Server", sourceUrl: data.embedUrl, type: "text/html", isEmbed: true },
            ],
            selection: 0,
            loadError: "",
          });
          return;
        }
        if (!data.sourceUrls || data.sourceUrls.length === 0) {
          setStream({
            key: streamKey,
            sources: EMPTY_SOURCES,
            selection: 0,
            loadError: "No playable sources returned",
          });
          return;
        }
        // Keep the provider that is playing this very episode when it is
        // still offered; otherwise fall back to the remembered preference.
        const keepName = currentSourceRef.current.episodeKey === episodeKey ? currentSourceRef.current.name : "";
        setStream({
          key: streamKey,
          sources: data.sourceUrls,
          selection: resolveSourceIndex(data.sourceUrls, keepName),
          loadError: "",
        });
      })
      .catch((e) => {
        if (!cancelled) setStream({ key: streamKey, sources: EMPTY_SOURCES, selection: 0, loadError: String(e) });
      });
    return () => {
      cancelled = true;
    };
    // showInfo?.name intentionally excluded: title is a fallback only, and
    // letting it retrigger the effect caused a double fetch mid-playback.
  }, [id, ep, mode, retryKey, streamKey, episodeKey, setEpError]);

  // A Library card can open an episode directly from its saved file. Resolve
  // the id against the manifest and turn the path into a Tauri asset URL.
  useEffect(() => {
    let cancelled = false;
    if (!offlineId) return;
    void (async () => {
      await refreshDownloads();
      const entry = getDownloadsSnapshot().items.find((item) => item.id === offlineId);
      if (!entry) return;
      const url = await libraryFileUrl(entry.path);
      if (!cancelled) setOfflineSrc(url);
    })();
    return () => {
      cancelled = true;
    };
  }, [offlineId]);

  // Resolve the chosen source into a playable URL.
  const streamUrl = useMemo(() => {
    const src = sources[selectedSource];
    if (!src) return "";
    let url = src.sourceUrl;
    if (url.startsWith("//")) url = "https:" + url;
    if (src.streamUrl) {
      // Direct HLS stream (with subtitle tracks) — already proxied by the
      // backend, but its URL is relative so it must target the sidecar.
      return backendMediaUrl(src.streamUrl);
    }
    if (src.isEmbed) {
      // ponytail: embed pages run their own JS — can't be proxied as video, use direct iframe
      return url;
    }
    const referer =
      src.sourceName === "Mp4"
        ? "https://mp4upload.com/"
        : src.sourceName === "Fm-Hls"
          ? "https://bysekoze.com/"
          : src.sourceName === "Uni"
            ? "https://watchanime.uns.bio/"
            : "";
    return backendUrl(`/api/proxy?src=${encodeURIComponent(url)}&referer=${encodeURIComponent(referer)}`);
  }, [sources, selectedSource]);
  const playbackSrc = offlineSrc || streamUrl;

  // Subtitle URLs come from the backend as relative proxy paths; in Tauri they
  // must resolve against the sidecar rather than the custom protocol origin.
  const playerSubtitles = useMemo(
    () =>
      (sources[selectedSource]?.subtitles ?? EMPTY_SUBTITLES).map((s) => ({
        ...s,
        url: backendMediaUrl(s.url),
      })),
    [sources, selectedSource],
  );

  // Source failover: when a source errors, try the next one.
  // Two guards: (1) hls.js can emit two fatal errors in the same tick — two
  // separate setStream bumps would skip a source, so dedupe on 300ms; (2) the
  // decision is computed once outside the setState updater to keep it pure.
  const streamMirrorRef = useRef(stream);
  useEffect(() => {
    streamMirrorRef.current = stream;
  }, [stream]);
  const lastFailRef = useRef<{ key: string; ts: number } | null>(null);
  const autoRetryRef = useRef<{ key: string; count: number }>({ key: "", count: 0 });
  const handleSourceError = useCallback(() => {
    const now = Date.now();
    if (lastFailRef.current && lastFailRef.current.key === streamKey && now - lastFailRef.current.ts < 300) {
      return;
    }
    lastFailRef.current = { key: streamKey, ts: now };
    const prev = streamMirrorRef.current;
    if (!prev || prev.key !== streamKey) return;
    const next = prev.selection + 1;
    if (next < prev.sources.length) {
      const source = prev.sources[next];
      currentSourceRef.current = { name: source?.sourceName ?? "", episodeKey };
      streamMirrorRef.current = { ...prev, selection: next };
      setStream(streamMirrorRef.current);
      setFailedKey(null);
    } else {
      // Sources exhausted. One silent re-resolution before the dead-end
      // panel: a transient upstream connection reset (this network resets
      // TLS connections mid-transfer) otherwise kills single-server episodes
      // until a manual Retry. Capped so a genuinely dead source can't loop.
      const base = streamKey.split("|").slice(0, 3).join("|");
      const count = autoRetryRef.current.key === base ? autoRetryRef.current.count : 0;
      if (count < 2) {
        autoRetryRef.current = { key: base, count: count + 1 };
        setFailedKey(null);
        setRetryKey((k) => k + 1);
      } else {
        setFailedKey(streamKey);
      }
    }
  }, [streamKey, episodeKey]);

  function selectSource(index: number) {
    const source = sources[index];
    const name = source?.sourceName;
    if (name) {
      currentSourceRef.current = { name, episodeKey };
      rememberSource(name, index);
    }
    setStream((prev) => (prev && prev.key === streamKey ? { ...prev, selection: index } : prev));
    setFailedKey(null);
    if (index !== selectedSource && source) toast(`Playing from ${source.displayName ?? source.sourceName}`);
  }

  // History is written when playback ACTUALLY starts, not when metadata
  // lands: merely opening (or failing to load) an episode must not mark it
  // watched. `playedKeyRef` remembers which stream reported "playing";
  // `writeHistory` retries when showInfo arrives after that.
  const playedKeyRef = useRef<string | null>(null);
  const historyWrittenKeyRef = useRef<string | null>(null);
  const writeHistory = useCallback(() => {
    if (!showInfo) return;
    if (playedKeyRef.current !== streamKey) return;
    if (historyWrittenKeyRef.current === streamKey) return;
    historyWrittenKeyRef.current = streamKey;
    addToHistory({
      id: showInfo._id || id,
      title: showInfo.name,
      englishName: showInfo.englishName,
      thumbnail: showInfo.thumbnail,
      malId: showInfo.malId,
      ep: Number(ep),
      mode,
    });
  }, [showInfo, streamKey, id, ep, mode]);
  const markPlayed = useCallback(() => {
    playedKeyRef.current = streamKey;
    writeHistory();
  }, [streamKey, writeHistory]);
  useEffect(() => {
    writeHistory();
  }, [writeHistory]);

  const watchedUpTo = useWatchedUpTo(showInfo?._id || id, mode);

  const goTo = useCallback(
    (newEp: number, newMode: "sub" | "dub") => {
      // Mark every episode up to the one being opened as watched, so the grid
      // reflects "done" immediately instead of waiting for playback to start.
      if (showInfo) {
        addToHistory({
          id: showInfo._id || id,
          title: showInfo.name,
          englishName: showInfo.englishName,
          thumbnail: showInfo.thumbnail,
          malId: showInfo.malId ?? "",
          ep: Number(newEp),
          mode: newMode,
        });
      }
      router.push(
        `/watch/${id}?ep=${newEp}&mode=${newMode}${titleRef.current ? `&title=${encodeURIComponent(titleRef.current)}` : ""}`,
      );
    },
    [id, router, showInfo],
  );

  // Manual next (button/pill) works with Auto OFF — auto-advance is gated at
  // the call site via `onEnded={autoPlay ? goNext : undefined}` instead.
  const goNext = useCallback(() => {
    goTo(Number(ep) + 1, mode);
  }, [ep, mode, goTo]);

  const goPrev = useCallback(() => {
    goTo(Math.max(1, Number(ep) - 1), mode);
  }, [ep, mode, goTo]);

  const downloadEpisode = useCallback(
    async (quality: string | null = null) => {
      if (alreadyDownloaded) {
        toast("Already downloaded");
        return;
      }
      if (!streamUrl || !(streamUrl.includes("m3u8") || streamUrl.includes("mp4-proxy"))) {
        toast("This source can't be saved offline");
        return;
      }
      try {
        const source = sources[selectedSource];
        await downloadToLibrary({
          url: streamUrl,
          kind: "anime",
          titleId: showInfo?._id || id,
          title: showInfo?.name || titleParam_url || id,
          poster: showInfo?.thumbnail,
          season: null,
          episode: Number(ep),
          episodeTitle: epTitles[ep] || null,
          mode,
          source: source?.displayName || source?.sourceName || null,
          quality,
        });
        toast("Saved to Library", "success");
      } catch (error) {
        toast(`Download failed: ${String(error)}`);
      }
    },
    [alreadyDownloaded, streamUrl, id, ep, mode, showInfo, titleParam_url, sources, selectedSource, epTitles, toast],
  );

  const onModeChange = useCallback(
    (newMode: "sub" | "dub") => {
      goTo(Number(ep), newMode);
    },
    [ep, goTo],
  );

  function addWithStatus(status: WatchStatus) {
    if (!showInfo) {
      toast("Title details still loading");
      return;
    }
    // Store under the canonical id (survives every route), replacing any
    // legacy entry saved under another namespace — otherwise the same show
    // ends up as two watchlist cards.
    const canonicalId = showInfo._id || id;
    if (wlEntry && wlEntry.id !== canonicalId) removeFromWatchlist(wlEntry.id);
    addToWatchlist({
      id: canonicalId,
      title: showInfo.name,
      englishName: showInfo.englishName,
      thumbnail: showInfo.thumbnail,
      malId: showInfo.malId ?? "",
      lastEp: Number(ep),
      mode,
      status,
    });
    toast(`Added as ${STATUS_LABELS[status]}`, "success");
  }

  function changeStatus(status: WatchStatus) {
    if (!wlEntry) return;
    setWatchlistStatus(wlEntry.id, status);
    toast(`Marked as ${STATUS_LABELS[status]}`);
  }

  function removeFromList() {
    if (!wlEntry) return;
    removeFromWatchlist(wlEntry.id);
    toast("Removed from watchlist");
  }

  const epTitle = epTitles[ep];
  const currentEp = Number(ep);
  // AniList artwork goes through the sidecar proxy so the webview can load it.
  const animePoster = posterUrl(showInfo?.thumbnail);

  // Auto-snap the episode tab to the one containing the currently playing
  // episode, so watching ep 350 shows the 300-400 tab instead of 1-100.
  useEffect(() => {
    if (!currentEp || !showInfo) return;
    const primary = mode === "sub" ? showInfo.allSubEps : showInfo.allDubEps;
    const fallback = mode === "sub" ? showInfo.allDubEps : showInfo.allSubEps;
    const all = primary.length > 0 ? primary : fallback;
    const idx = all.indexOf(currentEp);
    if (idx < 0) return;
    const p = Math.floor(idx / 100);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEpPageState((prev) => (prev.key === epPageKey && prev.page !== p ? { key: epPageKey, page: p } : prev));
  }, [currentEp, mode, showInfo, epPageKey]);
  // Last available episode for this mode (unknown → assume a next exists).
  // Prefer the current mode's episode list; fall back to the other mode's list
  // so episodes always render even when the backend only knows sub counts.
  const epsList = (() => {
    if (!showInfo) return undefined;
    const primary = mode === "sub" ? showInfo.allSubEps : showInfo.allDubEps;
    if (primary && primary.length > 0) return primary;
    const fallback = mode === "sub" ? showInfo.allDubEps : showInfo.allSubEps;
    return fallback && fallback.length > 0 ? fallback : primary;
  })();
  const lastAvailEp = epsList && epsList.length > 0 ? epsList[epsList.length - 1] : null;
  const hasNextEp = lastAvailEp === null || currentEp < lastAvailEp;
  const nextEpLabel = `EP ${currentEp + 1}`;

  // VideoPlayer calls this when the up-next card appears — roughly 45s before
  // the episode ends. Warm both the Next.js route and the backend's cached
  // source list so an auto-advance lands on a resolved stream, not a cold
  // multi-second provider scrape.
  const prefetchNextEpisode = useCallback(() => {
    if (!hasNextEp) return;
    const nextEp = Number(ep) + 1;
    const titleParam = titleRef.current ? `&title=${encodeURIComponent(titleRef.current)}` : "";
    router.prefetch(`/watch/${id}?ep=${nextEp}&mode=${mode}${titleParam}`);
    void fetch(`/api/stream?id=${encodeURIComponent(id)}&ep=${nextEp}&mode=${mode}${titleParam}&retry=0`).catch(
      () => {},
    );
  }, [hasNextEp, ep, id, mode, router]);

  return (
    <div className="max-w-7xl mx-auto page-top pb-4 space-y-4">
      {/* Back button */}
      <button onClick={() => router.push("/")} className="text-text-muted hover:text-foreground transition-colors">
        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
        </svg>
      </button>

      {/* Player */}
      <div className="w-full">
        {epError && !showInfo ? (
          <div className="player-wrap w-full bg-black rounded-lg" style={{ aspectRatio: "16/9" }}>
            <div className="flex flex-col items-center justify-center h-full text-text-muted gap-3 p-6 text-center">
              <svg className="w-12 h-12 text-text-secondary/50" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                />
              </svg>
              <span className="font-medium">
                {epError === EP_NOT_FOUND ? "Anime not found" : "Couldn't load anime info"}
              </span>
              <span className="text-xs text-text-secondary max-w-xs">{epError}</span>
              <div className="flex items-center gap-2 mt-2">
                <button
                  onClick={() => reload()}
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-accent hover:bg-accent-hover text-white transition-colors"
                >
                  Retry
                </button>
                <Link
                  href="/"
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-surface hover:bg-surface-hover text-text-muted border border-border transition-colors"
                >
                  Browse Anime
                </Link>
              </div>
            </div>
          </div>
        ) : loading ? (
          <div className="player-wrap w-full bg-black rounded-lg" style={{ aspectRatio: "16/9" }}>
            <div className="flex flex-col items-center justify-center h-full text-text-muted gap-3">
              <div className="w-10 h-10 border-2 border-accent border-t-transparent rounded-full animate-spin" />
              <span className="text-sm">Loading sources...</span>
            </div>
          </div>
        ) : sources.length === 0 || playerError ? (
          <div className="player-wrap w-full bg-black rounded-lg" style={{ aspectRatio: "16/9" }}>
            <div className="flex flex-col items-center justify-center h-full text-text-muted gap-3 p-6 text-center">
              <svg className="w-12 h-12 text-text-secondary/50" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
                />
              </svg>
              <span className="font-medium">{playerError ? "All sources failed" : "No sources found"}</span>
              <span className="text-xs text-text-secondary max-w-xs">
                This episode may be unavailable. Try switching to a different source or episode.
              </span>
              {loadError && <span className="text-xs text-red-500/70 max-w-md text-center break-all">{loadError}</span>}
              <button
                onClick={() => {
                  setFailedKey(null);
                  setRetryKey((k) => k + 1);
                }}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-surface hover:bg-surface-hover text-text-muted border border-border transition-colors btn-tap"
              >
                Retry
              </button>
            </div>
          </div>
        ) : (
          playbackSrc &&
          (offlineSrc ? (
            <VideoPlayer
              key={offlineSrc}
              src={offlineSrc}
              type={sources[selectedSource]?.type}
              onEnded={autoPlay && hasNextEp ? goNext : undefined}
              onNext={hasNextEp ? goNext : undefined}
              onPrevious={Number(ep) > 1 ? goPrev : undefined}
              onFirstPlay={markPlayed}
              // A saved episode is a fresh copy: always start it from the
              // beginning, never at the online stream's remembered position.
              storageKey={undefined}
              nextLabel={hasNextEp ? nextEpLabel : undefined}
            />
          ) : sources[selectedSource]?.isEmbed ? (
            <IframePlayer
              src={streamUrl}
              onError={handleSourceError}
              onEnded={autoPlay ? goNext : undefined}
              onLoad={markPlayed}
            />
          ) : (
            <VideoPlayer
              key={playbackSrc}
              src={playbackSrc}
              type={sources[selectedSource]?.type}
              subtitles={playerSubtitles}
              onEnded={autoPlay && hasNextEp ? goNext : undefined}
              onNext={hasNextEp ? goNext : undefined}
              onNearEnd={prefetchNextEpisode}
              onPrevious={Number(ep) > 1 ? goPrev : undefined}
              onDownload={(quality) => void downloadEpisode(quality)}
              downloadDone={alreadyDownloaded}
              autoAdvance={autoPlay}
              nextTitle={
                epTitles[String(currentEp + 1)] ? `EP ${currentEp + 1} — ${epTitles[String(currentEp + 1)]}` : undefined
              }
              onError={handleSourceError}
              onFirstPlay={markPlayed}
              storageKey={`anime|${showInfo?._id || id}|${mode}|${ep}`}
              nextLabel={hasNextEp ? nextEpLabel : undefined}
              skipIntro={sources[selectedSource]?.intro ?? skip?.intro ?? null}
              skipOutro={sources[selectedSource]?.outro ?? skip?.outro ?? null}
              audioTrack={sources[selectedSource]?.audioTrack}
              autoSkip={autoSkipOn}
            />
          ))
        )}
      </div>

      {/* Anime identity card below the player: poster on the left, title and
          episode/action controls on the right */}
      <div className="flex flex-col gap-4 rounded-xl border border-border/60 bg-surface/35 p-3 sm:flex-row sm:items-start sm:p-4">
        {animePoster && (
          <div className="h-48 w-32 shrink-0 overflow-hidden rounded-lg bg-surface shadow-lg shadow-black/40 sm:h-56 sm:w-40">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={animePoster}
              alt={showInfo?.englishName || showInfo?.name || ""}
              className="h-full w-full object-cover"
            />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h1 className="text-xl font-semibold leading-tight sm:text-2xl">
            {showInfo?.englishName || showInfo?.name || titleParam_url || "Loading…"}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-text-muted">
              Episode {ep}
              {epTitle ? ` — ${epTitle}` : ""}
            </span>
            <span className="text-xs text-text-secondary bg-surface px-2 py-0.5 rounded">{mode.toUpperCase()}</span>
            {showInfo && (showInfo.sub > 0 || showInfo.dub > 0) && (
              <SubDubToggle mode={mode} onChange={onModeChange} subCount={showInfo.sub} dubCount={showInfo.dub} />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <WatchlistStatusButton
              compact
              inList={inWatchlist}
              status={wlStatus}
              historyStatus={historyStatus}
              onAdd={addWithStatus}
              onChange={changeStatus}
              onRemove={removeFromList}
            />
            <button
              onClick={() => setSkipPref(!autoSkipOn)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                autoSkipOn ? "bg-accent/20 text-accent" : "bg-surface text-text-muted"
              }`}
              title="Automatically skip openings and endings when skip times are available"
            >
              Auto Skip {autoSkipOn ? "ON" : "OFF"}
            </button>
            <button
              onClick={() => setAutoplayPref(!autoPlay)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                autoPlay ? "bg-accent/20 text-accent" : "bg-surface text-text-muted"
              }`}
            >
              Auto {autoPlay ? "ON" : "OFF"}
            </button>
          </div>
        </div>
      </div>

      {/* Source selector */}
      {sources[selectedSource]?.note && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          {sources[selectedSource].note}
        </div>
      )}
      {sources.length >= 1 && (
        <div className="space-y-2">
          <p className="text-xs text-text-secondary font-medium uppercase tracking-wide">Servers</p>
          <div className="flex gap-1.5 flex-wrap">
            {sources.map((s, i) => (
              <button
                key={i}
                onClick={() => selectSource(i)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  i === selectedSource
                    ? "bg-accent text-white shadow-sm"
                    : "bg-surface text-text-muted hover:bg-surface-hover hover:text-foreground"
                }`}
              >
                {s.displayName ?? s.sourceName}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Download link */}
      {sources[selectedSource]?.downloads?.downloadUrl && (
        <a
          href={sources[selectedSource].downloads!.downloadUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-accent hover:text-accent-hover transition-colors"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
            />
          </svg>
          Download from {sources[selectedSource].downloads!.sourceName}
        </a>
      )}

      {/* Episode list */}
      {showInfo && (
        <EpisodeGrid
          showInfo={showInfo}
          mode={mode}
          epTitles={epTitles}
          currentEp={currentEp}
          watchedUpTo={watchedUpTo}
          epPage={epPage}
          setEpPage={setEpPage}
          epJump={epJump}
          setEpJump={setEpJump}
          epUnwatched={epUnwatched}
          setEpUnwatched={setEpUnwatched}
          goTo={goTo}
        />
      )}
    </div>
  );
}

export default function WatchPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto page-top pb-4">
          <div className="player-wrap w-full bg-black rounded-lg" style={{ aspectRatio: "16/9" }}>
            <div className="flex items-center justify-center h-full">
              <div className="w-10 h-10 border-2 border-accent border-t-transparent rounded-full animate-spin" />
            </div>
          </div>
        </div>
      }
    >
      <WatchContent />
    </Suspense>
  );
}
