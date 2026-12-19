import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@/lib/library", () => ({ isTauriApp: () => true }));

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    value: state,
    configurable: true,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("idle watchdog", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
    // jsdom reports a document without focus; the tests decide explicitly.
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    setVisibility("visible");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.documentElement.classList.remove("rw-idle");
  });

  it("pauses every animation while the window is hidden", async () => {
    const { startIdleWatchdog } = await import("@/lib/idle");
    const stop = startIdleWatchdog();

    expect(document.documentElement.classList.contains("rw-idle")).toBe(false);
    setVisibility("hidden");
    expect(document.documentElement.classList.contains("rw-idle")).toBe(true);
    setVisibility("visible");
    expect(document.documentElement.classList.contains("rw-idle")).toBe(false);

    stop();
  });

  it("releases the idle memory once the window has been hidden for a while", async () => {
    const { startIdleWatchdog } = await import("@/lib/idle");
    const stop = startIdleWatchdog();

    setVisibility("hidden");
    vi.advanceTimersByTime(60_000);

    expect(invoke).toHaveBeenCalledWith("trim_memory");
    stop();
  });

  it("does not touch the memory while the window is in front", async () => {
    const { startIdleWatchdog } = await import("@/lib/idle");
    const stop = startIdleWatchdog();

    vi.advanceTimersByTime(10 * 60_000);

    expect(invoke).not.toHaveBeenCalled();
    stop();
  });

  it("releases the memory when the window has been left in the background", async () => {
    const { startIdleWatchdog } = await import("@/lib/idle");
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    const stop = startIdleWatchdog();

    vi.advanceTimersByTime(4 * 60_000);

    expect(invoke).toHaveBeenCalledWith("trim_memory");
    stop();
  });
});
