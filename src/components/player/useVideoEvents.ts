"use client";

// The media-element event wiring: playback state, duration/buffer tracking,
// resume-position restore and the stall-recovery ladder.
//
// It lives in its own hook because it is the largest self-contained block of
// the player: it owns exactly one effect, whose dependency list is
// `[clearStallTimer]` in the original component.

import { useEffect } from "react";

import { getResumePos, saveResumePos } from "@/lib/storage";

export interface UseVideoEventsOptions {
  videoRef: React.RefObject<HTMLVideoElement | null>;
  /** True while the user drags the seek bar — time pushes are suppressed. */
  scrubRef: React.RefObject<boolean>;
  /** Storage key of the resume slot (updated when the prop changes). */
  storageKeyRef: React.RefObject<string | undefined>;
  /** Timestamp of the last throttled resume save. */
  lastSaveRef: React.RefObject<number>;
  /** Whether the user opted into restoring the last position. */
  resumePrefRef: React.RefObject<boolean>;
  /** Guards the one-shot resume restore per source. */
  restoredRef: React.RefObject<boolean>;
  /** Position and attempt counter of the current stall. */
  stallStartRef: React.RefObject<{ pos: number; attempts: number }>;
  /** Pending stall-recovery timer, cleared on teardown. */
  stallTimerRef: React.RefObject<ReturnType<typeof setTimeout> | null>;
  /** Set while a stall recovery reload is in flight. */
  reloadingRef: React.RefObject<boolean>;
  /**
   * Restart the loader of the current source, when the source is managed by
   * hls.js. Resetting `video.src` under hls.js detaches the MediaSource and
   * leaves the player dead, so the ladder asks hls.js to reload instead.
   * Null for plain media files, where the element can be reloaded directly.
   */
  recoverRef?: React.RefObject<(() => void) | null>;
  /**
   * Make sure the HLS loader is running after a seek into a region that is
   * not buffered yet. An idle loader is why a seek can sit still until the
   * user pauses and resumes by hand.
   */
  ensureLoadRef?: React.RefObject<(() => void) | null>;
  /** Current source URL, read by the long-lived handlers. */
  srcRef: React.RefObject<string>;
  /** Last known duration, read by the long-lived handlers. */
  durationRef: React.RefObject<number>;
  onErrorRef: React.RefObject<(() => void) | undefined>;
  clearStallTimer: () => void;
  setCurrentTime: (v: number) => void;
  setDuration: (v: number) => void;
  setBufferedEnd: (v: number) => void;
  setPlaying: (v: boolean) => void;
  setControlsOn: (v: boolean) => void;
  setBuffering: (v: boolean) => void;
  setShowError: (v: boolean) => void;
  setSpeed: (v: number) => void;
  setVolume: (v: number) => void;
  setMuted: (v: boolean) => void;
  setMenuOpen: (v: boolean) => void;
}

export function useVideoEvents({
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
}: UseVideoEventsOptions) {
  /* ------- video element event wiring ------- */
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    // A seek is not a stall. The watchdog must be suspended while the player
    // jumps, then re-armed only if the new position has no data to play.
    let seekPending = false;
    // A seek to the very start can fire `seeked` while the HLS source still
    // reports enough buffered data, yet never advances the clock. Track that
    // case separately so the watchdog can nudge the loader instead of treating
    // the frozen playhead as a harmless full buffer.
    let startSeekPos: number | null = null;
    let startSeekNudged = false;
    // Media events are not a reliable stall signal: an HLS fragment can
    // starve while readyState stays at HAVE_CURRENT_DATA and no `waiting`
    // ever fires. The watcher below compares the clock instead, so a frozen
    // playhead always gets a spinner.
    let lastTickPos = v.currentTime;
    let lastAdvanceAt = Date.now();
    let watchdogStalled = false;
    // Last playhead position seen by the timeupdate handler. A playhead that
    // advances is proof of playback on its own — readyState can sit at
    // HAVE_CURRENT_DATA (2) while the clock still ticks, and a wheel left
    // over from a recovered hiccup then sits on top of live video.
    let lastPushPos = v.currentTime;

    const pushTime = () => {
      const pos = v.currentTime;
      const advanced = pos - lastPushPos > 0.01;
      if (advanced) lastPushPos = pos;
      if (!scrubRef.current) setCurrentTime(pos);
      // A moving playhead is proof that the stream is playing, whatever a
      // waiting/stalled event may have said a moment ago. Clear a spinner
      // left behind by a network hiccup that recovered without a new
      // `playing` event — otherwise the wheel sits on top of live video.
      // A frozen playhead is not proof of a stall on its own: the decoder can
      // hold exactly one frame and still be out of data, which is precisely a
      // stall — that case is covered by readyState < 3 plus the watchdog.
      if (!v.paused && !v.seeking && (advanced || v.readyState >= 3)) {
        setBuffering(false);
        watchdogStalled = false;
      }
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
      // Re-arm the watchdog from the moment playback is requested, so a
      // pause of any length cannot leave a stale "last advanced" timestamp
      // that would flag a stall on the very first tick after resuming.
      lastAdvanceAt = Date.now();
      lastTickPos = v.currentTime;
      lastPushPos = v.currentTime;
      watchdogStalled = false;
    };
    const onPause = () => {
      setPlaying(false);
      setControlsOn(true);
      // A paused player is not buffering. The wheel has to go, and the
      // recovery ladder with it — otherwise the ladder fires ten seconds
      // later, reloads the source and resumes the episode the user just
      // paused. (The wheel surviving a pause was the visible symptom: the
      // spinner stayed on a still frame forever.)
      setBuffering(false);
      clearStallTimer();
      watchdogStalled = false;
      lastAdvanceAt = Date.now();
      lastTickPos = v.currentTime;
      lastPushPos = v.currentTime;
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
    const tryRecover = () => {
      const el = videoRef.current;
      if (!el) return;
      // The user paused (or the episode changed) while the ladder was armed:
      // there is nothing to recover, and resuming playback behind their back
      // is worse than doing nothing.
      if (el.paused) {
        setBuffering(false);
        clearStallTimer();
        return;
      }
      if (Math.abs(el.currentTime - stallStartRef.current.pos) >= 0.25) {
        // Recovered on its own.
        setBuffering(false);
        clearStallTimer();
        return;
      }
      stallStartRef.current.attempts++;
      if (stallStartRef.current.attempts === 1) {
        // One clean reconnect: restart the loader and restore the position.
        // The proxy resumes dead upstream connections itself, so this is a
        // last resort for a connection that is dead end-to-end.
        const saved = el.currentTime;
        reloadingRef.current = true;
        const resume = () => {
          el.removeEventListener("playing", resume);
          el.removeEventListener("canplay", resume);
          reloadingRef.current = false;
          try {
            el.currentTime = saved;
          } catch {
            /* ignore */
          }
          void el.play().catch(() => {});
        };
        el.addEventListener("playing", resume);
        el.addEventListener("canplay", resume);
        if (recoverRef?.current) {
          // hls.js owns the element: restarting its loader is the only
          // recovery that keeps the buffer (and the MediaSource) alive.
          recoverRef.current();
        } else {
          el.src = srcRef.current || el.src;
          el.load();
        }
        setTimeout(() => {
          reloadingRef.current = false;
          el.removeEventListener("playing", resume);
          el.removeEventListener("canplay", resume);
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

    /** Show the spinner and arm the recovery ladder for a genuine stall. */
    const beginStall = () => {
      const el = videoRef.current;
      // A paused player does not need a reconnect or a spinner. The ladder
      // would fire while the user watches a still frame and hand the episode
      // to another server for no reason at all.
      if (!el || el.paused || seekPending) return;
      setBuffering(true);
      // A ladder from a `waiting` event (or the clock watcher) is already
      // running — resetting it here would postpone recovery indefinitely.
      if (stallTimerRef.current) return;
      stallStartRef.current = { pos: el.currentTime, attempts: 0 };
      stallTimerRef.current = setTimeout(tryRecover, 10000);
    };

    const onWaiting = () => beginStall();
    // `stalled` is a network event: the browser can fire it while the buffer
    // is full and playback is smooth. Showing the wheel for it was wrong.
    const onReady = () => {
      setBuffering(false);
      clearStallTimer();
      watchdogStalled = false;
      lastAdvanceAt = Date.now();
      lastTickPos = videoRef.current?.currentTime ?? 0;
      lastPushPos = videoRef.current?.currentTime ?? 0;
    };
    // `seeked` means the seek finished, NOT that the new position is buffered.
    // Treating it as ready used to cancel the watchdog at exactly the moment
    // hls.js needed time to fetch fragments — the video then sat until the
    // user paused and resumed by hand.
    const onSeeking = () => {
      seekPending = true;
      clearStallTimer();
      // A seek jumps the clock; that jump must not count as playback progress
      // when the spinner is judged on "the playhead advanced".
      lastPushPos = v.currentTime;
      lastTickPos = v.currentTime;
      lastAdvanceAt = Date.now();
      startSeekPos = v.currentTime <= 0.05 ? v.currentTime : null;
      startSeekNudged = false;
    };
    const onSeeked = () => {
      seekPending = false;
      clearStallTimer();
      lastPushPos = v.currentTime;
      const el = videoRef.current;
      if (!el || el.paused) {
        startSeekPos = null;
        onReady();
        return;
      }
      if (el.readyState >= 3) {
        // `onReady` normally clears the wheel here. A rewind to the first frame
        // is the exception: the element can report a stale full buffer while
        // hls.js has nothing to play at zero, so nudge the loader immediately.
        // The watchdog remains as a fallback if the playhead still never moves.
        if (startSeekPos !== null && !startSeekNudged) {
          startSeekNudged = true;
          ensureLoadRef?.current?.();
        }
        onReady();
        return;
      }
      // Still loading the fragments at the new position: keep the spinner up,
      // arm the stall ladder, and nudge hls.js to start loading if it stopped.
      onWaiting();
      ensureLoadRef?.current?.();
    };
    const onRate = () => setSpeed(v.playbackRate);
    const onVol = () => {
      setVolume(v.volume);
      setMuted(v.muted);
    };
    const onPipEnter = () => setMenuOpen(false);

    v.addEventListener("timeupdate", pushTime);
    v.addEventListener("seeked", pushTime);
    v.addEventListener("seeking", onSeeking);
    v.addEventListener("seeked", onSeeked);
    v.addEventListener("loadedmetadata", onLoadedMetaRestore);
    v.addEventListener("durationchange", pushDur);
    v.addEventListener("loadedmetadata", pushDur);
    v.addEventListener("progress", pushBuffered);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("waiting", onWaiting);
    v.addEventListener("playing", onReady);
    v.addEventListener("canplay", onReady);
    v.addEventListener("ratechange", onRate);
    v.addEventListener("volumechange", onVol);
    v.addEventListener("enterpictureinpicture", onPipEnter);

    // Post-frame so mount-time pushes are not synchronous setStates in the
    // effect body.
    const raf = requestAnimationFrame(() => {
      pushDur();
      pushBuffered();
    });

    // `waiting` does not cover every stall. A fragment can time out while the
    // element still reports HAVE_CURRENT_DATA — the clock is frozen but no
    // media event arrives. Watching the playhead closes that gap.
    const watchdog = setInterval(() => {
      const el = videoRef.current;
      if (!el || el.paused || el.seeking || seekPending) return;
      const now = Date.now();
      const moving = Math.abs(el.currentTime - lastTickPos) >= 0.05;
      if (moving) {
        startSeekPos = null;
        startSeekNudged = false;
      }
      // A seek to the first frame can leave hls.js with a stale buffer and a
      // playhead that never starts. The ordinary stall ladder ignores a frozen
      // clock while readyState is 3+, so nudge the loader once here and let the
      // stream restart from the first fragment.
      if (
        startSeekPos !== null &&
        !startSeekNudged &&
        !moving &&
        Math.abs(el.currentTime - startSeekPos) < 0.05 &&
        now - lastAdvanceAt >= 1200
      ) {
        startSeekNudged = true;
        ensureLoadRef?.current?.();
        void el.play().catch(() => {});
      }
      // HAVE_FUTURE_DATA or better means the decoder has something to play,
      // so a still clock is harmless there. Only a data-starved element that
      // has stopped advancing counts as a stall.
      if (moving || el.readyState >= 3) {
        lastTickPos = el.currentTime;
        lastAdvanceAt = now;
        if (watchdogStalled) {
          watchdogStalled = false;
          setBuffering(false);
          clearStallTimer();
        }
        return;
      }
      if (!watchdogStalled && now - lastAdvanceAt >= 1500) {
        watchdogStalled = true;
        beginStall();
      }
    }, 500);

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(watchdog);
      clearStallTimer();
      v.removeEventListener("timeupdate", pushTime);
      v.removeEventListener("seeked", pushTime);
      v.removeEventListener("seeking", onSeeking);
      v.removeEventListener("seeked", onSeeked);
      v.removeEventListener("loadedmetadata", onLoadedMetaRestore);
      v.removeEventListener("durationchange", pushDur);
      v.removeEventListener("loadedmetadata", pushDur);
      v.removeEventListener("progress", pushBuffered);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("waiting", onWaiting);
      v.removeEventListener("playing", onReady);
      v.removeEventListener("canplay", onReady);
      v.removeEventListener("ratechange", onRate);
      v.removeEventListener("volumechange", onVol);
      v.removeEventListener("enterpictureinpicture", onPipEnter);
    };
    // Every input above is a stable ref or a state setter, so the effect is
    // intentionally mounted once per video element — the dependency list is
    // unchanged from the original component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearStallTimer]);
}
