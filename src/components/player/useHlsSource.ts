"use client";

// The decode pipeline: hls.js setup with the project's custom configuration,
// the <track> elements for subtitles, and the quality-level picker.

import { useCallback, useEffect, useRef, useState } from "react";

import { getPlayerPrefs, setPlayerPrefs } from "@/lib/player-prefs";

import type { LevelInfo } from "./types";

export interface UseHlsSourceOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  src: string;
  /** Identity of the subtitle list — the pipeline only re-runs when it changes. */
  subtitlesKey: string;
  /** HLS audio rendition to select (e.g. "en" for a real English dub track). */
  audioTrack?: string;
  subtitlesRef: React.RefObject<{ label: string; url: string; srclang?: string }[] | undefined>;
  onEndedRef: React.RefObject<(() => void) | undefined>;
  onErrorRef: React.RefObject<(() => void) | undefined>;
  onFirstPlayRef: React.RefObject<(() => void) | undefined>;
  /** Set while a stall recovery reload is in flight, to ignore the error it raises. */
  reloadingRef: React.RefObject<boolean>;
  setBuffering: (v: boolean) => void;
  setShowError: (v: boolean) => void;
  setScrub: (v: number | null) => void;
  setPreview: (v: number | null) => void;
  setMutedByAutoplay: (v: boolean) => void;
}

export function useHlsSource({
  videoRef,
  src,
  subtitlesKey,
  audioTrack,
  subtitlesRef,
  onEndedRef,
  onErrorRef,
  onFirstPlayRef,
  reloadingRef,
  setBuffering,
  setShowError,
  setScrub,
  setPreview,
  setMutedByAutoplay,
}: UseHlsSourceOptions) {
  const [levels, setLevels] = useState<LevelInfo[]>([]);
  const levelsRef = useRef<LevelInfo[]>([]);
  const [levelPicked, setLevelPicked] = useState(-1); // -1 = auto
  const [activeLevel, setActiveLevel] = useState(-1);
  const hlsRef = useRef<import("hls.js").default | null>(null);
  /**
   * Restart the loader of the current source without tearing the media
   * pipeline down. The stall-recovery ladder uses it: resetting `video.src`
   * while hls.js owns the element detaches the MediaSource and leaves the
   * player dead, which used to end in a pointless switch to another server.
   */
  const recoverRef = useRef<(() => void) | null>(null);
  /**
   * Ensure the loader is running after a seek into an unbuffered region.
   * `startLoad()` is a no-op when hls.js is already loading, so this is safe
   * to call from the seek handler.
   */
  const ensureLoadRef = useRef<(() => void) | null>(null);
  /** Pending post-seek restore handler, so repeated seeks never stack listeners. */
  const seekRestoreRef = useRef<(() => void) | null>(null);

  /* ------- main media effect: decode pipeline + custom hls config ------- */
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;

    const isHls = src.includes(".m3u8");
    let cancelled = false;
    let hls: import("hls.js").default | null = null;
    // Recovery budget for CONSECUTIVE failures only. A stream that proves
    // itself again (a fragment lands) gets a fresh budget — a cumulative
    // budget made a long episode on a flaky CDN abandon a healthy server
    // after three unrelated blips ("it switched provider while it was
    // playing fine").
    let networkRecoveries = 0;
    let mediaRecoveries = 0;
    // Hard cap so a source that fails half the time still fails over.
    let totalRecoveries = 0;
    const MAX_TOTAL_RECOVERIES = 8;
    const firstPlayFired = { current: false };
    // True once the video has actually played. `readyState` drops below 2
    // during normal playback too (a seek, a quality switch, a rebuffer), so
    // it cannot be used to tell "still starting" from "playing".
    let hasPlayed = false;

    setBuffering(true);
    setShowError(false);
    setLevels([]);
    setLevelPicked(-1);
    setActiveLevel(-1);
    setScrub(null);
    setPreview(null);
    setMutedByAutoplay(false);

    // Autoplay chain: try sound-on first (works after a click anywhere on the
    // page, e.g. SPA navigation from the browse pages); if the browser's
    // autoplay policy blocks it (cold load, no gesture), start MUTED instead —
    // allowed everywhere — and surface the unmute pill. Before this, a blocked
    // play() was swallowed and the player sat paused/black forever.
    const startPlayback = async (el: HTMLVideoElement) => {
      try {
        await el.play();
        return;
      } catch {
        /* unmuted blocked — fall through */
      }
      try {
        el.muted = true;
        await el.play();
        if (!cancelled) setMutedByAutoplay(true);
      } catch {
        /* hard-blocked — the big play button remains */
      }
    };

    const setupHls = async () => {
      const { default: Hls } = await import("hls.js");
      if (cancelled || hls) return;

      if (Hls.isSupported()) {
        hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          // A dead source must fail fast so the parent can switch servers.
          // The old 12 retries x 45s could hold the player on a broken
          // stream for ~30s before playback even started.
          manifestLoadingTimeOut: 8000,
          manifestLoadingMaxRetry: 2,
          manifestLoadingRetryDelay: 500,
          levelLoadingTimeOut: 8000,
          levelLoadingMaxRetry: 2,
          levelLoadingRetryDelay: 500,
          fragLoadingTimeOut: 10000,
          fragLoadingMaxRetry: 2,
          fragLoadingRetryDelay: 500,
          // ---- buffering tuning ----
          // Longer forward buffer so network hiccups never reach the playhead;
          // capped by size so memory stays sane. capLevelToPlayerSize stops
          // 1080p bursts on small viewports; startLevel -1 + a bolder ABR
          // prior makes startup snappy and upgrades fast.
          maxBufferLength: 25,
          maxMaxBufferLength: 120,
          maxBufferSize: 80 * 1000 * 1000,
          backBufferLength: 30,
          capLevelToPlayerSize: true,
          startLevel: 0,
          startFragPrefetch: true,
          abrEwmaDefaultEstimate: 1_500_000,
          abrBandWidthUpFactor: 0.85,
        });
        hlsRef.current = hls;
        recoverRef.current = () => {
          if (cancelled || !hls) return;
          hls.startLoad();
        };
        ensureLoadRef.current = () => {
          if (cancelled || !hls) return;
          const el = video;
          const saved = el.currentTime;
          // A seek into a high-bitrate (e.g. 1080p) fragment can leave the
          // decoder stalled even once the data arrives. Pause/resume clears it
          // by hand, so do the same thing in code: restart the loader, then
          // re-assert the position and playback when data is ready again.
          if (seekRestoreRef.current) {
            el.removeEventListener("canplay", seekRestoreRef.current);
            el.removeEventListener("playing", seekRestoreRef.current);
          }
          const restore = () => {
            el.removeEventListener("canplay", restore);
            el.removeEventListener("playing", restore);
            seekRestoreRef.current = null;
            if (Math.abs(el.currentTime - saved) > 0.25) {
              try {
                el.currentTime = saved;
              } catch {
                /* ignore */
              }
            }
            if (!el.paused) void el.play().catch(() => {});
          };
          seekRestoreRef.current = restore;
          el.addEventListener("canplay", restore);
          el.addEventListener("playing", restore);
          hls.startLoad();
        };
        // All caption rendering goes through our own overlay; hls.js would
        // otherwise flip its embedded subtitle rendition (Japanese on these
        // streams) to "showing" underneath the bar — the "subs went down
        // again" regression. Instance property, not a config option.
        hls.subtitleDisplay = false;

        // Real dubs sometimes share the sub HLS file but carry English as a
        // separate audio rendition. Select it automatically when requested.
        if (audioTrack) {
          const selectAudio = () => {
            if (!hls) return;
            const idx = (hls.audioTracks ?? []).findIndex((t) => {
              const lang = (t.lang ?? "").toLowerCase();
              const name = (t.name ?? "").toLowerCase();
              return lang.startsWith(audioTrack.toLowerCase()) || name.includes(audioTrack.toLowerCase());
            });
            if (idx >= 0) hls.audioTrack = idx;
          };
          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, selectAudio);
          hls.on(Hls.Events.MANIFEST_PARSED, selectAudio);
        }

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (cancelled || !hls) return;
          const list = (hls.levels ?? [])
            .map((l, index): LevelInfo => ({
              index,
              label: l.height ? `${l.height}p` : `${Math.round((l.bitrate ?? 0) / 1000)}k`,
            }))
            .sort((a, b) => {
              const ha = parseInt(a.label) || 0;
              const hb = parseInt(b.label) || 0;
              return hb - ha;
            });
          levelsRef.current = list;
          setLevels(list);
          // Re-apply the remembered resolution. Levels differ per stream, so
          // match by label (e.g. "1080p") rather than by index.
          const saved = getPlayerPrefs().quality;
          if (saved && list.length) {
            const target = parseInt(saved, 10);
            if (Number.isFinite(target)) {
              const match = list.reduce((best, l) =>
                Math.abs(parseInt(l.label, 10) - target) < Math.abs(parseInt(best.label, 10) - target) ? l : best,
              );
              if (match) {
                setLevelPicked(match.index);
                hls.currentLevel = match.index;
              }
            }
          }
          if (video.paused) void startPlayback(video);
        });

        hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
          if (cancelled) return;
          setActiveLevel(data.level);
        });

        // A fragment that made it into the buffer proves the source is alive
        // again — the recovery budget starts over.
        hls.on(Hls.Events.FRAG_BUFFERED, () => {
          if (cancelled) return;
          networkRecoveries = 0;
          mediaRecoveries = 0;
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (cancelled || !hls || !data.fatal) return;
          // Before the first frame, recovery attempts only delay the switch
          // to another server. Keep the generous recovery below for blips
          // that happen during actual playback.
          if (!hasPlayed && video.readyState < 2) {
            hls.destroy();
            hls = null;
            hlsRef.current = null;
            onErrorRef.current?.();
            return;
          }
          // Recoverable fatals get bounded in-place recovery instead of an
          // immediate failover — transient CDN blips and decoder hiccups
          // previously killed the source and hopped playback to another
          // server mid-episode.
          if (
            data.type === Hls.ErrorTypes.NETWORK_ERROR &&
            networkRecoveries < 3 &&
            totalRecoveries < MAX_TOTAL_RECOVERIES
          ) {
            networkRecoveries++;
            totalRecoveries++;
            // The wheel belongs to a playing video. A paused one that hits a
            // network error is not buffering — it is waiting for the user.
            if (!video.paused) setBuffering(true);
            hls.startLoad();
            return;
          }
          if (
            data.type === Hls.ErrorTypes.MEDIA_ERROR &&
            mediaRecoveries < 2 &&
            totalRecoveries < MAX_TOTAL_RECOVERIES
          ) {
            mediaRecoveries++;
            totalRecoveries++;
            hls.recoverMediaError();
            return;
          }
          // Tear the loader down FIRST: a still-loading instance behind a
          // parent failover re-key keeps pulling segments into a dead player.
          hls.destroy();
          hls = null;
          hlsRef.current = null;
          console.warn("[hls.js] fatal after recovery:", data.type, data.details);
          onErrorRef.current?.();
        });

        hls.loadSource(src);
        hls.attachMedia(video);
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = src;
      } else {
        console.error("HLS not supported");
        onErrorRef.current?.();
      }
    };

    if (isHls) void setupHls();
    else {
      video.src = src;
      void startPlayback(video);
    }

    const handleEnded = () => onEndedRef.current?.();

    const handlePlaying = () => {
      hasPlayed = true;
    };

    const handleFirstPlay = () => {
      if (!firstPlayFired.current && onFirstPlayRef.current) {
        firstPlayFired.current = true;
        onFirstPlayRef.current();
      }
    };

    const handleError = () => {
      if (cancelled) return;
      if (reloadingRef.current) return;
      setShowError(true);
      setBuffering(false);
      onErrorRef.current?.();
    };

    video.addEventListener("ended", handleEnded);
    video.addEventListener("play", handleFirstPlay);
    video.addEventListener("playing", handlePlaying);
    video.addEventListener("error", handleError);

    // Exactly one visible caption track, even when registration lands late
    // (Chrome registers <track>-backed TextTracks asynchronously, and hls.js
    // can append its own subtitle renditions mid-stream). Late arrivals are
    // resolved by the dedicated addtrack-sync effect below.
    for (const sub of subtitlesRef.current ?? []) {
      const track = document.createElement("track");
      track.kind = "subtitles";
      track.label = sub.label;
      track.srclang = sub.srclang || "en";
      track.src = sub.url;
      // No `track.default` here: Chrome applies it AFTER registration, which
      // can flip multiple tracks to "showing" behind the mode-sync effect
      // (user-reported: English + another language rendered at once). The
      // addtrack listener + applyCaptionModes below are the single authority.
      video.appendChild(track);
    }

    return () => {
      cancelled = true;
      recoverRef.current = null;
      ensureLoadRef.current = null;
      if (seekRestoreRef.current) {
        video.removeEventListener("canplay", seekRestoreRef.current);
        video.removeEventListener("playing", seekRestoreRef.current);
        seekRestoreRef.current = null;
      }
      video.removeEventListener("ended", handleEnded);
      video.removeEventListener("play", handleFirstPlay);
      video.removeEventListener("playing", handlePlaying);
      video.removeEventListener("error", handleError);
      if (hls) {
        try {
          hls.destroy();
        } catch {
          /* already destroyed */
        }
        hls = null;
      }
      hlsRef.current = null;
      video.querySelectorAll("track").forEach((t) => t.remove());
      // Belt and braces: even if teardown races the media pipeline, silence
      // this element now — a detached <video> would otherwise keep playing
      // audio with no way to reach it.
      try {
        video.pause();
      } catch {
        /* not attached */
      }
      video.removeAttribute("src");
      try {
        video.load();
      } catch {
        /* not attached */
      }
    };
    // The pipeline only re-sets up when the source, the subtitle list or the
    // requested audio rendition changes — every other input is a stable ref
    // or state setter, so it is read through the closure on purpose.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, subtitlesKey, audioTrack]);

  const pickLevel = useCallback((idx: number) => {
    setLevelPicked(idx);
    setPlayerPrefs({ quality: idx < 0 ? null : (levelsRef.current.find((l) => l.index === idx)?.label ?? null) });
    const hls = hlsRef.current;
    if (!hls) return;
    if (idx < 0) {
      hls.currentLevel = -1; // back to ABR
    } else {
      hls.currentLevel = idx;
    }
  }, []);

  return { levels, levelPicked, activeLevel, pickLevel, recoverRef, ensureLoadRef };
}
