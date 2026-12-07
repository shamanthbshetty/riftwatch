import { describe, expect, it } from "vitest";
import { backdropUrl, canonicalMovieId, mediaImageUrl, posterUrl, profileUrl } from "./movies";

describe("movies posterUrl", () => {
  it("builds the default TMDB poster URL", () => {
    expect(posterUrl("/abc123.jpg")).toBe("https://image.tmdb.org/t/p/w500/abc123.jpg");
  });

  it("accepts a custom image size", () => {
    expect(posterUrl("/abc123.jpg", "original")).toBe("https://image.tmdb.org/t/p/original/abc123.jpg");
  });

  it("returns null for an absent poster", () => {
    expect(posterUrl(null)).toBeNull();
    expect(posterUrl("")).toBeNull();
  });

  it("keeps absolute URLs from fallback providers", () => {
    expect(posterUrl("https://static.tvmaze.com/poster.jpg", "w185")).toBe("https://static.tvmaze.com/poster.jpg");
  });

  it("keeps backend proxy paths unchanged", () => {
    expect(posterUrl("/api/proxy?url=poster.jpg")).toBe("/api/proxy?url=poster.jpg");
  });
});

describe("movies backdropUrl", () => {
  it("builds the default TMDB backdrop URL", () => {
    expect(backdropUrl("/backdrop.jpg")).toBe("https://image.tmdb.org/t/p/w1280/backdrop.jpg");
  });

  it("accepts a custom image size", () => {
    expect(backdropUrl("/backdrop.jpg", "w780")).toBe("https://image.tmdb.org/t/p/w780/backdrop.jpg");
  });

  it("returns null for an absent backdrop", () => {
    expect(backdropUrl(null)).toBeNull();
    expect(backdropUrl("")).toBeNull();
  });

  it("keeps absolute URLs from fallback providers", () => {
    expect(backdropUrl("https://images.metahub.space/backdrop.jpg")).toBe("https://images.metahub.space/backdrop.jpg");
  });
});

describe("movies profileUrl", () => {
  it("builds the default TMDB profile URL", () => {
    expect(profileUrl("/profile.jpg")).toBe("https://image.tmdb.org/t/p/w185/profile.jpg");
  });

  it("keeps absolute fallback profile URLs", () => {
    expect(profileUrl("https://static.tvmaze.com/person.jpg")).toBe("https://static.tvmaze.com/person.jpg");
  });
});

describe("movies mediaImageUrl", () => {
  it("points backend artwork at the local sidecar", () => {
    expect(mediaImageUrl("/api/proxy?url=poster.jpg")).toBe("http://127.0.0.1:3001/api/proxy?url=poster.jpg");
  });

  it("keeps absolute provider URLs untouched", () => {
    expect(mediaImageUrl("https://static.tvmaze.com/poster.jpg")).toBe("https://static.tvmaze.com/poster.jpg");
    expect(mediaImageUrl("https://image.tmdb.org/t/p/w500/abc.jpg")).toBe("https://image.tmdb.org/t/p/w500/abc.jpg");
  });

  it("returns an empty string without artwork", () => {
    expect(mediaImageUrl(null)).toBe("");
    expect(mediaImageUrl("")).toBe("");
  });
});

describe("movies canonicalMovieId", () => {
  it("keeps numeric TMDB IDs unchanged", () => {
    expect(canonicalMovieId(603)).toBe("603");
    expect(canonicalMovieId("603")).toBe("603");
  });

  it("strips the explicit TMDB prefix", () => {
    expect(canonicalMovieId("tmdb:603")).toBe("603");
    expect(canonicalMovieId(" tmdb:603 ")).toBe("603");
  });

  it("keeps fallback prefixes", () => {
    expect(canonicalMovieId("imdb:tt0133093")).toBe("imdb:tt0133093");
    expect(canonicalMovieId("tvmaze:169")).toBe("tvmaze:169");
  });
});
