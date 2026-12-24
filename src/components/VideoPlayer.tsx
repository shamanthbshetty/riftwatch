"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownToLine, Check, VolumeX, X } from "lucide-react";

import { getPlayerPrefs, setPlayerPrefs } from "@/lib/player-prefs";
import { useResumePref } from "@/lib/useWatchlists";

import { pickAutoCaption } from "./player/subtitles";
import { fracFromEvent } from "./player/format";
import { Icon } from "./player/icons";
import PlayerControls from "./player/PlayerControls";
import PlayerSettings from "./player/PlayerSettings";
import type { VideoPlayerProps } from "./player/types";
import UpNextCard from "./player/UpNextCard";
import { useCaptionSync } from "./player/useCaptionSync";
import { useHlsSource } from "./player/useHlsSource";
import { useKeyboardShortcuts } from "./player/useKeyboardShortcuts";
import { useScrubPreview } from "./player/useScrubPreview";
import { useVideoEvents } from "./player/useVideoEvents";

export default function VideoPlayer({
  src,
  poster,
  subtitles,
  onEnded,
  onError,
  onFirstPlay,
  skipIntro,
  skipOutro,
  autoSkip,
  audioTrack,
  storageKey,
  nextLabel,
  onNext,
  onNearEnd,
  onPrevious,
  onDownload,
  downloadDone,
  nextTitle,
  autoAdvance = false,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // Read once per mount: the player is recreated for every episode, so these
  // are the values carried over from the previous episode or anime.
  const [initialPrefs] = useState(getPlayerPrefs);
  const resumePref = useResumePref();
  const resumePrefRef = useRef(resumePref);
  useEffect(() => {
    resumePrefRef.current = resumePref;
  }, [resumePref]);
  const storageKeyRef = useRef(storageKey);
  useEffect(() => {
    storageKeyRef.current = storageKey;
  }, [storageKey]);
  const lastSaveRef = useRef(0);
  const restoredRef = useRef(false);
  useEffect(() => {
    restoredRef.current = false;
  }, [src]);
  const reloadingRef = useRef(false);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallStartRef = useRef({ pos: 0, attempts: 0 });
  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);
  const barRef = useRef<HTMLDivElement>(null);
  const onNextRef = useRef(onNext);
  useEffect(() => {
    onNextRef.current = onNext;
  }, [onNext]);
  const onNearEndRef = useRef(onNearEnd);
  useEffect(() => {
    onNearEndRef.current = onNearEnd;
  }, [onNearEnd]);
  // The player is keyed by playbackSrc, so this starts fresh for each episode:
  // cover art stays up until the first frame actually plays, then disappears.
  const [posterVisible, setPosterVisible] = useState(Boolean(poster));
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  // The countdown lives in a ref so a pause can freeze it and a resume can
  // continue from the same second. The state is only the rendered value.
  const countdownRef = useRef(10);
  const advancedRef = useRef(false);
  const nearEndPrefiredRef = useRef(false);

  /* ------- media plumbing refs (same rationale as before: the ONLY
     re-setup triggers are src + subtitle list identity) ------- */
  const onEndedRef = useRef(onEnded);
  const onErrorRef = useRef(onError);
  const onFirstPlayRef = useRef(onFirstPlay);
  const subtitlesRef = useRef(subtitles);
  const autoSkipRef = useRef(autoSkip);
  const skipIntroRef = useRef(skipIntro);
  const skipOutroRef = useRef(skipOutro);
  useEffect(() => {
    onEndedRef.current = onEnded;
  }, [onEnded]);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);
  useEffect(() => {
    onFirstPlayRef.current = onFirstPlay;
  }, [onFirstPlay]);
  useEffect(() => {
    subtitlesRef.current = subtitles;
  }, [subtitles]);
  useEffect(() => {
    autoSkipRef.current = autoSkip;
  }, [autoSkip]);
  useEffect(() => {
    skipIntroRef.current = skipIntro;
  }, [skipIntro]);
  useEffect(() => {
    skipOutroRef.current = skipOutro;
  }, [skipOutro]);

  const subtitlesKey = useMemo(() => (subtitles ?? []).map((s) => s.url).join("|"), [subtitles]);
  // Which track to show when the user has not picked one: English first.
  const autoCaptionIdx = useMemo(() => pickAutoCaption(subtitles ?? []), [subtitles]);

  /* ------- UI state ------- */
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(initialPrefs.volume);
  const [muted, setMuted] = useState(initialPrefs.muted);
  const [speed, setSpeed] = useState(initialPrefs.speed);
  const [menuOpen, setMenuOpen] = useState(false);
  const [controlsOn, setControlsOn] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipAvailable] = useState(
    () => typeof document !== "undefined" && "pictureInPictureEnabled" in document && document.pictureInPictureEnabled,
  );
  const [scrub, setScrub] = useState<number | null>(null); // 0..1 while dragging
  const [mutedByAutoplay, setMutedByAutoplay] = useState(false);
  const [showError, setShowError] = useState(false);
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);

  const menuOpenRef = useRef(menuOpen);
  const scrubRef = useRef(false);
  const menuScrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menuOpenRef.current = menuOpen;
  }, [menuOpen]);
  const durationRef = useRef(0);
  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  /* keep url state in a ref for long-lived (empty-deps) handlers */
  const srcRef = useRef(src);
  useEffect(() => {
    srcRef.current = src;
  }, [src]);

  // Apply the carried-over audio settings to the element before the decode
  // pipeline starts its autoplay attempt (effects run in declaration order).
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = initialPrefs.volume;
    v.muted = initialPrefs.muted;
    // Loading a new media resource resets playbackRate to defaultPlaybackRate,
    // so the preference has to live on both properties.
    v.defaultPlaybackRate = initialPrefs.speed;
    v.playbackRate = initialPrefs.speed;
  }, [initialPrefs]);

  /* ------- scrub thumbnail pipeline ------- */
  const { preview, setPreview, previewFrame, previewVideoRef, seekPreview, clearPreview } = useScrubPreview(src);

  /* ------- caption track state ------- */
  const { captionChoice, setCaptionTrack, cueText, captionOffset, setCaptionOffset } = useCaptionSync({
    videoRef,
    subtitles,
    subtitlesKey,
    autoCaptionIdx,
  });

  /* ------- main media effect: decode pipeline + custom hls config ------- */
  const { levels, levelPicked, activeLevel, pickLevel, recoverRef, ensureLoadRef } = useHlsSource({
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
  });

  /* ------- video element event wiring ------- */
  useVideoEvents({
    videoRef,
    scrubRef,
    storageKeyRef,
    lastSaveRef,
    resumePrefRef,
    restoredRef,
    stallStartRef,
    stallTimerRef,
    reloadingRef,
    recoverRef,
    ensureLoadRef,
    srcRef,
    durationRef,
    onErrorRef,
    clearStallTimer,
    setCurrentTime,
    setDuration,
    setBufferedEnd,
    setPlaying,
    setControlsOn,
    setBuffering,
    setShowError,
    setSpeed,
    setVolume,
    setMuted,
    setMenuOpen,
  });
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(document.fullscreenElement === containerRef.current);
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) void v.play().catch(() => {});
    else v.pause();
  }, []);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMutedByAutoplay(false);
    // Only explicit user actions are remembered — the temporary mute forced
    // by an autoplay-policy fallback must not become the next episode's setting.
    setPlayerPrefs({ muted: v.muted, volume: v.volume });
  }, []);

  const setVolumeLevel = useCallback((value: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = value;
    v.muted = value === 0;
    setPlayerPrefs({ volume: value, muted: value === 0 });
  }, []);

  const handleSurfaceClick = useCallback(() => {
    // With the settings panel open, the first tap on the video just closes it
    // instead of toggling play — matches YouTube/Mux behavior.
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    togglePlay();
  }, [menuOpen, togglePlay]);

  const seekTo = useCallback((t: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(t)) return;
    const d = durationRef.current || v.duration || 0;
    const upper = d > 0 ? Math.max(0, d - 0.05) : Number.MAX_SAFE_INTEGER;
    const target = Math.min(Math.max(0, t), upper);
    // HLS can report `seeked` at exactly zero while the first fragment is
    // still detached from the playhead. Land just inside the first segment
    // and nudge the loader so an early rewind keeps playing instead of
    // sitting frozen on 0:00.
    const restart = target < 0.05;
    v.currentTime = restart ? Math.min(0.05, upper) : target;
    setCurrentTime(v.currentTime);
  }, []);

  const skip = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      seekTo(v.currentTime + delta);
    },
    [seekTo],
  );

  const toggleFullscreen = useCallback(async () => {
    const el = containerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el.requestFullscreen();
    } catch {
      /* fullscreen denied / unsupported (mobile browsers) — ignore */
    }
  }, []);

  const togglePip = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !pipAvailable) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      /* PiP rejected — ignore */
    }
  }, [pipAvailable]);

  const pickSpeed = useCallback((r: number) => {
    setSpeed(r);
    const v = videoRef.current;
    if (v) {
      v.defaultPlaybackRate = r;
      v.playbackRate = r;
    }
    setPlayerPrefs({ speed: r });
  }, []);

  /* ------- control visibility (idle hide) ------- */
  useEffect(() => {
    const c = containerRef.current;
    if (!c) return;
    let timer: ReturnType<typeof setTimeout>;
    const poke = () => {
      setControlsOn(true);
      clearTimeout(timer);
      const v = videoRef.current;
      const stuck = v && !v.paused;
      if (stuck) {
        timer = setTimeout(() => {
          if (!menuOpenRef.current && !scrubRef.current) setControlsOn(false);
        }, 2600);
      }
    };
    c.addEventListener("pointermove", poke);
    c.addEventListener("pointerdown", poke);
    poke();
    return () => {
      clearTimeout(timer);
      c.removeEventListener("pointermove", poke);
      c.removeEventListener("pointerdown", poke);
    };
  }, [playing, menuOpen]);

  /* ------- global keyboard shortcuts ------- */
  useKeyboardShortcuts({
    videoRef,
    menuOpenRef,
    durationRef,
    togglePlay,
    skip,
    seekTo,
    toggleFullscreen,
    onNext,
    onPrevious,
    setMenuOpen,
  });

  /* ------- progress bar scrubbing ------- */
  const onBarPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const bar = barRef.current;
    if (!bar) return;
    e.preventDefault();
    bar.setPointerCapture(e.pointerId);
    scrubRef.current = true;
    setScrub(fracFromEvent(e, bar));
  }, []);

  const onBarPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const bar = barRef.current;
      if (!bar) return;
      const f = fracFromEvent(e, bar);
      setPreview(f);
      if (scrubRef.current) setScrub(f);

      // Seek the hidden player only when the hovered second changes, and
      // debounce so sweeping the bar doesn't fire dozens of seeks.
      seekPreview(f * durationRef.current);
      void e.stopPropagation();
    },
    [seekPreview, setPreview],
  );

  const onBarPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const bar = barRef.current;
      if (!bar) return;
      if (scrubRef.current) {
        const f = fracFromEvent(e, bar);
        seekTo(f * durationRef.current);
        setCurrentTime(f * durationRef.current);
        scrubRef.current = false;
        setScrub(null);
        bar.releasePointerCapture?.(e.pointerId);
      }
    },
    [seekTo],
  );

  const onBarPointerLeave = useCallback(() => {
    clearPreview();
  }, [clearPreview]);

  /* ------- skip intro / outro pills ------- */
  const introSkipped = useRef(false);
  const outroSkipped = useRef(false);
  useEffect(() => {
    introSkipped.current = false;
    outroSkipped.current = false;
  }, [src]);

  const applyAutoSkip = useCallback(() => {
    const v = videoRef.current;
    if (!v || !autoSkipRef.current) return;
    const t = v.currentTime;
    if (
      !introSkipped.current &&
      skipIntroRef.current &&
      t >= skipIntroRef.current.start &&
      t < skipIntroRef.current.end - 0.5
    ) {
      introSkipped.current = true;
      seekTo(skipIntroRef.current.end);
      return;
    }
    if (
      !outroSkipped.current &&
      skipOutroRef.current &&
      t >= skipOutroRef.current.start &&
      t < skipOutroRef.current.end - 0.5
    ) {
      outroSkipped.current = true;
      seekTo(skipOutroRef.current.end);
    }
  }, [seekTo]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => applyAutoSkip();
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, [src, applyAutoSkip]);

  const showIntroPill = !!skipIntro && currentTime >= skipIntro.start + 0.5 && currentTime < skipIntro.end - 0.5;
  const showOutroPill = !!skipOutro && currentTime >= skipOutro.start + 0.5 && currentTime < skipOutro.end - 0.5;

  /* ------- derived ------- */
  const durationSafe = duration > 0 ? duration : 0;
  const progressFrac = scrub ?? (durationSafe > 0 ? currentTime / durationSafe : 0);
  const bufferedFrac = durationSafe > 0 ? Math.min(1, bufferedEnd / durationSafe) : 0;
  const previewTime = preview !== null ? preview * durationSafe : null;
  const captionLabels = subtitles ?? [];
  const activeCaptionIdx = captionChoice ?? (captionLabels.length > 0 ? autoCaptionIdx : -1);

  const controlsVisible = controlsOn || !playing;

  /* ------- up-next card ------- */
  // For short episodes the old "last 8%" could be two minutes; for a film it
  // was fourteen. Cap the window so the offer always appears near the end.
  const nearEndWindow = Math.min(45, durationSafe * 0.08);
  const nearEnd = durationSafe > 0 && durationSafe - currentTime <= nearEndWindow;
  // The card sits in the same corner as the settings/download sheets. While
  // one of those is open the card must get out of the way, not cover the panel
  // the user is actively using.
  const showUpNext = !!onNext && nearEnd && !upNextDismissed && !menuOpen && !downloadMenuOpen;
  const autoNext = !!onEnded && autoAdvance;

  const playNext = () => {
    if (advancedRef.current) return;
    advancedRef.current = true;
    onNextRef.current?.();
  };

  useEffect(() => {
    if (!showUpNext || !autoNext) return;
    countdownRef.current = 10;
    advancedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNextCountdown(10);
    const id = setInterval(() => {
      const video = videoRef.current;
      // The element is the source of truth: while paused, seeking or still
      // buffering, the wall clock must not burn the user's countdown.
      if (!video || video.paused || video.seeking || video.readyState < 3) return;
      countdownRef.current -= 1;
      setNextCountdown(Math.max(0, countdownRef.current));
      if (countdownRef.current <= 0 && !advancedRef.current) {
        advancedRef.current = true;
        clearInterval(id);
        onNextRef.current?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [showUpNext, autoNext]);

  // Warm the next episode while the card is still counting down. The source
  // resolver takes several seconds on a cold cache; starting it here means an
  // auto-advance lands on a ready stream instead of an empty spinner.
  useEffect(() => {
    if (!showUpNext) {
      nearEndPrefiredRef.current = false;
      return;
    }
    if (nearEndPrefiredRef.current) return;
    nearEndPrefiredRef.current = true;
    onNearEndRef.current?.();
  }, [showUpNext]);

  /* ------------------------------ render ------------------------------ */
  return (
    <div
      ref={containerRef}
      // Intrinsic 16:9 — the player keeps a stable size before stream metadata
      // lands (the <video> element alone reports no intrinsic size). The
      // :fullscreen UA styles keep working since they override dimensions.
      className="relative aspect-video w-full overflow-hidden rounded-lg bg-black select-none [container-type:size] group/player"
      tabIndex={-1}
    >
      {/* offscreen decoder for scrub thumbnails — never audible or visible */}
      <video
        ref={previewVideoRef}
        muted
        playsInline
        preload="auto"
        crossOrigin="anonymous"
        aria-hidden="true"
        className="pointer-events-none absolute h-px w-px opacity-0"
      />
      <video
        ref={videoRef}
        className="h-full w-full object-contain"
        poster={poster || undefined}
        playsInline
        // Subtitle <track> files come from the sidecar on a different origin
        // than the webview. Without an explicit CORS mode Chromium refuses to
        // load them ("Unsafe attempt to load URL ...").
        crossOrigin="anonymous"
        preload="auto"
        onPlaying={() => setPosterVisible(false)}
        onClick={handleSurfaceClick}
        onDoubleClick={() => void toggleFullscreen()}
      />

      {/* anime/movie cover art until the stream's first frame plays */}
      {poster && posterVisible && !showError && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden bg-black" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={poster}
            alt=""
            className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={poster} alt="" className="absolute inset-0 m-auto h-full w-auto max-w-full object-contain" />
        </div>
      )}

      {/* buffering spinner */}
      {buffering && !showError && (
        <div
          role="status"
          aria-label="Buffering"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-white/20 border-t-red-500" />
        </div>
      )}

      {/* big center play */}
      {!playing && !buffering && !showError && (
        <button
          aria-label="Play"
          onClick={togglePlay}
          className="absolute inset-0 flex items-center justify-center transition-opacity"
        >
          <span className="flex h-20 w-20 items-center justify-center rounded-full bg-black/50 ring-2 ring-white/80 backdrop-blur-sm transition-transform hover:scale-105">
            {Icon.play}
          </span>
        </button>
      )}

      {/* error overlay */}
      {showError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 text-center">
          <p className="text-sm font-medium text-white">Playback error</p>
          <p className="text-xs text-white/60">Switching to another source…</p>
        </div>
      )}

      {/* mute-fallback notice: unmuted autoplay was blocked on cold load, so
          the stream started silently — one tap gives sound back */}
      {mutedByAutoplay && muted && (
        <button
          onClick={() => {
            const v = videoRef.current;
            if (v) v.muted = false;
            setMutedByAutoplay(false);
          }}
          className="absolute top-3 right-3 z-30 flex items-center gap-2 rounded-full bg-black/70 px-3.5 py-2 text-xs font-semibold text-white ring-1 ring-white/25 backdrop-blur-sm transition hover:bg-black/90"
          aria-label="Unmute video"
        >
          <VolumeX className="h-4 w-4" />
          Tap to unmute
        </button>
      )}

      {/* subtitle overlay: renders above the control bar (the chosen TextTrack
          runs in `hidden` mode, so the browser never draws its own cues) */}
      {cueText && activeCaptionIdx >= 0 && !showError && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[4.6rem] z-[5] flex justify-center px-4">
          <span className="max-w-[85%] whitespace-pre-line rounded bg-black/75 px-2.5 py-1 text-center leading-snug text-white text-[clamp(0.72rem,4.1cqh,2.6rem)]">
            {cueText}
          </span>
        </div>
      )}

      {/* skip intro / outro */}
      {(showIntroPill || showOutroPill) && !menuOpen && (
        <div className="absolute bottom-24 right-4 flex flex-col gap-2">
          {showIntroPill && (
            <button
              onClick={() => seekTo(skipIntro!.end)}
              className="rounded bg-white/90 px-4 py-2 text-sm font-bold text-black shadow-lg transition hover:bg-white"
            >
              Skip Intro
            </button>
          )}
          {showOutroPill && (
            <button
              onClick={() => seekTo(skipOutro!.end)}
              className="rounded bg-white/90 px-4 py-2 text-sm font-bold text-black shadow-lg transition hover:bg-white"
            >
              Skip Outro
            </button>
          )}
        </div>
      )}

      {/* settings panel */}
      {menuOpen && (
        <PlayerSettings
          levels={levels}
          levelPicked={levelPicked}
          activeLevel={activeLevel}
          pickLevel={pickLevel}
          speed={speed}
          pickSpeed={pickSpeed}
          captionLabels={captionLabels}
          activeCaptionIdx={activeCaptionIdx}
          setCaptionTrack={setCaptionTrack}
          captionOffset={captionOffset}
          setCaptionOffset={setCaptionOffset}
          onClose={() => setMenuOpen(false)}
          menuScrollRef={menuScrollRef}
        />
      )}

      {/* Download quality sheet: the download button never starts a blind
          download. HLS levels come from the active player, so the saved file
          matches what the user actually chose to watch. */}
      {downloadMenuOpen && (
        <div
          className="absolute inset-0 z-30 flex items-end justify-center bg-black/65 p-4 backdrop-blur-sm"
          role="dialog"
          aria-label="Download quality"
          onClick={(e) => {
            // Clicking the backdrop dismisses the sheet; clicks on the panel
            // itself must not bubble into a close.
            if (e.target === e.currentTarget) setDownloadMenuOpen(false);
          }}
        >
          <div className="w-full max-w-sm animate-menu-in rounded-2xl border border-white/15 bg-black/95 p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ArrowDownToLine className="h-4 w-4 text-red-400" aria-hidden />
                <h2 className="text-sm font-semibold text-white">Download quality</h2>
              </div>
              <button
                type="button"
                onClick={() => setDownloadMenuOpen(false)}
                className="flex h-7 w-7 items-center justify-center rounded-md text-white/50 transition hover:bg-white/10 hover:text-white"
                aria-label="Close download quality"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-white/50">
              Pick the version to save to your Library. Higher quality uses more storage.
            </p>
            <div className="mt-3 max-h-52 space-y-1 overflow-y-auto">
              <button
                type="button"
                onClick={() => {
                  onDownload?.(null);
                  setDownloadMenuOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-white/90 transition hover:bg-white/10"
              >
                <span>Auto / source default</span>
                <Check className="h-3.5 w-3.5 text-red-400" aria-hidden />
              </button>
              {levels.map((level) => (
                <button
                  key={level.index}
                  type="button"
                  onClick={() => {
                    onDownload?.(level.label);
                    setDownloadMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs text-white/90 transition hover:bg-white/10"
                >
                  <span>{level.label}</span>
                  {level.index === activeLevel && <span className="text-[10px] text-white/45">Watching</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* up-next card — appears for the last 8%, never covers the controls */}
      {showUpNext && (
        <UpNextCard
          nextTitle={nextTitle}
          nextLabel={nextLabel}
          autoNext={autoNext}
          nextCountdown={nextCountdown ?? 10}
          onPlay={playNext}
          onDismiss={() => setUpNextDismissed(true)}
        />
      )}

      {/* control bar */}
      <PlayerControls
        durationSafe={durationSafe}
        progressFrac={progressFrac}
        bufferedFrac={bufferedFrac}
        scrub={scrub}
        currentTime={currentTime}
        barRef={barRef}
        onBarPointerDown={onBarPointerDown}
        onBarPointerMove={onBarPointerMove}
        onBarPointerUp={onBarPointerUp}
        onBarPointerLeave={onBarPointerLeave}
        preview={preview}
        previewTime={previewTime}
        previewFrame={previewFrame}
        playing={playing}
        controlsVisible={controlsVisible}
        togglePlay={togglePlay}
        skip={skip}
        volume={volume}
        muted={muted}
        onToggleMute={toggleMute}
        onVolumeChange={setVolumeLevel}
        captionLabels={captionLabels}
        activeCaptionIdx={activeCaptionIdx}
        autoCaptionIdx={autoCaptionIdx}
        setCaptionTrack={setCaptionTrack}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
        pipAvailable={pipAvailable}
        togglePip={togglePip}
        onDownload={onDownload && !downloadDone ? () => setDownloadMenuOpen(true) : undefined}
        downloadDone={downloadDone}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        skipIntro={skipIntro}
        skipOutro={skipOutro}
      />
    </div>
  );
}
