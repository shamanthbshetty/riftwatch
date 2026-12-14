// The hover thumbnail must follow the pointer, even before metadata arrives.
/* eslint-disable react-hooks/globals, react-hooks/refs -- the harness exposes
   the hook so the test can drive it directly. */

import { act, render } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { useScrubPreview } from "./useScrubPreview";

beforeAll(() => {
  HTMLMediaElement.prototype.load = () => {};
  HTMLMediaElement.prototype.pause = () => {};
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
});
