import { describe, expect, it } from "vitest";
import {
  episodeLabel,
  formatBytes,
  groupDownloads,
  isEpisodeDownloaded,
  libraryFileUrl,
  posterSrc,
  posterSrcSync,
  progressGroups,
  type DownloadEntry,
  type DownloadManifest,
  type DownloadProgress,
} from "@/lib/library";

function entry(overrides: Partial<DownloadEntry> = {}): DownloadEntry {
  return {
    id: "anime:dark:0:1:sub",
    kind: "anime",
    titleId: "dark",
    title: "Dark",
    poster: null,
    posterUrl: null,
    season: null,
    episode: 1,
    episodeTitle: null,
    mode: "sub",
    source: null,
    quality: null,
    path: "",
    size: 1024,
    downloadedAt: 1,
    status: "complete",
    ...overrides,
  };
}

describe("groupDownloads", () => {
  it("groups the episodes of one title and counts them", () => {
    const groups = groupDownloads([
      entry({ id: "anime:dark:0:1:sub", episode: 1, size: 100 }),
      entry({ id: "anime:dark:0:2:sub", episode: 2, size: 200 }),
      entry({ id: "anime:onepiece:0:1:sub", titleId: "one-piece", title: "One Piece" }),
    ]);

    expect(groups).toHaveLength(2);
    const dark = groups.find((g) => g.titleId === "dark");
    expect(dark?.items).toHaveLength(2);
    expect(dark?.size).toBe(300);
    // Newest episode first.
    expect(dark?.items[0].episode).toBe(2);
  });

  it("keeps anime, tv and movies apart", () => {
    const groups = groupDownloads([
      entry({ id: "anime:dark:0:1:sub" }),
      entry({ id: "tv:dark:1:1:sub", kind: "tv", season: 1 }),
      entry({ id: "movie:dune:0:0:sub", kind: "movie", titleId: "dune", title: "Dune" }),
    ]);

    expect(groups.map((g) => g.kind).sort()).toEqual(["anime", "movie", "tv"]);
    expect(groupDownloads([entry({ id: "movie:dune:0:0:sub", kind: "movie" })], "movie")).toHaveLength(1);
    expect(groupDownloads([entry({ id: "movie:dune:0:0:sub", kind: "movie" })], "anime")).toHaveLength(0);
  });

  it("falls back to the remote poster when there is no local copy", () => {
    const groups = groupDownloads([entry({ poster: null, posterUrl: "https://s4.anilist.co/cover/dark.jpg" })]);
    expect(groups[0].poster).toBe("https://s4.anilist.co/cover/dark.jpg");
  });
});

describe("isEpisodeDownloaded", () => {
  const manifest = (items: DownloadEntry[]): DownloadManifest => ({ version: 1, items });

  it("recognises an episode that is already saved", () => {
    const saved = manifest([entry({ id: "anime:dark:0:1:sub" })]);
    expect(isEpisodeDownloaded(saved, "anime", "dark", null, 1, "sub")).toBe(true);
  });

  it("does not match another episode, mode or title", () => {
    const saved = manifest([entry({ id: "anime:dark:0:1:sub" })]);
    expect(isEpisodeDownloaded(saved, "anime", "dark", null, 2, "sub")).toBe(false);
    expect(isEpisodeDownloaded(saved, "anime", "dark", null, 1, "dub")).toBe(false);
    expect(isEpisodeDownloaded(saved, "anime", "other", null, 1, "sub")).toBe(false);
    expect(isEpisodeDownloaded(saved, "movie", "dark", null, 1, "sub")).toBe(false);
  });

  it("keeps a tv episode apart from a movie with the same id", () => {
    const saved = manifest([entry({ id: "tv:dark:1:1:", kind: "tv", season: 1, episode: 1, mode: null })]);
    expect(isEpisodeDownloaded(saved, "tv", "dark", 1, 1, null)).toBe(true);
    expect(isEpisodeDownloaded(saved, "movie", "dark", null, null, null)).toBe(false);
  });
});

function progress(overrides: Partial<DownloadProgress> = {}): DownloadProgress {
  return {
    id: "anime:dark:0:1:sub",
    kind: "anime",
    titleId: "dark",
    title: "Dark",
    poster: "https://example.test/dark.jpg",
    season: null,
    episode: 1,
    label: "EP01",
    downloaded: 40,
    total: 100,
    status: "downloading",
    ...overrides,
  };
}

describe("progressGroups", () => {
  it("shows an in-flight episode as a greyed library card with its progress", () => {
    const groups = progressGroups(
      {
        "anime:dark:0:1:sub": progress(),
        "anime:done:0:2:sub": progress({ id: "done", status: "complete", titleId: "done", title: "Done" }),
      },
      "anime",
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].key).toBe("pending:anime:dark");
    expect(groups[0].title).toBe("Dark");
    expect(groups[0].poster).toBe("https://example.test/dark.jpg");
    expect(groups[0].progress?.fraction).toBe(0.4);
    expect(groups[0].progress?.label).toBe("EP01");
    expect(groups[0].items).toHaveLength(0);
  });

  it("never reports 100% while the file is still writing", () => {
    const groups = progressGroups({ a: progress({ downloaded: 100, total: 100 }) }, "all");
    expect(groups[0].progress?.fraction).toBe(0.99);
  });

  it("filters by tab", () => {
    const entries = {
      a: progress(),
      b: progress({ id: "movie:x", kind: "movie", titleId: "x", title: "X" }),
    };
    expect(progressGroups(entries, "anime")).toHaveLength(1);
    expect(progressGroups(entries, "movie")).toHaveLength(1);
    expect(progressGroups(entries, "all")).toHaveLength(2);
  });

  it("keeps one card per title when several episodes download at once", () => {
    const entries = {
      a: progress({ id: "ep1", episode: 1, label: "EP01", downloaded: 20 }),
      b: progress({ id: "ep2", episode: 2, label: "EP02", downloaded: 60 }),
    };
    const groups = progressGroups(entries, "anime");
    expect(groups).toHaveLength(1);
    expect(groups[0].progress?.fraction).toBe(0.6);
    expect(groups[0].progress?.label).toBe("EP02");
  });
});

describe("posterSrc", () => {
  it("passes data URLs through untouched", async () => {
    await expect(posterSrc("data:image/svg+xml;utf8,<svg/>")).resolves.toBe("data:image/svg+xml;utf8,<svg/>");
  });

  it("has no source without a poster", async () => {
    await expect(posterSrc(null)).resolves.toBe("");
    await expect(posterSrc(undefined)).resolves.toBe("");
  });
});

describe("posterSrcSync", () => {
  it("resolves a poster without waiting for a promise", () => {
    // The Library re-mounts its cards on every tab switch, so the artwork has
    // to be known on the first render.
    expect(posterSrcSync("data:image/svg+xml;utf8,<svg/>")).toBe("data:image/svg+xml;utf8,<svg/>");
    expect(posterSrcSync("C:/downloads/posters/dark.jpg")).toBe("C:/downloads/posters/dark.jpg");
    expect(posterSrcSync(null)).toBe("");
    expect(posterSrcSync(undefined)).toBe("");
  });
});

describe("libraryFileUrl", () => {
  it("has no source without a path", async () => {
    await expect(libraryFileUrl(null)).resolves.toBe("");
    await expect(libraryFileUrl(undefined)).resolves.toBe("");
  });

  it("leaves remote addresses alone", async () => {
    await expect(libraryFileUrl("https://cdn.test/video.mp4")).resolves.toBe("https://cdn.test/video.mp4");
  });
});

describe("episodeLabel", () => {
  it("labels seasons, episodes and movies", () => {
    expect(episodeLabel(entry({ season: 1, episode: 3 }))).toBe("S1E3");
    expect(episodeLabel(entry({ episode: 7 }))).toBe("EP7");
    expect(episodeLabel(entry({ kind: "movie", episode: null }))).toBe("Movie");
  });
});

describe("formatBytes", () => {
  it("uses readable units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1024 * 1024 * 1024)).toBe("1.0 GB");
  });
});
