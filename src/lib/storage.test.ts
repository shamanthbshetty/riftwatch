import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addNotification,
  addToHistory,
  addToMovieWatchlist,
  addToWatchlist,
  clearResumePos,
  exportData,
  formatMediaTime,
  getAllHistory,
  getEpCache,
  getNotifications,
  getResumeForMovie,
  getResumeForShow,
  getResumePos,
  getTheme,
  getTitleLang,
  getWatchedUpTo,
  getWatchlist,
  importData,
  markAllRead,
  markNotificationRead,
  refreshStore,
  removeFromWatchlist,
  removeNotification,
  saveResumePos,
  setEpCache,
  setFullEpCache,
  setTheme,
  setTitleLang,
  setWatchlistStatus,
  setMovieWatchlistStatus,
  getMovieWatchlist,
  unreadCount,
  type AppNotification,
  type HistoryItem,
  type WatchlistItem,
} from "./storage";

function watchlistItem(overrides: Partial<Omit<WatchlistItem, "timestamp">> = {}): Omit<WatchlistItem, "timestamp"> {
  return {
    id: "show-1",
    title: "Example Show",
    thumbnail: "/poster.jpg",
    malId: "100",
    lastEp: 0,
    mode: "sub",
    ...overrides,
  };
}

function historyItem(overrides: Partial<Omit<HistoryItem, "timestamp">> = {}): Omit<HistoryItem, "timestamp"> {
  return {
    id: "show-1",
    title: "Example Show",
    thumbnail: "/poster.jpg",
    malId: "100",
    ep: 1,
    mode: "sub",
    ...overrides,
  };
}

function notificationItem(
  overrides: Partial<Omit<AppNotification, "read" | "timestamp">> = {},
): Omit<AppNotification, "read" | "timestamp"> {
  return {
    id: "notice-1",
    title: "New episode",
    body: "Episode 2 is available",
    thumbnail: "/thumb.jpg",
    href: "/anime/show-1",
    ...overrides,
  };
}

function enableNotificationMigrations() {
  localStorage.setItem("notif-migrated-v5", "true");
  localStorage.setItem("notif-migrated-v6", "true");
}

beforeEach(() => {
  localStorage.clear();
  refreshStore();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: vi.fn(() => ({ matches: false })),
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("formatMediaTime", () => {
  it("formats zero as minutes and seconds", () => {
    expect(formatMediaTime(0)).toBe("0:00");
  });

  it("pads seconds below ten", () => {
    expect(formatMediaTime(5)).toBe("0:05");
  });

  it("formats a value below one minute", () => {
    expect(formatMediaTime(59)).toBe("0:59");
  });

  it("rolls seconds into minutes", () => {
    expect(formatMediaTime(60)).toBe("1:00");
  });

  it("formats a duration of exactly one hour", () => {
    expect(formatMediaTime(3600)).toBe("1:00:00");
  });

  it("formats hours, minutes, and seconds", () => {
    expect(formatMediaTime(7325)).toBe("2:02:05");
  });

  it("clamps negative values to zero", () => {
    expect(formatMediaTime(-10)).toBe("0:00");
  });

  it("floors fractional seconds", () => {
    expect(formatMediaTime(59.9)).toBe("0:59");
  });
});

describe("playback resume positions", () => {
  it("returns zero when no position is saved", () => {
    expect(getResumePos("anime|show|sub|1")).toBe(0);
  });

  it("saves and reads a playback position", () => {
    saveResumePos("anime|show|sub|1", 42);
    expect(getResumePos("anime|show|sub|1")).toBe(42);
  });

  it("ignores positions below five seconds", () => {
    saveResumePos("anime|show|sub|1", 4.9);
    expect(getResumePos("anime|show|sub|1")).toBe(0);
  });

  it("ignores a non-finite position", () => {
    saveResumePos("anime|show|sub|1", Number.NaN);
    expect(getResumePos("anime|show|sub|1")).toBe(0);
  });

  it("stores a known media duration", () => {
    saveResumePos("anime|show|sub|1", 42, 1440);
    expect(getResumeForShow("show")).toMatchObject({ ep: 1, mode: "sub", t: 42, d: 1440 });
  });

  it("omits an invalid media duration", () => {
    saveResumePos("anime|show|sub|1", 42, 0);
    expect(getResumeForShow("show")).not.toHaveProperty("d");
  });

  it("clears a saved position", () => {
    saveResumePos("anime|show|sub|1", 42);
    clearResumePos("anime|show|sub|1");
    expect(getResumePos("anime|show|sub|1")).toBe(0);
  });

  it("leaves storage untouched when clearing an unknown position", () => {
    clearResumePos("missing");
    expect(localStorage.getItem("resume-pos")).toBeNull();
  });

  it("returns the newest position across a show's episodes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    saveResumePos("anime|show|sub|1", 10);
    vi.advanceTimersByTime(100);
    saveResumePos("anime|show|dub|2", 20);

    expect(getResumeForShow("show")).toEqual({ ep: 2, mode: "dub", t: 20 });
  });

  it("ignores malformed anime resume keys", () => {
    saveResumePos("anime|show|unknown|1", 10);
    saveResumePos("anime|show|sub|0", 20);
    expect(getResumeForShow("show")).toBeNull();
  });

  it("returns a saved movie position", () => {
    saveResumePos("movie|movie-1|movie|1", 75, 120);
    expect(getResumeForMovie("movie-1")).toEqual({ type: "movie", t: 75, d: 120 });
  });

  it("returns a saved TV episode position", () => {
    saveResumePos("movie|tv-1|tv|2|5", 90);
    expect(getResumeForMovie("tv-1")).toEqual({ type: "tv", season: 2, episode: 5, t: 90 });
  });

  it("does not mix anime and movie resume positions", () => {
    saveResumePos("anime|shared|sub|1", 10);
    expect(getResumeForMovie("shared")).toBeNull();
  });

  it("prunes resume positions older than ninety days", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    saveResumePos("anime|old|sub|1", 10);
    vi.advanceTimersByTime(91 * 24 * 60 * 60 * 1000);
    saveResumePos("anime|new|sub|1", 20);

    expect(getResumePos("anime|old|sub|1")).toBe(0);
    expect(getResumePos("anime|new|sub|1")).toBe(20);
  });
});

describe("watched episode progress", () => {
  it("returns zero for a show with no history", () => {
    expect(getWatchedUpTo("show-1", "sub")).toBe(0);
  });

  it("tracks sub and dub progress separately", () => {
    addToHistory(historyItem({ ep: 1, mode: "sub" }));
    addToHistory(historyItem({ ep: 1, mode: "dub" }));

    expect(getWatchedUpTo("show-1", "sub")).toBe(1);
    expect(getWatchedUpTo("show-1", "dub")).toBe(1);
  });

  it("returns the latest episode for the requested language", () => {
    addToHistory(historyItem({ ep: 1, mode: "sub" }));
    addToHistory(historyItem({ ep: 3, mode: "sub" }));
    addToHistory(historyItem({ ep: 2, mode: "dub" }));

    expect(getWatchedUpTo("show-1", "sub")).toBe(3);
    expect(getWatchedUpTo("show-1", "dub")).toBe(2);
  });

  it("finds history through the MAL id", () => {
    addToHistory(historyItem({ id: "allanime-hash", malId: "100", ep: 4 }));
    expect(getWatchedUpTo("100", "sub")).toBe(4);
  });

  it("rejects a non-finite episode number", () => {
    addToHistory(historyItem({ ep: Number.NaN }));
    expect(getAllHistory()).toHaveLength(0);
  });

  it("collapses duplicate rows for the same episode and language", () => {
    addToHistory(historyItem({ ep: 2 }));
    addToHistory(historyItem({ ep: 2, title: "Updated title" }));
    const raw = JSON.parse(localStorage.getItem("history") || "[]") as HistoryItem[];
    expect(raw).toHaveLength(1);
    expect(raw[0].title).toBe("Updated title");
  });

  it("groups aliases whose titles differ only by punctuation", () => {
    localStorage.setItem(
      "history",
      JSON.stringify([
        { ...historyItem({ id: "123", title: "Re:Zero", thumbnail: "/same.jpg" }), timestamp: 1 },
        { ...historyItem({ id: "abcdefabcdefabcd", title: "Re Zero", thumbnail: "/same.jpg" }), timestamp: 2 },
      ]),
    );
    expect(getAllHistory()).toHaveLength(1);
  });
});

describe("anime watchlist", () => {
  it("adds a watchlist item", () => {
    addToWatchlist(watchlistItem());
    expect(getWatchlist()).toHaveLength(1);
    expect(getWatchlist()[0].id).toBe("show-1");
  });

  it("replaces an existing item instead of duplicating it", () => {
    addToWatchlist(watchlistItem({ title: "Old title" }));
    addToWatchlist(watchlistItem({ title: "New title" }));
    expect(getWatchlist()).toHaveLength(1);
    expect(getWatchlist()[0].title).toBe("New title");
  });

  it("removes a watchlist item", () => {
    addToWatchlist(watchlistItem());
    removeFromWatchlist("show-1");
    expect(getWatchlist()).toHaveLength(0);
  });

  it("leaves the watchlist unchanged when removing an unknown item", () => {
    addToWatchlist(watchlistItem());
    removeFromWatchlist("missing");
    expect(getWatchlist()).toHaveLength(1);
  });

  it("changes a watchlist item's status", () => {
    addToWatchlist(watchlistItem());
    setWatchlistStatus("show-1", "completed");
    expect(getWatchlist()[0].status).toBe("completed");
  });

  it("does not change status for an unknown item", () => {
    addToWatchlist(watchlistItem());
    setWatchlistStatus("missing", "planned");
    expect(getWatchlist()[0].status).toBeUndefined();
  });

  it("removes the episode cache when a watchlist item is removed", () => {
    setEpCache("show-1", 12);
    addToWatchlist(watchlistItem());
    removeFromWatchlist("show-1");
    expect(getEpCache()).not.toHaveProperty("show-1");
  });

  it("stores separate sub and dub episode counts", () => {
    setEpCache("show-1", { sub: 12, dub: 8 });
    expect(getEpCache()["show-1"]).toEqual({ sub: 12, dub: 8 });
  });

  it("replaces the entire episode cache", () => {
    setEpCache("old", 12);
    setFullEpCache({ current: 24 });
    expect(getEpCache()).toEqual({ current: 24 });
  });
});

describe("movie watchlist", () => {
  it("adds and changes the status of a movie", () => {
    addToMovieWatchlist({ id: "movie-1", title: "Movie", poster: "/poster.jpg", type: "movie" });
    setMovieWatchlistStatus("movie-1", "planned");
    expect(getMovieWatchlist()[0].status).toBe("planned");
  });
});

describe("notifications", () => {
  beforeEach(enableNotificationMigrations);

  it("adds an unread notification", () => {
    addNotification(notificationItem());
    expect(getNotifications()).toHaveLength(1);
    expect(getNotifications()[0].read).toBe(false);
  });

  it("does not add the same notification twice", () => {
    addNotification(notificationItem());
    addNotification(notificationItem({ body: "A duplicate" }));
    expect(getNotifications()).toHaveLength(1);
  });

  it("counts unread notifications", () => {
    addNotification(notificationItem());
    expect(unreadCount()).toBe(1);
  });

  it("marks one notification as read", () => {
    addNotification(notificationItem());
    markNotificationRead("notice-1");
    expect(unreadCount()).toBe(0);
    expect(getNotifications()[0].read).toBe(true);
  });

  it("marks every notification as read", () => {
    addNotification(notificationItem({ id: "notice-1" }));
    addNotification(notificationItem({ id: "notice-2" }));
    markAllRead();
    expect(unreadCount()).toBe(0);
  });

  it("removes a notification", () => {
    addNotification(notificationItem());
    removeNotification("notice-1");
    expect(getNotifications()).toHaveLength(0);
  });

  it("expires read notifications after two weeks", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    addNotification(notificationItem());
    markNotificationRead("notice-1");
    vi.advanceTimersByTime(15 * 24 * 60 * 60 * 1000);
    expect(getNotifications()).toHaveLength(0);
  });

  it("keeps unread notifications beyond two weeks", () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    addNotification(notificationItem());
    vi.advanceTimersByTime(15 * 24 * 60 * 60 * 1000);
    expect(getNotifications()).toHaveLength(1);
  });
});

describe("data export and import", () => {
  beforeEach(enableNotificationMigrations);

  it("exports the expected backup sections", () => {
    const data = JSON.parse(exportData());
    expect(data.version).toBe(1);
    expect(data).toHaveProperty("watchlist");
    expect(data).toHaveProperty("history");
    expect(data).toHaveProperty("resumePositions");
    expect(data).toHaveProperty("prefs");
    expect(data).toHaveProperty("theme");
  });

  it("round-trips watchlists and history", () => {
    addToWatchlist(watchlistItem());
    addToHistory(historyItem());
    const backup = exportData();
    localStorage.clear();

    expect(importData(backup)).toEqual({ ok: true });
    expect(getWatchlist()[0].id).toBe("show-1");
    expect(getAllHistory()[0].id).toBe("show-1");
  });

  it("round-trips resume positions and preferences", () => {
    saveResumePos("anime|show|sub|1", 42, 1200);
    const backup = exportData();
    localStorage.clear();

    expect(importData(backup)).toEqual({ ok: true });
    expect(getResumePos("anime|show|sub|1")).toBe(42);
    expect(getResumeForShow("show")).toMatchObject({ d: 1200 });
  });

  it("round-trips the selected theme", () => {
    setTheme("light");
    const backup = exportData();
    localStorage.clear();

    expect(importData(backup)).toEqual({ ok: true });
    expect(getTheme()).toBe("light");
  });

  it("rejects malformed JSON", () => {
    expect(importData("{not json")).toEqual({ ok: false, error: "Invalid JSON file" });
  });

  it("rejects an unsupported version", () => {
    expect(importData('{"version":2}')).toEqual({ ok: false, error: "Unsupported export version" });
  });

  it("rejects an invalid watchlist section", () => {
    expect(importData('{"version":1,"watchlist":{}}')).toEqual({
      ok: false,
      error: 'Invalid "watchlist" section',
    });
  });

  it("rejects a malformed resume entry", () => {
    expect(importData('{"version":1,"resumePositions":{"anime|show|sub|1":{"t":"bad"}}}')).toEqual({
      ok: false,
      error: 'Invalid "resumePositions" section',
    });
  });

  it("rejects a malformed episode cache", () => {
    expect(importData('{"version":1,"epCache":{"show-1":{"sub":"12","dub":8}}}')).toEqual({
      ok: false,
      error: 'Invalid "epCache" section',
    });
  });

  it("rejects an invalid theme", () => {
    expect(importData('{"version":1,"theme":"sepia"}')).toEqual({
      ok: false,
      error: 'Invalid "theme" section',
    });
  });

  it("imports an old backup with missing optional sections", () => {
    expect(importData('{"version":1,"watchlist":[]}')).toEqual({ ok: true });
  });
});

describe("theme and title language", () => {
  it("defaults to a dark theme", () => {
    expect(getTheme()).toBe("dark");
  });

  it("uses the system light theme when no theme is stored", () => {
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      writable: true,
      value: vi.fn(() => ({ matches: true })),
    });
    expect(getTheme()).toBe("light");
  });

  it("prefers a stored theme over the system theme", () => {
    localStorage.setItem("theme", "dark");
    expect(getTheme()).toBe("dark");
  });

  it("stores the theme and updates the document attribute", () => {
    setTheme("light");
    expect(getTheme()).toBe("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("defaults anime titles to English", () => {
    expect(getTitleLang()).toBe("en");
  });

  it("stores the Japanese title preference", () => {
    setTitleLang("jp");
    expect(getTitleLang()).toBe("jp");
  });

  it("falls back to English for an unknown title language", () => {
    localStorage.setItem("title-lang", "fr");
    expect(getTitleLang()).toBe("en");
  });

  it("includes and restores the title language in a backup", () => {
    localStorage.clear();
    setTitleLang("jp");
    const backup = exportData();
    expect(JSON.parse(backup).titleLang).toBe("jp");
    localStorage.clear();
    expect(importData(backup).ok).toBe(true);
    expect(getTitleLang()).toBe("jp");
  });

  it("rejects an invalid title language in a backup", () => {
    expect(importData(JSON.stringify({ version: 1, titleLang: "fr" }))).toEqual({
      ok: false,
      error: 'Invalid "titleLang" section',
    });
  });
});
