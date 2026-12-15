// The episode list the app renders must only contain episodes a stream
// provider can actually resolve.

import { describe, expect, it } from "vitest";

import { playableEpisodeNumbers } from "./playable-episodes";

describe("playableEpisodeNumbers", () => {
  it("keeps regular episodes", () => {
    expect(playableEpisodeNumbers(["1", "2", "3"])).toEqual([1, 2, 3]);
  });

  it("drops the catalogue-only specials", () => {
    // AllAnime lists episode 0 and fractional specials; the providers index
    // regular episodes by whole number.
    expect(playableEpisodeNumbers(["0", "1", "13", "13.5", "25"])).toEqual([1, 13, 25]);
  });

  it("sorts and de-duplicates", () => {
    expect(playableEpisodeNumbers(["3", "1", "3", 2])).toEqual([1, 2, 3]);
  });

  it("ignores junk values", () => {
    expect(playableEpisodeNumbers(["1", "abc", "", null as never, undefined as never])).toEqual([1]);
  });

  it("handles an empty or missing list", () => {
    expect(playableEpisodeNumbers([])).toEqual([]);
    expect(playableEpisodeNumbers(undefined)).toEqual([]);
    expect(playableEpisodeNumbers(null)).toEqual([]);
  });
});
