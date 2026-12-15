// The stall ladder: what happens when playback stops for a long time.
//
// Regression guard for "it switched providers even though it was playing
// properly": the recovery step must not reset `video.src` while hls.js owns
// the element — that detaches the MediaSource, leaves the player dead and
// ends in a pointless switch to another server.

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useVideoEvents } from "./useVideoEvents";

beforeAll(() => {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => {};
  HTMLMediaElement.prototype.load = () => {};
});

function setup(options: { paused?: boolean; readyState?: number } = {}) {
  const video = document.createElement("video");
  video.src = "https://stream.test/master.m3u8";
  // jsdom never plays anything, so the paused flag is set by hand.
  Object.defineProperty(video, "paused", { value: options.paused ?? false, configurable: true });
  Object.defineProperty(video, "readyState", { value: options.readyState ?? 4, configurable: true });
  document.body.appendChild(video);

  const onError = vi.fn();
  const recover = vi.fn();
  const ensureLoad = vi.fn();
  const setBuffering = vi.fn();
  const videoRef = { current: video } as React.RefObject<HTMLVideoElement | null>;
  const stallStartRef = { current: { pos: 0, attempts: 0 } };
  const stallTimerRef = { current: null as ReturnType<typeof setTimeout> | null };
  const reloadingRef = { current: false };

  renderHook(() =>
    useVideoEvents({
      videoRef,
      scrubRef: { current: false },
      storageKeyRef: { current: undefined },
      lastSaveRef: { current: 0 },
      resumePrefRef: { current: false },
      restoredRef: { current: false },
      stallStartRef,
      stallTimerRef,
      reloadingRef,
      recoverRef: { current: recover },
      ensureLoadRef: { current: ensureLoad },
      srcRef: { current: "https://stream.test/master.m3u8" },
      durationRef: { current: 0 },
      onErrorRef: { current: onError },
      clearStallTimer: () => {
        if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      },
      setCurrentTime: vi.fn(),
      setDuration: vi.fn(),
      setBufferedEnd: vi.fn(),
      setPlaying: vi.fn(),
      setControlsOn: vi.fn(),
      setBuffering,
      setShowError: vi.fn(),
      setSpeed: vi.fn(),
      setVolume: vi.fn(),
      setMuted: vi.fn(),
      setMenuOpen: vi.fn(),
    }),
  );

  return { video, onError, recover, ensureLoad, setBuffering, stallTimerRef, reloadingRef };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("useVideoEvents stall recovery", () => {
  it("restarts the loader instead of resetting the element", () => {
    const { video, recover, onError } = setup();

    act(() => {
      video.dispatchEvent(new Event("waiting"));
      vi.advanceTimersByTime(10000);
    });

    expect(recover).toHaveBeenCalledTimes(1);
    // The element still points at the same source — resetting it would kill
    // the hls.js session.
    expect(video.getAttribute("src")).toBe("https://stream.test/master.m3u8");
    expect(onError).not.toHaveBeenCalled();
  });

  it("escalates to a failover when the source stays dead", () => {
    const { video, recover, onError } = setup();

    act(() => {
      video.dispatchEvent(new Event("waiting"));
      vi.advanceTimersByTime(10000);
    });
    expect(recover).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("does not escalate when playback recovered on its own", () => {
    const { video, onError } = setup();

    act(() => {
      video.dispatchEvent(new Event("waiting"));
      vi.advanceTimersByTime(10000);
    });
    // The stream moved on while the timer was running.
    Object.defineProperty(video, "currentTime", { value: 12, configurable: true });
    act(() => {
      video.dispatchEvent(new Event("playing"));
      vi.advanceTimersByTime(20000);
    });

    expect(onError).not.toHaveBeenCalled();
  });

  it("leaves a paused player alone", () => {
    const { video, recover, onError } = setup({ paused: true });

    act(() => {
      video.dispatchEvent(new Event("waiting"));
      vi.advanceTimersByTime(30000);
    });

    expect(recover).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});

describe("seek recovery", () => {
  it("arms recovery when a seek lands before the new position is buffered", () => {
    const { video, recover, ensureLoad, setBuffering, stallTimerRef } = setup({ readyState: 1 });

    act(() => {
      video.dispatchEvent(new Event("seeking"));
      video.dispatchEvent(new Event("seeked"));
    });

    expect(setBuffering).toHaveBeenCalledWith(true);
    expect(ensureLoad).toHaveBeenCalledTimes(1);
    expect(stallTimerRef.current).not.toBeNull();

    act(() => {
      vi.advanceTimersByTime(10000);
    });
    expect(recover).toHaveBeenCalledTimes(1);
  });

  it("does not treat a seek into buffered data as a stall", () => {
    const { video, recover, ensureLoad, stallTimerRef } = setup({ readyState: 4 });
    Object.defineProperty(video, "currentTime", { value: 12, configurable: true });

    act(() => {
      video.dispatchEvent(new Event("seeking"));
      video.dispatchEvent(new Event("seeked"));
      vi.advanceTimersByTime(30000);
    });

    expect(stallTimerRef.current).toBeNull();
    expect(ensureLoad).not.toHaveBeenCalled();
    expect(recover).not.toHaveBeenCalled();
  });

  it("nudges hls.js once when an early rewind freezes on the first frame", () => {
    const { video, ensureLoad, recover, stallTimerRef } = setup({ readyState: 4 });
    Object.defineProperty(video, "currentTime", { value: 0.05, configurable: true });

    act(() => {
      video.dispatchEvent(new Event("seeking"));
      video.dispatchEvent(new Event("seeked"));
      vi.advanceTimersByTime(3000);
    });

    expect(ensureLoad).toHaveBeenCalledTimes(1);
    // A full-buffer playhead that is still frozen gets one clean restart, not
    // a provider failover.
    expect(recover).not.toHaveBeenCalled();
    expect(stallTimerRef.current).toBeNull();
  });

  it("ignores a waiting fired mid-seek and decides on seeked instead", () => {
    const { video, recover, stallTimerRef } = setup({ readyState: 1 });

    act(() => {
      video.dispatchEvent(new Event("seeking"));
      video.dispatchEvent(new Event("waiting"));
    });
    expect(stallTimerRef.current).toBeNull();
    expect(recover).not.toHaveBeenCalled();

    act(() => {
      video.dispatchEvent(new Event("seeked"));
    });
    expect(stallTimerRef.current).not.toBeNull();
  });
});

describe("clock watcher", () => {
  it("shows the wheel when the clock freezes without a waiting event", () => {
    // A starved HLS fragment can leave readyState at HAVE_CURRENT_DATA while
    // the browser never fires `waiting` — the only evidence is a dead clock.
    const { setBuffering, stallTimerRef } = setup({ readyState: 2 });

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(setBuffering).toHaveBeenCalledWith(true);
    expect(stallTimerRef.current).not.toBeNull();
  });

  it("clears the wheel and the ladder once the clock moves again", () => {
    const { video, setBuffering, stallTimerRef } = setup({ readyState: 2 });

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(setBuffering).toHaveBeenCalledWith(true);

    Object.defineProperty(video, "currentTime", { value: 5, configurable: true });
    Object.defineProperty(video, "readyState", { value: 4, configurable: true });
    act(() => {
      vi.advanceTimersByTime(600);
    });

    expect(setBuffering).toHaveBeenLastCalledWith(false);
    expect(stallTimerRef.current).toBeNull();
  });

  it("leaves a healthy player with a full buffer alone", () => {
    const { setBuffering, stallTimerRef } = setup({ readyState: 4 });

    act(() => {
      vi.advanceTimersByTime(10000);
    });

    expect(setBuffering).not.toHaveBeenCalledWith(true);
    expect(stallTimerRef.current).toBeNull();
  });

  it("clears the wheel while the clock advances, even on a low readyState", () => {
    // readyState can sit at HAVE_CURRENT_DATA (2) while the clock still
    // ticks — a wheel left over from an earlier hiccup then sits on top of
    // live video.
    const { video, setBuffering } = setup({ readyState: 2 });

    Object.defineProperty(video, "currentTime", { value: 5, configurable: true });
    act(() => {
      video.dispatchEvent(new Event("timeupdate"));
    });

    expect(setBuffering).toHaveBeenLastCalledWith(false);
  });
});

describe("pause handling", () => {
  it("takes the wheel down when the user pauses", () => {
    const { video, setBuffering, stallTimerRef } = setup({ readyState: 2 });

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(setBuffering).toHaveBeenCalledWith(true);

    Object.defineProperty(video, "paused", { value: true, configurable: true });
    act(() => {
      video.dispatchEvent(new Event("pause"));
    });

    expect(setBuffering).toHaveBeenLastCalledWith(false);
    expect(stallTimerRef.current).toBeNull();
  });

  it("does not resume the episode behind the user's back", () => {
    // The recovery ladder used to fire ten seconds after a pause, reload the
    // source and call play() — un-pausing an episode the user had stopped.
    const { video, recover, onError } = setup({ readyState: 2 });

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    Object.defineProperty(video, "paused", { value: true, configurable: true });
    act(() => {
      video.dispatchEvent(new Event("pause"));
      vi.advanceTimersByTime(30000);
    });

    expect(recover).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});
