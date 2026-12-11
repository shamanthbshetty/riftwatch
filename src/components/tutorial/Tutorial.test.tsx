import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isTutorialDone, markTutorialDone, resetTutorial, TUTORIAL_EVENT } from "@/lib/tutorial";
import SpotlightCoach from "./SpotlightCoach";
import Tutorial from "./Tutorial";
import { TUTORIAL_STEPS } from "./tutorial-steps";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number);
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("tutorial persistence", () => {
  it("is open on a fresh install", () => {
    expect(isTutorialDone()).toBe(false);
  });

  it("marks done and can be reset for replay", () => {
    markTutorialDone();
    expect(isTutorialDone()).toBe(true);
    resetTutorial();
    expect(isTutorialDone()).toBe(false);
  });
});

describe("tutorial steps", () => {
  it("has six distinct steps with copy and an icon", () => {
    expect(TUTORIAL_STEPS).toHaveLength(6);
    expect(new Set(TUTORIAL_STEPS.map((s) => s.title)).size).toBe(6);
    for (const step of TUTORIAL_STEPS) {
      expect(step.body.length).toBeGreaterThan(20);
      expect(step.icon).toBeDefined();
    }
  });
});

describe("SpotlightCoach", () => {
  const renderStep = (
    index: number,
    handlers: { onNext?: () => void; onPrev?: () => void; onFinish?: () => void } = {},
  ) =>
    render(
      <SpotlightCoach
        rect={null}
        step={TUTORIAL_STEPS[index]}
        index={index}
        total={TUTORIAL_STEPS.length}
        onNext={handlers.onNext ?? vi.fn()}
        onPrev={handlers.onPrev ?? vi.fn()}
        onFinish={handlers.onFinish ?? vi.fn()}
      />,
    );

  it("shows the step title, body and a Next button", () => {
    renderStep(0);
    expect(screen.getByText(TUTORIAL_STEPS[0].title)).toBeInTheDocument();
    expect(screen.getByText(TUTORIAL_STEPS[0].body)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
  });

  it("shows Back on later steps and Done on the last", () => {
    const { unmount } = renderStep(1);
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
    unmount();
    renderStep(TUTORIAL_STEPS.length - 1);
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
  });

  it("wires Next, Back and Skip to their handlers", () => {
    const onNext = vi.fn();
    const onPrev = vi.fn();
    const onFinish = vi.fn();
    renderStep(1, { onNext, onPrev, onFinish });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("navigates with arrow keys and closes with Escape", () => {
    const onNext = vi.fn();
    const onPrev = vi.fn();
    const onFinish = vi.fn();
    renderStep(1, { onNext, onPrev, onFinish });
    const dialog = screen.getByRole("dialog");
    fireEvent.keyDown(dialog, { key: "ArrowRight" });
    fireEvent.keyDown(dialog, { key: "ArrowLeft" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onNext).toHaveBeenCalledTimes(1);
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("renders one progress dot per step", () => {
    const { container } = renderStep(0);
    expect(container.querySelectorAll("span.rounded-full")).toHaveLength(TUTORIAL_STEPS.length);
  });
});

describe("Tutorial", () => {
  it("opens on first launch", () => {
    vi.useFakeTimers();
    render(<Tutorial />);
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(isTutorialDone()).toBe(false);
  });

  it("stays closed once completed", () => {
    vi.useFakeTimers();
    markTutorialDone();
    render(<Tutorial />);
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("reopens from anywhere when the event fires", () => {
    vi.useFakeTimers();
    markTutorialDone();
    render(<Tutorial />);
    act(() => window.dispatchEvent(new CustomEvent(TUTORIAL_EVENT)));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("marks done when the user clicks Done", () => {
    vi.useFakeTimers();
    render(<Tutorial />);
    act(() => vi.advanceTimersByTime(1));
    for (let i = 0; i < TUTORIAL_STEPS.length - 1; i++) {
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
    }
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(isTutorialDone()).toBe(true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
