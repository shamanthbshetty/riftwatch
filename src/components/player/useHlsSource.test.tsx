// The hls.js recovery ladder decides when a source is abandoned.
//
// Regression guard for "it switched providers even though it was playing
// properly": the recovery budget has to cover CONSECUTIVE failures only. A
// stream that proves itself again (a fragment lands) must get a fresh budget,
// otherwise a long episode on a flaky CDN walks into the failover and hops to
// another server while it was playing fine.

import { act, renderHook } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const hlsMock = vi.hoisted(() => {
  const instances: FakeHls[] = [];

  class FakeHls {
    static isSupported = () => true;
    static Events = {
      ERROR: "hlsError",
      MANIFEST_PARSED: "manifestParsed",
      LEVEL_SWITCHED: "levelSwitched",
      FRAG_BUFFERED: "fragBuffered",
      AUDIO_TRACKS_UPDATED: "audioTracksUpdated",
    };
    static ErrorTypes = {
      NETWORK_ERROR: "networkError",
      MEDIA_ERROR: "mediaError",
    };
    levels: unknown[] = [];
    audioTracks: unknown[] = [];
    subtitleDisplay = false;
    audioTrack = -1;
    currentLevel = -1;
    handlers = new Map<string, ((event: string, data?: unknown) => void)[]>();
    startLoad = vi.fn();
    recoverMediaError = vi.fn();
    destroy = vi.fn();
    loadSource = vi.fn();
    attachMedia = vi.fn();

    constructor() {
      instances.push(this);
    }

    on(event: string, cb: (event: string, data?: unknown) => void) {
      const list = this.handlers.get(event) ?? [];
      list.push(cb);
      this.handlers.set(event, list);
    }

    emit(event: string, data?: unknown) {
      (this.handlers.get(event) ?? []).forEach((cb) => cb(event, data));
    }
  }

  return { FakeHls, instances };
});

vi.mock("hls.js", () => ({ default: hlsMock.FakeHls }));

import { useHlsSource } from "./useHlsSource";

const SRC = "https://stream.test/master.m3u8";

function setup() {
  const video = document.createElement("video");
  // jsdom has no media stack: pretend the element is playing so the fatal
  // handler takes the recovery branch instead of the "no frame yet" branch.
  Object.defineProperty(video, "readyState", { value: 4, configurable: true });
  document.body.appendChild(video);

  const onError = vi.fn();
  const videoRef = { current: video } as React.RefObject<HTMLVideoElement | null>;
  const hook = renderHook(() =>
    useHlsSource({
      videoRef,
      src: SRC,
      subtitlesKey: "",
      subtitlesRef: { current: [] } as React.RefObject<{ label: string; url: string; srclang?: string }[] | undefined>,
      onEndedRef: { current: undefined },
      onErrorRef: { current: onError },
      onFirstPlayRef: { current: undefined },
      reloadingRef: { current: false },
      setBuffering: vi.fn(),
      setShowError: vi.fn(),
      setScrub: vi.fn(),
      setPreview: vi.fn(),
      setMutedByAutoplay: vi.fn(),
    }),
  );
  return { hook, video, onError };
}

/** The hls.js instance is created inside an async effect. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeAll(() => {
  // jsdom has no media stack — stub the element methods the player calls.
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => {};
  HTMLMediaElement.prototype.load = () => {};
});

beforeEach(() => {
  hlsMock.instances.length = 0;
});

describe("useHlsSource recovery", () => {
  it("recovers a fatal network error in place", async () => {
    const { onError } = setup();
    await flush();
    const hls = hlsMock.instances[0];

    act(() => {
      hls.emit(hlsMock.FakeHls.Events.ERROR, {
        fatal: true,
        type: hlsMock.FakeHls.ErrorTypes.NETWORK_ERROR,
        details: "fragLoadError",
      });
    });

    expect(hls.startLoad).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it("keeps a healthy stream after unrelated blips", async () => {
    const { onError } = setup();
    await flush();
    const hls = hlsMock.instances[0];

    // Three fatal network errors, each followed by a fragment that lands.
    // Every one of them recovered, so the stream is still the same server.
    for (let i = 0; i < 3; i++) {
      act(() => {
        hls.emit(hlsMock.FakeHls.Events.ERROR, {
          fatal: true,
          type: hlsMock.FakeHls.ErrorTypes.NETWORK_ERROR,
          details: "fragLoadError",
        });
      });
      act(() => {
        hls.emit(hlsMock.FakeHls.Events.FRAG_BUFFERED, {});
      });
    }

    expect(onError).not.toHaveBeenCalled();
    expect(hls.startLoad).toHaveBeenCalledTimes(3);
  });

  it("fails over when the errors keep coming", async () => {
    const { onError } = setup();
    await flush();
    const hls = hlsMock.instances[0];

    for (let i = 0; i < 4; i++) {
      act(() => {
        hls.emit(hlsMock.FakeHls.Events.ERROR, {
          fatal: true,
          type: hlsMock.FakeHls.ErrorTypes.NETWORK_ERROR,
          details: "fragLoadError",
        });
      });
    }

    expect(onError).toHaveBeenCalledTimes(1);
    expect(hls.destroy).toHaveBeenCalled();
  });

  it("recovers media errors in place and fails over when they persist", async () => {
    const { onError } = setup();
    await flush();
    const hls = hlsMock.instances[0];

    for (let i = 0; i < 2; i++) {
      act(() => {
        hls.emit(hlsMock.FakeHls.Events.ERROR, {
          fatal: true,
          type: hlsMock.FakeHls.ErrorTypes.MEDIA_ERROR,
          details: "bufferAppendError",
        });
      });
    }
    expect(hls.recoverMediaError).toHaveBeenCalledTimes(2);
    expect(onError).not.toHaveBeenCalled();

    act(() => {
      hls.emit(hlsMock.FakeHls.Events.ERROR, {
        fatal: true,
        type: hlsMock.FakeHls.ErrorTypes.MEDIA_ERROR,
        details: "bufferAppendError",
      });
    });
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("exposes a loader restart for the stall ladder", async () => {
    const { hook } = setup();
    await flush();
    const hls = hlsMock.instances[0];

    expect(typeof hook.result.current.recoverRef.current).toBe("function");
    act(() => {
      hook.result.current.recoverRef.current?.();
    });
    expect(hls.startLoad).toHaveBeenCalledTimes(1);
  });

  it("recovers in place when a seek drops the ready state", async () => {
    const { video, onError } = setup();
    await flush();
    const hls = hlsMock.instances[0];

    // A seek or a quality switch can drop readyState below 2 while the
    // episode is playing — that must not be mistaken for "never started".
    Object.defineProperty(video, "readyState", { value: 1, configurable: true });
    act(() => {
      video.dispatchEvent(new Event("playing"));
    });
    act(() => {
      hls.emit(hlsMock.FakeHls.Events.ERROR, {
        fatal: true,
        type: hlsMock.FakeHls.ErrorTypes.NETWORK_ERROR,
        details: "fragLoadError",
      });
    });

    expect(hls.startLoad).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it("fails over immediately when the stream never produced a frame", async () => {
    const { video, onError } = setup();
    await flush();
    const hls = hlsMock.instances[0];

    Object.defineProperty(video, "readyState", { value: 0, configurable: true });
    act(() => {
      hls.emit(hlsMock.FakeHls.Events.ERROR, {
        fatal: true,
        type: hlsMock.FakeHls.ErrorTypes.NETWORK_ERROR,
        details: "manifestLoadError",
      });
    });

    expect(hls.startLoad).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledTimes(1);
  });
});
