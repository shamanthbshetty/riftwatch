// The remembered provider decides which server the player starts on.
//
// Regression guard for "it switched providers even though it was playing
// properly": a re-resolve must keep the provider that is playing, and a
// provider that dropped out of the list must not make the player hop to the
// first entry.

import { beforeEach, describe, expect, it } from "vitest";

import {
  MOVIE_SOURCE_PREF_KEY,
  SOURCE_PREF_KEY,
  indexOfSource,
  preferredSourceIndex,
  readSourcePref,
  rememberSource,
  resolveSourceIndex,
  sourceLabel,
} from "./source-pref";

const animeSources = [
  { sourceName: "Anikoto HD-2" },
  { sourceName: "Anikoto Vidstream-1" },
  { sourceName: "Aniwatch Direct" },
];

const movieSources = [{ name: "VidLink" }, { name: "VidSrc" }];

beforeEach(() => {
  localStorage.clear();
});

describe("source preference", () => {
  it("reads the provider name from either field", () => {
    expect(sourceLabel({ sourceName: "A" })).toBe("A");
    expect(sourceLabel({ name: "B" })).toBe("B");
    expect(sourceLabel({})).toBe("");
  });

  it("remembers the provider by name", () => {
    rememberSource("Aniwatch Direct", 2);
    expect(preferredSourceIndex(animeSources)).toBe(2);
  });

  it("still understands the legacy plain-name format", () => {
    localStorage.setItem(SOURCE_PREF_KEY, "Aniwatch Direct");
    expect(preferredSourceIndex(animeSources)).toBe(2);
  });

  it("keeps the remembered position when the provider is gone", () => {
    rememberSource("Gone Server", 2);
    // The provider vanished from the list: the same slot is used instead of
    // jumping back to the first entry.
    expect(preferredSourceIndex(animeSources)).toBe(2);
  });

  it("clamps the remembered position to the list", () => {
    rememberSource("Gone Server", 9);
    expect(preferredSourceIndex(animeSources)).toBe(2);
  });

  it("keeps the anime and the movie preference apart", () => {
    rememberSource("Aniwatch Direct", 2, SOURCE_PREF_KEY);
    expect(preferredSourceIndex(movieSources, MOVIE_SOURCE_PREF_KEY)).toBe(0);
    rememberSource("VidSrc", 1, MOVIE_SOURCE_PREF_KEY);
    expect(preferredSourceIndex(animeSources, SOURCE_PREF_KEY)).toBe(2);
    expect(preferredSourceIndex(movieSources, MOVIE_SOURCE_PREF_KEY)).toBe(1);
  });

  it("finds a provider by name", () => {
    expect(indexOfSource(animeSources, "Aniwatch Direct")).toBe(2);
    expect(indexOfSource(animeSources, "Nope")).toBe(-1);
    expect(indexOfSource(animeSources, "")).toBe(-1);
  });

  it("keeps the provider that is playing when the list is refreshed", () => {
    rememberSource("Anikoto HD-2", 0);
    // The stream is re-resolved and the list changed: the playing provider
    // wins over the remembered one.
    const refreshed = [{ sourceName: "Aniwatch Direct" }, { sourceName: "Anikoto HD-2" }];
    expect(resolveSourceIndex(refreshed, "Anikoto HD-2")).toBe(1);
  });

  it("falls back to the remembered provider when the playing one is gone", () => {
    rememberSource("Aniwatch Direct", 2);
    const refreshed = [{ sourceName: "Anikoto HD-2" }, { sourceName: "Animeheaven" }];
    expect(resolveSourceIndex(refreshed, "Gone Server")).toBe(1);
  });

  it("returns the first entry when nothing is remembered", () => {
    expect(preferredSourceIndex(animeSources)).toBe(0);
    expect(resolveSourceIndex(animeSources, "")).toBe(0);
    expect(readSourcePref()).toBeNull();
  });

  it("survives a broken storage value", () => {
    localStorage.setItem(SOURCE_PREF_KEY, "{not json");
    expect(preferredSourceIndex(animeSources)).toBe(0);
  });
});
