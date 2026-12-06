import { describe, expect, it } from "vitest";
import { backdropUrl, posterUrl } from "./movies";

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
});
