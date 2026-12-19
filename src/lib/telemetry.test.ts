import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getTelemetrySnapshot, isTelemetryEnabled, setTelemetryEnabled, track } = await import("@/lib/telemetry");

describe("telemetry preference", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("is on by default so existing installs opt in when they update", () => {
    expect(isTelemetryEnabled()).toBe(true);
    expect(getTelemetrySnapshot()).toBe(true);
  });

  it("can be turned off and stays off", () => {
    setTelemetryEnabled(false);
    expect(isTelemetryEnabled()).toBe(false);
    expect(localStorage.getItem("riftwatch:telemetry-enabled")).toBe("0");
    setTelemetryEnabled(true);
    expect(isTelemetryEnabled()).toBe(true);
  });

  it("never sends an event when telemetry is off", () => {
    setTelemetryEnabled(false);
    track("app_open");
    expect(fetch).not.toHaveBeenCalled();
  });
});
