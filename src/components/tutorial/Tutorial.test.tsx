import "@testing-library/jest-dom/vitest";
import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0) as unknown as number);
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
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

const { TUTORIAL_STEPS } = await import("./tutorial-steps");
const { isTutorialSeen, markTutorialSeen, resetTutorial, TUTORIAL_EVENT } = await import("@/lib/tutorial");
const { default: Tutorial } = await import("./Tutorial");

describe("tutorial persistence", () => {
  it("is unseen on a fresh install", () => {
    expect(isTutorialSeen()).toBe(false);
  });

  it("marks seen once and can be reset for replay", () => {
    markTutorialSeen();
    expect(isTutorialSeen()).toBe(true);
    resetTutorial();
    expect(isTutorialSeen()).toBe(false);
  });
});

describe("tutorial steps", () => {
  it("has five distinct steps with copy and a target", () => {
    expect(TUTORIAL_STEPS).toHaveLength(5);
    expect(new Set(TUTORIAL_STEPS.map((s) => s.title)).size).toBe(5);
    for (const step of TUTORIAL_STEPS) {
      expect(String(step.title ?? "").length).toBeGreaterThan(5);
      expect(String(step.content ?? "").length).toBeGreaterThan(20);
      expect(step.target).toBeTruthy();
    }
  });

  it("targets the real UI controls", () => {
    const targets = TUTORIAL_STEPS.map((s) => String(s.target));
    expect(targets).toContain('[title="Search (Ctrl+K)"]');
    expect(targets).toContain('a[href^="/watchlist"]');
    expect(targets).toContain('[title="Settings"]');

    // The EN/JP step frames the whole pill, resolved from the EN button.
    const pill = document.createElement("div");
    const en = document.createElement("button");
    en.title = "English titles";
    pill.appendChild(en);
    document.body.appendChild(pill);
    const titleStep = TUTORIAL_STEPS.find((s) => s.title === "Titles your way");
    expect(typeof titleStep?.target).toBe("function");
    expect((titleStep?.target as () => HTMLElement | null)()).toBe(pill);
    pill.remove();
  });

  it("stays on one page — no step navigates away mid-tour", () => {
    expect(TUTORIAL_STEPS.every((s) => !s.before && !s.after)).toBe(true);
  });
});

describe("Tutorial", () => {
  it("marks itself seen on first launch", () => {
    vi.useFakeTimers();
    render(<Tutorial />);
    act(() => vi.advanceTimersByTime(1));
    expect(isTutorialSeen()).toBe(true);
  });

  it("leaves the flag untouched once already seen", () => {
    vi.useFakeTimers();
    markTutorialSeen();
    render(<Tutorial />);
    act(() => vi.advanceTimersByTime(1));
    expect(isTutorialSeen()).toBe(true);
  });

  it("replays on demand via the event", () => {
    vi.useFakeTimers();
    markTutorialSeen();
    render(<Tutorial />);
    act(() => window.dispatchEvent(new CustomEvent(TUTORIAL_EVENT)));
    expect(isTutorialSeen()).toBe(true); // still seen; replay doesn't re-flag
  });
});
