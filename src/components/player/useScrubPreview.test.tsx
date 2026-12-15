// The hover thumbnail must follow the pointer, even before metadata arrives.
/* eslint-disable react-hooks/globals, react-hooks/refs -- the harness exposes
   the hook so the test can drive it directly. */

import { act, render } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useScrubPreview } from "./useScrubPreview";

beforeAll(() => {
  HTMLMediaElement.prototype.load = () => {};
  HTMLMediaElement.prototype.pause = () => {};
  HTMLCanvasElement.prototype.getContext = (() => ({
    drawImage: () => {},
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.toDataURL = () => "data:image/jpeg;base64,stub";
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

let hook: ReturnType<typeof useScrubPreview>;

function Harness() {
  hook = useScrubPreview("https://stream.test/video.mp4");
  return <video ref={hook.previewVideoRef} muted />;
}

function setup() {
  const { container } = render(<Harness />);
  return container.querySelector("video")!;
}

/** Give jsdom enough of a media element for the background strip to be built. */
function withStrip(video: HTMLVideoElement, duration = 100) {
  const seeks: number[] = [];
  Object.defineProperty(video, "duration", { value: duration, configurable: true });
  Object.defineProperty(video, "videoWidth", { value: 168, configurable: true });
  Object.defineProperty(video, "videoHeight", { value: 94, configurable: true });
  let pos = 0;
  Object.defineProperty(video, "currentTime", {
    get: () => pos,
    set: (v: number) => {
      pos = v;
      seeks.push(v);
      queueMicrotask(() => video.dispatchEvent(new Event("seeked")));
    },
    configurable: true,
  });
  return seeks;
}

async function buildStrip(video: HTMLVideoElement) {
  await act(async () => {
    video.dispatchEvent(new Event("loadedmetadata"));
    await vi.advanceTimersByTimeAsync(5000);
  });
}

describe("useScrubPreview", () => {
  it("seeks to the hovered time before the preview has loaded its metadata", () => {
    const video = setup();
    // jsdom reports NaN for duration, which is the state during the first
    // hover of a fresh HLS preview.
    expect(Number.isFinite(video.duration)).toBe(false);

    act(() => {
      hook.seekPreview(10);
      vi.advanceTimersByTime(100);
    });

    expect(video.currentTime).toBe(10);
  });

  it("replays a hover that landed before metadata on loadedmetadata", () => {
    const video = setup();

    act(() => {
      hook.seekPreview(12);
      video.dispatchEvent(new Event("loadedmetadata"));
    });

    expect(video.currentTime).toBe(12);
  });

  it("cancels a pending seek when the pointer leaves the bar", () => {
    const video = setup();

    act(() => {
      hook.seekPreview(10);
      hook.clearPreview();
      vi.advanceTimersByTime(200);
    });

    expect(video.currentTime).toBe(0);
  });

  it("builds the thumbnail strip once at load, without any hover", async () => {
    const video = setup();
    const seeks = withStrip(video);

    await buildStrip(video);

    expect(seeks.length).toBeGreaterThanOrEqual(40);
    expect(seeks[0]).toBeCloseTo(1.25, 1); // (0.5 / 40) * 100
    expect(seeks[39]).toBeCloseTo(98.75, 1);
  });

  it("serves hover frames from the strip without seeking the decoder again", async () => {
    const video = setup();
    const seeks = withStrip(video);
    await buildStrip(video);

    const before = seeks.length;
    act(() => {
      hook.seekPreview(50);
      hook.seekPreview(75);
    });

    expect(seeks.length).toBe(before);
    expect(hook.previewFrame).toBe("data:image/jpeg;base64,stub");
  });
});
