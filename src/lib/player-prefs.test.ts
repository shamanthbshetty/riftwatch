import { beforeEach, describe, expect, it } from "vitest";

import { captionKey, getPlayerPrefs, setPlayerPrefs } from "./player-prefs";

beforeEach(() => localStorage.clear());

describe("player prefs", () => {
  it("returns sane defaults when nothing was saved", () => {
    expect(getPlayerPrefs()).toEqual({
      speed: 1,
      quality: null,
      captionLang: null,
      captionOffset: 0,
      volume: 1,
      muted: false,
    });
  });

  it("keeps a chosen preference across fresh reads (episode/anime navigation)", () => {
    setPlayerPrefs({ speed: 1.75, quality: "1080p", captionLang: "en", captionOffset: 1.5, volume: 0.4, muted: true });
    expect(getPlayerPrefs()).toEqual({
      speed: 1.75,
      quality: "1080p",
      captionLang: "en",
      captionOffset: 1.5,
      volume: 0.4,
      muted: true,
    });
  });

  it("merges patches instead of replacing every preference", () => {
    setPlayerPrefs({ speed: 1.5 });
    setPlayerPrefs({ volume: 0.25 });
    expect(getPlayerPrefs().speed).toBe(1.5);
    expect(getPlayerPrefs().volume).toBe(0.25);
  });

  it("clamps out-of-range and ignores corrupt values", () => {
    localStorage.setItem("rw:player-prefs", JSON.stringify({ speed: 99, volume: -2, captionOffset: 500, quality: 7 }));
    const prefs = getPlayerPrefs();
    expect(prefs.speed).toBe(2);
    expect(prefs.volume).toBe(0);
    expect(prefs.captionOffset).toBe(60);
    expect(prefs.quality).toBeNull();

    localStorage.setItem("rw:player-prefs", "{not json");
    expect(getPlayerPrefs().speed).toBe(1);
  });

  it("identifies a subtitle track by language code, falling back to its label", () => {
    expect(captionKey({ label: "English", srclang: "en" })).toBe("en");
    expect(captionKey({ label: "English (CC)" })).toBe("english (cc)");
  });
});
