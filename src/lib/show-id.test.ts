import { describe, expect, it } from "vitest";
import { sameShow } from "./show-id";

describe("sameShow", () => {
  it("matches the id in the current route", () => {
    expect(sameShow({ id: "anilist-123" }, { id: "anilist-123" })).toBe(true);
  });

  it("matches the canonical backend id", () => {
    expect(sameShow({ id: "canonical-456" }, { id: "anilist-123", canonicalId: "canonical-456" })).toBe(true);
  });

  it("matches equal MAL ids across id namespaces", () => {
    expect(sameShow({ id: "allanime-hash", malId: "9876" }, { id: "anilist-123", malId: "9876" })).toBe(true);
  });

  it("does not match different known MAL ids", () => {
    expect(sameShow({ id: "allanime-hash", malId: "111" }, { id: "anilist-123", malId: "9876" })).toBe(false);
  });

  it("does not infer equality from unrelated numeric ids", () => {
    expect(sameShow({ id: "123" }, { id: "456", malId: "9876" })).toBe(false);
  });

  it("requires the entry to have an id", () => {
    expect(sameShow({ id: "" }, { id: "anilist-123" })).toBe(false);
  });

  it("does not use a route MAL id when the entry has no MAL id", () => {
    expect(sameShow({ id: "9876" }, { id: "anilist-123", malId: "9876" })).toBe(false);
  });

  it("does not match a missing canonical id", () => {
    expect(sameShow({ id: "canonical-456" }, { id: "anilist-123" })).toBe(false);
  });
});
