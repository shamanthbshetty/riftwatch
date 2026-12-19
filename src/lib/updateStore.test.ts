import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: api.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn().mockResolvedValue(() => {}) }));

describe("checkForUpdate", () => {
  beforeEach(() => {
    vi.resetModules();
    api.invoke.mockReset();
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      value: {},
      configurable: true,
      writable: true,
    });
  });

  it("stays quiet when the automatic startup check fails", async () => {
    api.invoke.mockRejectedValue(new Error("error sending request for url (https://github.com/…/latest.json)"));
    const { checkForUpdate, getUpdateSnapshot } = await import("@/lib/updateStore");

    await checkForUpdate();

    expect(getUpdateSnapshot()).toEqual({ kind: "none" });
  });

  it("reports a friendly error when the user explicitly checks", async () => {
    api.invoke.mockRejectedValue(new Error("error sending request for url (https://github.com/…/latest.json)"));
    const { checkForUpdate, getUpdateSnapshot } = await import("@/lib/updateStore");

    await checkForUpdate({ manual: true });

    const status = getUpdateSnapshot();
    expect(status.kind).toBe("error");
    if (status.kind === "error") {
      expect(status.message).toBe("Couldn't reach the update server. Check your connection and try again.");
      expect(status.message).not.toContain("http");
    }
  });
});
