import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getNavTab, getServerNavTab, setNavTab, subscribeNavTab } = await import("@/lib/nav-tab");

describe("nav tab store", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    setNavTab("anime");
  });

  it("defaults to anime and never reads the URL on the server", () => {
    expect(getServerNavTab()).toBe("anime");
  });

  it("publishes a tab change to subscribers", () => {
    const fn = vi.fn();
    const unsubscribe = subscribeNavTab(fn);
    setNavTab("movies");
    expect(getNavTab()).toBe("movies");
    expect(fn).toHaveBeenCalledTimes(1);
    setNavTab("movies");
    expect(fn).toHaveBeenCalledTimes(1); // no redundant notification
    unsubscribe();
  });

  it("can refresh the tab from the current URL after a route change", () => {
    window.history.replaceState(null, "", "/?tab=movies");
    setNavTab();
    expect(getNavTab()).toBe("movies");
    window.history.replaceState(null, "", "/?tab=anime");
    setNavTab();
    expect(getNavTab()).toBe("anime");
  });
});
