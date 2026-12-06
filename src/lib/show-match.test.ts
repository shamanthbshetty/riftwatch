import { describe, expect, it } from "vitest";
import {
  findWatchlistEntry,
  isInWatchHistory,
  normalizeShowTitle,
  showRefMatches,
  type MatchableEntry,
  type MatchableShow,
} from "./show-match";

describe("normalizeShowTitle", () => {
  it("returns an empty key for missing or blank titles", () => {
    expect(normalizeShowTitle()).toBe("");
    expect(normalizeShowTitle("")).toBe("");
    expect(normalizeShowTitle("   ")).toBe("");
  });

  it("normalizes case", () => {
    expect(normalizeShowTitle("Frieren: Beyond Journey's End")).toBe("frieren beyond journey s end");
  });

  it("ignores punctuation and collapses separators", () => {
    expect(normalizeShowTitle("Re:Zero — Starting Life in Another World")).toBe(
      "re zero starting life in another world",
    );
  });

  it("folds compatibility characters before comparing", () => {
    expect(normalizeShowTitle("Ｆｕｌｌ　Ｗｉｄｔｈ")).toBe("full width");
  });

  it("ignores Latin diacritics", () => {
    expect(normalizeShowTitle("Pokémon")).toBe("pokemon");
    expect(normalizeShowTitle("Hōzuki's Coolheadedness")).toBe("hozuki s coolheadedness");
  });

  it("preserves Japanese diacritics while folding Latin accents", () => {
    expect(normalizeShowTitle("が")).toBe("が");
  });

  it("keeps numbers as meaningful title parts", () => {
    expect(normalizeShowTitle("86 - Eighty Six")).toBe("86 eighty six");
  });
});

describe("showRefMatches", () => {
  const show: MatchableShow = {
    id: "anilist-123",
    canonicalId: "canonical-456",
    malId: "9876",
    title: "Hōzuki's Coolheadedness",
    englishName: "Hozuki's Coolheadedness",
  };

  it("matches the id in the current route", () => {
    expect(showRefMatches({ id: "anilist-123" }, show)).toBe(true);
  });

  it("matches the canonical backend id", () => {
    expect(showRefMatches({ id: "canonical-456" }, show)).toBe(true);
  });

  it("matches an AllAnime hash through the canonical id", () => {
    expect(showRefMatches({ id: "canonical-456" }, { id: "allanime-hash", canonicalId: "canonical-456" })).toBe(true);
  });

  it("matches equal MAL ids across different id namespaces", () => {
    const entry: MatchableEntry = { id: "allanime-hash", malId: "9876" };
    expect(showRefMatches(entry, show)).toBe(true);
  });

  it("treats different known MAL ids as authoritative even when titles match", () => {
    const entry: MatchableEntry = { id: "other", malId: "111", title: "Hōzuki's Coolheadedness" };
    expect(showRefMatches(entry, show)).toBe(false);
  });

  it("falls back to title matching when either MAL id is missing", () => {
    expect(showRefMatches({ id: "other", title: "Hozuki's Coolheadedness" }, show)).toBe(true);
  });

  it("matches punctuation and case differences in fallback titles", () => {
    expect(showRefMatches({ id: "other", title: "HOZUKI'S COOLHEADEDNESS!" }, show)).toBe(true);
  });

  it("matches accent-only differences in fallback titles", () => {
    expect(
      showRefMatches({ id: "other", title: "Hōzuki's Coolheadedness" }, { title: "Hozuki's Coolheadedness" }),
    ).toBe(true);
  });

  it("matches an English alias against the other localized title", () => {
    expect(showRefMatches({ id: "other", englishName: "Hozuki's Coolheadedness" }, show)).toBe(true);
  });

  it("does not match an unrelated title", () => {
    expect(showRefMatches({ id: "other", title: "Frieren" }, show)).toBe(false);
  });

  it("does not match when neither side has a usable title", () => {
    expect(showRefMatches({ id: "other" }, { id: "anilist-123" })).toBe(false);
  });

  it("does not treat a zero MAL id as an identity", () => {
    expect(showRefMatches({ id: "other", malId: "0", title: "Different" }, { malId: "0" })).toBe(false);
  });

  it("keeps an exact id match even when optional metadata conflicts", () => {
    expect(showRefMatches({ id: "anilist-123", malId: "111", title: "Different" }, show)).toBe(true);
  });
});

describe("findWatchlistEntry", () => {
  const entries: MatchableEntry[] = [
    { id: "unrelated", title: "Frieren" },
    { id: "allanime-hash", malId: "9876", title: "Hōzuki's Coolheadedness" },
  ];

  it("finds the entry from another id namespace", () => {
    const found = findWatchlistEntry(entries, { id: "anilist-123", malId: "9876" });
    expect(found?.id).toBe("allanime-hash");
  });

  it("returns null when no entry represents the show", () => {
    expect(findWatchlistEntry(entries, { id: "anilist-999", title: "Solo Leveling" })).toBeNull();
  });

  it("returns null for an empty watchlist", () => {
    expect(findWatchlistEntry([], { id: "anilist-123" })).toBeNull();
  });
});

describe("isInWatchHistory", () => {
  it("finds history written under another id namespace", () => {
    const history: MatchableEntry[] = [{ id: "allanime-hash", malId: "9876" }];
    expect(isInWatchHistory(history, { id: "anilist-123", malId: "9876" })).toBe(true);
  });

  it("returns false when the history belongs to a different show", () => {
    const history: MatchableEntry[] = [{ id: "allanime-hash", malId: "2222" }];
    expect(isInWatchHistory(history, { id: "anilist-123", malId: "9876" })).toBe(false);
  });

  it("returns false for empty history", () => {
    expect(isInWatchHistory([], { id: "anilist-123" })).toBe(false);
  });
});
