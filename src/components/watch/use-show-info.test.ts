// The catalogue can list episodes that have not aired yet. AniList's schedule
// decides what the episode grid is allowed to offer.

import { describe, expect, it } from "vitest";
import { airedEpisodeLimit } from "./use-show-info";

describe("airedEpisodeLimit", () => {
  it("shows nothing for a series that has not been released", () => {
    expect(airedEpisodeLimit({ status: "NOT_YET_RELEASED", nextEpisode: null })).toBe(0);
  });

  it("uses the next airing episode minus one while a series is running", () => {
    expect(airedEpisodeLimit({ status: "RELEASING", nextEpisode: { episode: 24 } })).toBe(23);
    expect(airedEpisodeLimit({ status: "RELEASING", nextEpisode: { episode: 1 } })).toBe(0);
  });

  it("leaves finished and unknown shows alone", () => {
    expect(airedEpisodeLimit({ status: "FINISHED", nextEpisode: null })).toBeNull();
    expect(airedEpisodeLimit(null)).toBeNull();
    expect(airedEpisodeLimit({})).toBeNull();
  });
});
