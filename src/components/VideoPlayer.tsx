"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { VolumeX } from "lucide-react";

import { getResumePos, saveResumePos } from "@/lib/storage";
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
import { useScrubPreview } from "./player/useScrubPreview";

export default function VideoPlayer({
  src,
  subtitles,
  onEnded,
  onError,
  onFirstPlay,
  skipIntro,
  skipOutro,
  autoSkip,
  subtitlesDefaultOff,
  audioTrack,
  storageKey,
  nextLabel,
  onNext,
  onPrevious,
  onDownload,
  nextTitle,
  autoAdvance = false,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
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
  const [upNextDismissed, setUpNextDismissed] = useState(false);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);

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
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [menuOpen, setMenuOpen] = useState(false);
  const [controlsOn, setControlsOn] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pipAvailable] = useState(
    () => typeof document !== "undefined" && "pictureInPictureEnabled" in document && document.pictureInPictureEnabled,
  );
  const [scrub, setScrub] = useState<number | null>(null); // 0..1 while dragging
  const [mutedByAutoplay, setMutedByAutoplay] = useState(false);
  const [showError, setShowError] = useState(false);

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

  /* ------- scrub thumbnail pipeline ------- */
  const { preview, setPreview, previewFrame, previewVideoRef, seekPreview, clearPreview } = useScrubPreview(src);

  /* ------- caption track state ------- */
  const { captionChoice, setCaptionTrack, cueText, captionOffset, setCaptionOffset } = useCaptionSync({
    videoRef,
    subtitles,
    subtitlesKey,
    autoCaptionIdx,
    defaultOff: !!subtitlesDefaultOff,
  });

  /* ------- main media effect: decode pipeline + custom hls config ------- */
  const { levels, levelPicked, activeLevel, pickLevel } = useHlsSource({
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
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const pushTime = () => {
      if (!scrubRef.current) setCurrentTime(v.currentTime);
      // Throttled resume-position save (every 5s) so a refresh/crash mid-episode
      // still lets "Continue Watching" reopen at the right spot.
      const key = storageKeyRef.current;
      if (key) {
        const now = Date.now();
        if (now - lastSaveRef.current >= 5000) {
          lastSaveRef.current = now;
          saveResumePos(key, v.currentTime, v.duration);
        }
      }
    };
    const pushDur = () => {
      if (Number.isFinite(v.duration)) {
        setDuration(v.duration);
        durationRef.current = v.duration;
      }
    };
    const pushBuffered = () => {
      if (!Number.isFinite(v.duration) || v.duration <= 0) return;
      for (let i = v.buffered.length - 1; i >= 0; i--) {
        if (v.buffered.start(i) <= v.currentTime) {
          setBufferedEnd(v.buffered.end(i));
          return;
        }
      }
    };
    const onPlay = () => {
      setPlaying(true);
    };
    const onPause = () => {
      setPlaying(false);
      setControlsOn(true);
      const key = storageKeyRef.current;
      if (key) saveResumePos(key, v.currentTime, v.duration);
    };
    // Restore the saved position once per source, the first time metadata
    // becomes available. Reset on src change so each episode seeks to its own
    // saved spot.
    const onLoadedMetaRestore = () => {
      if (restoredRef.current) return;
      const key = storageKeyRef.current;
      if (!key || !resumePrefRef.current) {
        restoredRef.current = true;
        return;
      }
      const saved = getResumePos(key);
      // Don't resume inside the last 30s — the credits would roll immediately.
      const end = (v.duration || Infinity) - 30;
      if (saved > 10 && Number.isFinite(saved) && saved < end) {
        try {
          v.currentTime = saved;
        } catch {
          /* ignore */
        }
      }
      restoredRef.current = true;
    };
    const onWaiting = () => {
      setBuffering(true);
      clearStallTimer();
      const v0 = videoRef.current;
      if (!v0) return;
      stallStartRef.current = { pos: v0.currentTime, attempts: 0 };
      const tryRecover = () => {
        const el = videoRef.current;
        if (!el) return;
        if (Math.abs(el.currentTime - stallStartRef.current.pos) >= 0.25) {
          // Recovered on its own.
          setBuffering(false);
          clearStallTimer();
          return;
        }
        stallStartRef.current.attempts++;
        if (stallStartRef.current.attempts === 1) {
          // One clean reconnect: reload the source and restore the position.
          // The proxy resumes dead upstream connections itself, so this is a
          // last resort for a connection that is dead end-to-end.
          const saved = el.currentTime;
          reloadingRef.current = true;
          el.src = srcRef.current || el.src;
          el.load();
          const onCanPlay = () => {
            el.removeEventListener("canplay", onCanPlay);
            reloadingRef.current = false;
            try {
              el.currentTime = saved;
            } catch {
              /* ignore */
            }
            void el.play().catch(() => {});
          };
          el.addEventListener("canplay", onCanPlay);
          setTimeout(() => {
            reloadingRef.current = false;
          }, 10000);
          stallTimerRef.current = setTimeout(tryRecover, 8000);
        } else {
          // Still stuck — escalate to source failover so the watch page can
          // hop to another server or re-fetch the stream.
          clearStallTimer();
          setShowError(true);
          setBuffering(false);
          onErrorRef.current?.();
        }
      };
      stallTimerRef.current = setTimeout(tryRecover, 10000);
    };
    const onStalled = () => onWaiting();
    const onReady = () => {
      setBuffering(false);
      clearStallTimer();
    };
    const onRate = () => setSpeed(v.playbackRate);
    const onVol = () => {
      setVolume(v.volume);
      setMuted(v.muted);
    };
    const onPipEnter = () => setMenuOpen(false);

    v.addEventListener("timeupdate", pushTime);
    v.addEventListener("seeked", pushTime);
    v.addEventListener("loadedmetadata", onLoadedMetaRestore);
    v.addEventListener("durationchange", pushDur);
    v.addEventListener("loadedmetadata", pushDur);
    v.addEventListener("progress", pushBuffered);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("waiting", onWaiting);
    v.addEventListener("stalled", onStalled);
    v.addEventListener("playing", onReady);
    v.addEventListener("canplay", onReady);
    v.addEventListener("seeked", onReady);
    v.addEventListener("ratechange", onRate);
    v.addEventListener("volumechange", onVol);
    v.addEventListener("enterpictureinpicture", onPipEnter);

    // Post-frame so mount-time pushes are not synchronous setStates in the
    // effect body.
    const raf = requestAnimationFrame(() => {
      pushDur();
      pushBuffered();
    });

    return () => {
      cancelAnimationFrame(raf);
      clearStallTimer();
      v.removeEventListener("timeupdate", pushTime);
      v.removeEventListener("seeked", pushTime);
      v.removeEventListener("loadedmetadata", onLoadedMetaRestore);
      v.removeEventListener("durationchange", pushDur);
      v.removeEventListener("loadedmetadata", pushDur);
      v.removeEventListener("progress", pushBuffered);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("waiting", onWaiting);
      v.removeEventListener("stalled", onStalled);
      v.removeEventListener("playing", onReady);
      v.removeEventListener("canplay", onReady);
      v.removeEventListener("seeked", onReady);
      v.removeEventListener("ratechange", onRate);
      v.removeEventListener("volumechange", onVol);
      v.removeEventListener("enterpictureinpicture", onPipEnter);
    };
  }, [clearStallTimer]);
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
    if (v) v.muted = !v.muted;
    setMutedByAutoplay(false);
  }, []);

  const setVolumeLevel = useCallback((value: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = value;
    v.muted = value === 0;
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
    v.currentTime = Math.min(Math.max(0, t), d > 0 ? d - 0.05 : Number.MAX_SAFE_INTEGER);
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
    if (v) v.playbackRate = r;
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      )
        return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const v = videoRef.current;
      const key = e.key.toLowerCase();
      if (!v) return;

      switch (key) {
        case " ":
        case "k":
          e.preventDefault();
          togglePlay();
          break;
        case "arrowleft":
          e.preventDefault();
          skip(-5);
          break;
        case "arrowright":
          e.preventDefault();
          skip(5);
          break;
        case "j":
          skip(-10);
          break;
        case "l":
          skip(10);
          break;
        case "arrowup":
          e.preventDefault();
          v.volume = Math.min(1, v.volume + 0.1);
          v.muted = false;
          break;
        case "arrowdown":
          e.preventDefault();
          v.volume = Math.max(0, v.volume - 0.1);
          break;
        case "m": {
          v.muted = !v.muted;
          break;
        }
        case "f":
          void toggleFullscreen();
          break;
        case "n":
          onNext?.();
          break;
        case "p":
          onPrevious?.();
          break;
        case "escape": {
          if (menuOpenRef.current) setMenuOpen(false);
          break;
        }
        default:
          if (/^[0-9]$/.test(key)) {
            const d = durationRef.current;
            if (d > 0) seekTo((d * Number(key)) / 10);
          }
          break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, skip, seekTo, toggleFullscreen, onNext, onPrevious]);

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

  /* ------- up-next card (last 8% of the episode) ------- */
  const nearEnd = durationSafe > 0 && currentTime / durationSafe >= 0.92;
  const showUpNext = !!onNext && nearEnd && !upNextDismissed;
  const autoNext = !!onEnded && autoAdvance;

  useEffect(() => {
    if (!showUpNext || !autoNext) return;
    let left = 10;
    const id = setInterval(() => {
      left -= 1;
      setNextCountdown(left);
      if (left <= 0) {
        clearInterval(id);
        onNextRef.current?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [showUpNext, autoNext]);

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
        playsInline
        // Subtitle <track> files come from the sidecar on a different origin
        // than the webview. Without an explicit CORS mode Chromium refuses to
        // load them ("Unsafe attempt to load URL ...").
        crossOrigin="anonymous"
        preload="auto"
        onClick={handleSurfaceClick}
        onDoubleClick={() => void toggleFullscreen()}
      />

      {/* buffering spinner */}
      {buffering && !showError && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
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

      {/* up-next card — appears for the last 8%, never covers the controls */}
      {showUpNext && (
        <UpNextCard
          nextTitle={nextTitle}
          nextLabel={nextLabel}
          autoNext={autoNext}
          nextCountdown={nextCountdown}
          onPlay={() => onNextRef.current?.()}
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
        onDownload={onDownload}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        skipIntro={skipIntro}
        skipOutro={skipOutro}
      />
    </div>
  );
}
