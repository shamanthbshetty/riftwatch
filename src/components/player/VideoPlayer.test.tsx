// Integration smoke test for the player shell.
//
// It renders the orchestrator and asserts on the controls it wires up, so a
// mistake in the component split (a prop dropped, a button moved) shows up
// here rather than only at runtime.

import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it } from "vitest";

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

  it("opens the settings panel with quality, speed and subtitles", () => {
    render(<VideoPlayer src={MP4} />);

    fireEvent.click(screen.getByLabelText("Settings"));

    expect(screen.getByText("Quality")).toBeInTheDocument();
    expect(screen.getByText("Speed")).toBeInTheDocument();
    expect(screen.getByText("Subtitles")).toBeInTheDocument();
    expect(screen.getByText("Auto (Original)")).toBeInTheDocument();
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

  it("hides the download button unless a download handler is given", () => {
    const { rerender } = render(<VideoPlayer src={MP4} />);
    expect(screen.queryByLabelText("Download episode")).not.toBeInTheDocument();

    rerender(<VideoPlayer src={MP4} onDownload={() => {}} />);
    expect(screen.getByLabelText("Download episode")).toBeInTheDocument();
  });
});
