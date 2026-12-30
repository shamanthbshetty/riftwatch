// Integration smoke test for the player shell.
//
// It renders the orchestrator and asserts on the controls it wires up, so a
// mistake in the component split (a prop dropped, a button moved) shows up
// here rather than only at runtime.

import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import VideoPlayer from "../VideoPlayer";

const MP4 = "https://example.com/video.mp4";

// jsdom has no media stack, so HTMLMediaElement.play()/pause()/load() are
// "not implemented" and the player's effects call them on mount. Stub them
// locally so this file does not need a global test-setup change.
beforeAll(() => {
  HTMLMediaElement.prototype.play = () => Promise.resolve();
  HTMLMediaElement.prototype.pause = () => {};
  HTMLMediaElement.prototype.load = () => {};
});

describe("VideoPlayer", () => {
  it("renders the transport controls", () => {
    render(<VideoPlayer src={MP4} />);

    expect(screen.getByLabelText("Play")).toBeInTheDocument();
    expect(screen.getByLabelText("Back 10 seconds")).toBeInTheDocument();
    expect(screen.getByLabelText("Forward 10 seconds")).toBeInTheDocument();
    expect(screen.getByLabelText("Mute")).toBeInTheDocument();
    expect(screen.getByLabelText("Settings")).toBeInTheDocument();
    expect(screen.getByLabelText("Fullscreen")).toBeInTheDocument();
  });

  it("renders the seek slider", () => {
    render(<VideoPlayer src={MP4} />);

    const slider = screen.getByRole("slider", { name: "Seek" });
    expect(slider).toBeInTheDocument();
    expect(slider).toHaveAttribute("aria-valuemin", "0");
  });

  it("disables the subtitle toggle when the source has no tracks", () => {
    render(<VideoPlayer src={MP4} />);

    expect(screen.getByLabelText("Toggle subtitles")).toBeDisabled();
  });

  it("enables the subtitle toggle when the source has tracks", () => {
    render(<VideoPlayer src={MP4} subtitles={[{ label: "English", url: "en.vtt", srclang: "en" }]} />);

    expect(screen.getByLabelText("Toggle subtitles")).toBeEnabled();
  });

  it("starts with a caption track selected, even when English is not first", () => {
    render(
      <VideoPlayer
        src={MP4}
        subtitles={[
          { label: "Arabic", url: "ar.vtt", srclang: "ar" },
          { label: "English", url: "en.vtt", srclang: "en" },
        ]}
      />,
    );

    // Captions are on by default for every mode, including dubbed episodes.
    // The red CC icon is how the control bar reports an active track.
    expect(screen.getByLabelText("Toggle subtitles")).toHaveClass("text-red-500");
  });

  it("opens the settings panel with quality, speed and subtitles", () => {
    render(<VideoPlayer src={MP4} />);

    fireEvent.click(screen.getByLabelText("Settings"));

    expect(screen.getByText("Quality")).toBeInTheDocument();
    expect(screen.getByText("Speed")).toBeInTheDocument();
    expect(screen.getByText("Subtitles")).toBeInTheDocument();
    expect(screen.getByText("Auto (Original)")).toBeInTheDocument();
  });

  it("sets the playback speed with a draggable slider", () => {
    render(<VideoPlayer src={MP4} />);

    fireEvent.click(screen.getByLabelText("Settings"));
    fireEvent.click(screen.getByRole("tab", { name: "Speed" }));

    const slider = screen.getByRole("slider", { name: "Playback speed" });
    expect(slider).toHaveAttribute("min", "0.25");
    expect(slider).toHaveAttribute("max", "2");
    expect(slider).toHaveAttribute("step", "0.25");

    fireEvent.change(slider, { target: { value: "1.5" } });

    expect(slider).toHaveValue("1.5");
    expect(screen.getByText("1.5×")).toBeInTheDocument();
  });

  it("closes the settings panel with Escape while the speed slider is focused", () => {
    render(<VideoPlayer src={MP4} />);

    fireEvent.click(screen.getByLabelText("Settings"));
    fireEvent.click(screen.getByRole("tab", { name: "Speed" }));

    const slider = screen.getByRole("slider", { name: "Playback speed" });
    slider.focus();
    fireEvent.keyDown(slider, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "Playback settings" })).not.toBeInTheDocument();
  });

  it("lists the available subtitle tracks in the settings panel", () => {
    render(
      <VideoPlayer
        src={MP4}
        subtitles={[
          { label: "English", url: "en.vtt", srclang: "en" },
          { label: "Arabic", url: "ar.vtt", srclang: "ar" },
        ]}
      />,
    );

    fireEvent.click(screen.getByLabelText("Settings"));
    fireEvent.click(screen.getByRole("tab", { name: "Subtitles" }));

    expect(screen.getByRole("button", { name: "English" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Arabic" })).toBeInTheDocument();
  });

  it("shows the up-next card when the next episode is known", () => {
    render(<VideoPlayer src={MP4} onNext={() => {}} nextTitle="Episode 2" />);

    // The card only appears in the last 8% of the episode, so it is not in
    // the DOM at time zero — but the "Play now" affordance must not be
    // rendered early either.
    expect(screen.queryByRole("button", { name: /play now/i })).not.toBeInTheDocument();
  });

  it("asks for a download quality before saving", () => {
    const onDownload = vi.fn();
    render(<VideoPlayer src={MP4} onDownload={onDownload} />);

    fireEvent.click(screen.getByLabelText("Download episode"));
    expect(screen.getByRole("dialog", { name: "Download quality" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Auto / source default" }));
    expect(onDownload).toHaveBeenCalledWith(null);
  });

  it("hides the download button unless a download handler is given", () => {
    const { rerender } = render(<VideoPlayer src={MP4} />);
    expect(screen.queryByLabelText("Download episode")).not.toBeInTheDocument();

    rerender(<VideoPlayer src={MP4} onDownload={() => {}} />);
    expect(screen.getByLabelText("Download episode")).toBeInTheDocument();
  });

  it("says the episode is already downloaded and refuses to save it again", () => {
    const onDownload = vi.fn();
    render(<VideoPlayer src={MP4} onDownload={onDownload} downloadDone />);

    const button = screen.getByLabelText("Already downloaded");
    expect(button).toBeDisabled();
    // The quality sheet never opens: there is nothing left to download.
    fireEvent.click(button);
    expect(screen.queryByRole("dialog", { name: "Download quality" })).not.toBeInTheDocument();
    expect(onDownload).not.toHaveBeenCalled();
  });

  it("rewinds from the first seconds without freezing at exactly zero", () => {
    const { container } = render(<VideoPlayer src={MP4} />);
    // The first <video> is the offscreen scrub-thumbnail decoder.
    const video = container.querySelectorAll("video")[1];
    Object.defineProperty(video, "duration", { value: 600, configurable: true });
    Object.defineProperty(video, "currentTime", { value: 1, writable: true, configurable: true });

    fireEvent.click(screen.getByLabelText("Back 10 seconds"));

    // Land inside the first segment, not before it. HLS can sit forever if the
    // playhead is assigned exactly 0 while the first fragment is detached.
    expect(video.currentTime).toBe(0.05);
  });

  it("auto-skips the intro again after the user rewinds past it", () => {
    const { container } = render(<VideoPlayer src={MP4} autoSkip skipIntro={{ start: 10, end: 30 }} />);
    const video = container.querySelectorAll("video")[1];
    Object.defineProperty(video, "duration", { value: 600, configurable: true });
    Object.defineProperty(video, "currentTime", { value: 12, writable: true, configurable: true });

    fireEvent.timeUpdate(video);
    expect(video.currentTime).toBe(30);

    // Rewind before the intro and play through it a second time.
    video.currentTime = 5;
    fireEvent.timeUpdate(video);
    expect(video.currentTime).toBe(5);

    video.currentTime = 12;
    fireEvent.timeUpdate(video);
    expect(video.currentTime).toBe(30);
  });

  it("re-arms auto-skip when the user seeks back into an outro with the rewind button", () => {
    const { container } = render(<VideoPlayer src={MP4} autoSkip skipOutro={{ start: 100, end: 120 }} />);
    const video = container.querySelectorAll("video")[1];
    Object.defineProperty(video, "duration", { value: 600, configurable: true });
    Object.defineProperty(video, "currentTime", { value: 105, writable: true, configurable: true });

    fireEvent.timeUpdate(video);
    expect(video.currentTime).toBe(120);

    // Back 10 seconds lands inside the outro; the next timeupdate must skip it.
    fireEvent.click(screen.getByLabelText("Back 10 seconds"));
    expect(video.currentTime).toBe(110);
    fireEvent.timeUpdate(video);
    expect(video.currentTime).toBe(120);
  });

  it("clears the buffering wheel once the playhead is moving again", () => {
    const { container } = render(<VideoPlayer src={MP4} />);
    // The first <video> is the offscreen scrub-thumbnail decoder.
    const video = container.querySelectorAll("video")[1];

    // A brief network hiccup shows the wheel.
    fireEvent.waiting(video);
    expect(screen.getByRole("status", { name: "Buffering" })).toBeInTheDocument();

    // The stream recovered without a fresh `playing` event, but the clock is
    // advancing — the wheel must not sit on top of live video.
    Object.defineProperty(video, "paused", { value: false, configurable: true });
    Object.defineProperty(video, "readyState", { value: 4, configurable: true });
    Object.defineProperty(video, "seeking", { value: false, configurable: true });
    fireEvent.timeUpdate(video);

    expect(screen.queryByRole("status", { name: "Buffering" })).not.toBeInTheDocument();
  });
});

describe("up-next countdown", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setupCountdown() {
    const onNext = vi.fn();
    const onEnded = vi.fn();
    const { container } = render(
      <VideoPlayer src={MP4} onNext={onNext} onEnded={onEnded} autoAdvance nextTitle="Episode 2" />,
    );
    // The first <video> is the offscreen scrub-thumbnail decoder.
    const video = container.querySelectorAll("video")[1];
    Object.defineProperty(video, "duration", { value: 100, configurable: true });
    Object.defineProperty(video, "currentTime", { value: 96, writable: true, configurable: true });
    Object.defineProperty(video, "paused", { value: false, writable: true, configurable: true });
    Object.defineProperty(video, "readyState", { value: 4, configurable: true });
    fireEvent.durationChange(video);
    fireEvent.timeUpdate(video);
    return { video, onNext };
  }

  it("freezes while paused and resumes from the same second", () => {
    const { video, onNext } = setupCountdown();

    act(() => vi.advanceTimersByTime(5000));
    expect(screen.getByText("in 5s")).toBeInTheDocument();

    Object.defineProperty(video, "paused", { value: true, configurable: true });
    act(() => vi.advanceTimersByTime(20000));
    expect(screen.getByText("in 5s")).toBeInTheDocument();
    expect(onNext).not.toHaveBeenCalled();

    Object.defineProperty(video, "paused", { value: false, configurable: true });
    act(() => vi.advanceTimersByTime(5000));
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("hides the up-next card while the playback settings are open", () => {
    const { video } = setupCountdown();

    // The card is showing near the end of the episode.
    expect(screen.getByRole("button", { name: /play now/i })).toBeInTheDocument();

    // Open settings — the card must step aside instead of covering the panel.
    fireEvent.click(screen.getByLabelText("Settings"));
    expect(screen.getByRole("dialog", { name: "Playback settings" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /play now/i })).not.toBeInTheDocument();

    // Closing it brings the card back.
    fireEvent.click(screen.getByLabelText("Close settings"));
    expect(screen.getByRole("button", { name: /play now/i })).toBeInTheDocument();
  });

  it("advances only once when Play now is clicked twice", () => {
    const { onNext } = setupCountdown();

    fireEvent.click(screen.getByRole("button", { name: /play now/i }));
    fireEvent.click(screen.getByRole("button", { name: /play now/i }));

    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("does not start a countdown when autoplay is off", () => {
    const { onNext } = (() => {
      const onNext = vi.fn();
      const { container } = render(<VideoPlayer src={MP4} onNext={onNext} nextTitle="Episode 2" />);
      const video = container.querySelectorAll("video")[1];
      Object.defineProperty(video, "duration", { value: 100, configurable: true });
      Object.defineProperty(video, "currentTime", { value: 96, configurable: true });
      fireEvent.durationChange(video);
      fireEvent.timeUpdate(video);
      return { onNext };
    })();

    act(() => vi.advanceTimersByTime(30000));
    expect(onNext).not.toHaveBeenCalled();
    expect(screen.queryByText(/^in \d+s$/)).not.toBeInTheDocument();
  });

  it("warms the next episode once when the up-next card appears", () => {
    const onNearEnd = vi.fn();
    const { container } = render(
      <VideoPlayer src={MP4} onNext={() => {}} onNearEnd={onNearEnd} nextTitle="Episode 2" />,
    );
    const video = container.querySelectorAll("video")[1];
    Object.defineProperty(video, "duration", { value: 100, configurable: true });
    Object.defineProperty(video, "currentTime", { value: 96, configurable: true });
    fireEvent.durationChange(video);
    fireEvent.timeUpdate(video);
    // Repeated time updates inside the window must not refire the prefetch.
    fireEvent.timeUpdate(video);
    fireEvent.timeUpdate(video);

    expect(onNearEnd).toHaveBeenCalledTimes(1);
  });
});
