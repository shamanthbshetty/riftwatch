import { beforeEach, describe, expect, it, vi } from "vitest";

const tauriMocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: tauriMocks.invoke }));
vi.mock("@tauri-apps/api/event", () => ({ listen: tauriMocks.listen }));

type UpdateStore = typeof import("./updateStore");

async function loadStore(): Promise<UpdateStore> {
  vi.resetModules();
  return import("./updateStore");
}

function enterTauri() {
  (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
}

beforeEach(() => {
  tauriMocks.invoke.mockReset();
  tauriMocks.listen.mockReset();
  delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

describe("Tauri detection", () => {
  it("reports false outside the desktop shell", async () => {
    const store = await loadStore();
    expect(store.isTauriApp()).toBe(false);
  });

  it("reports true when the Tauri internals are present", async () => {
    enterTauri();
    const store = await loadStore();
    expect(store.isTauriApp()).toBe(true);
  });
});

describe("update checks", () => {
  it("does not call the backend outside the desktop shell", async () => {
    const store = await loadStore();
    await store.checkForUpdate();
    expect(tauriMocks.invoke).not.toHaveBeenCalled();
    expect(store.getUpdateSnapshot()).toEqual({ kind: "idle" });
  });

  it("moves to the none state when no update exists", async () => {
    enterTauri();
    tauriMocks.invoke.mockResolvedValue(null);
    const store = await loadStore();

    await store.checkForUpdate();

    expect(store.getUpdateSnapshot()).toEqual({ kind: "none" });
  });

  it("offers an available update without confirming immediately", async () => {
    enterTauri();
    tauriMocks.invoke.mockResolvedValue({ version: "0.4.0", currentVersion: "0.3.15", notes: "Changes" });
    const store = await loadStore();

    await store.checkForUpdate();

    expect(store.getUpdateSnapshot()).toEqual({
      kind: "available",
      info: { version: "0.4.0", currentVersion: "0.3.15", notes: "Changes" },
      confirm: false,
    });
  });

  it("turns a backend failure into an error state", async () => {
    enterTauri();
    tauriMocks.invoke.mockRejectedValue(new Error("network offline"));
    const store = await loadStore();

    await store.checkForUpdate();

    expect(store.getUpdateSnapshot()).toEqual({ kind: "error", message: "network offline" });
  });

  it("does not start a second check while one is running", async () => {
    enterTauri();
    let resolveCheck: (value: null) => void = () => undefined;
    tauriMocks.invoke.mockImplementation(() => new Promise<null>((resolve) => (resolveCheck = resolve)));
    const store = await loadStore();

    const first = store.checkForUpdate();
    const second = store.checkForUpdate();
    expect(tauriMocks.invoke).toHaveBeenCalledTimes(1);

    resolveCheck(null);
    await Promise.all([first, second]);
  });
});

describe("update prompt state", () => {
  it("requires confirmation before an update is installed", async () => {
    enterTauri();
    tauriMocks.invoke.mockResolvedValue({ version: "0.4.0", currentVersion: "0.3.15", notes: "Changes" });
    const store = await loadStore();
    await store.checkForUpdate();

    store.requestInstall();

    expect(store.getUpdateSnapshot()).toMatchObject({ kind: "available", confirm: true });
  });

  it("cancels a requested installation", async () => {
    enterTauri();
    tauriMocks.invoke.mockResolvedValue({ version: "0.4.0", currentVersion: "0.3.15", notes: "Changes" });
    const store = await loadStore();
    await store.checkForUpdate();
    store.requestInstall();

    store.cancelInstall();

    expect(store.getUpdateSnapshot()).toMatchObject({ kind: "available", confirm: false });
  });

  it("ignores install requests when no update is available", async () => {
    const store = await loadStore();
    store.requestInstall();
    store.cancelInstall();
    expect(store.getUpdateSnapshot()).toEqual({ kind: "idle" });
  });

  it("tracks dismissal until a manual check", async () => {
    enterTauri();
    tauriMocks.invoke.mockResolvedValue({ version: "0.4.0", currentVersion: "0.3.15", notes: "Changes" });
    const store = await loadStore();
    await store.checkForUpdate();

    store.dismissUpdate();

    expect(store.isUpdateDismissed()).toBe(true);
    expect(store.getUpdateSnapshot()).toEqual({ kind: "idle" });
  });

  it("clears dismissal on a manual check", async () => {
    enterTauri();
    tauriMocks.invoke.mockResolvedValue({ version: "0.4.0", currentVersion: "0.3.15", notes: "Changes" });
    const store = await loadStore();
    await store.checkForUpdate();
    store.dismissUpdate();

    await store.checkForUpdate({ manual: true });

    expect(store.isUpdateDismissed()).toBe(false);
    expect(store.getUpdateSnapshot()).toMatchObject({ kind: "available" });
  });
});

describe("update store subscriptions", () => {
  it("notifies subscribers when the state changes", async () => {
    const store = await loadStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribeUpdate(listener);

    store.dismissUpdate();

    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("stops notifying after unsubscribe", async () => {
    const store = await loadStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribeUpdate(listener);
    unsubscribe();

    store.dismissUpdate();

    expect(listener).not.toHaveBeenCalled();
  });
});
