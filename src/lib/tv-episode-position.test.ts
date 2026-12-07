import { describe, expect, it } from "vitest";
import {
  mapAbsoluteEpisode,
  newestProviderEpisode,
  resolveEpisodePosition,
  type TVDetailsLike,
} from "./tv-episode-position";

const SEASONS = [
  { season_number: 1, episode_count: 7 },
  { season_number: 2, episode_count: 13 },
];

describe("mapAbsoluteEpisode", () => {
  it("maps an absolute index onto the season it falls into", () => {
    expect(mapAbsoluteEpisode(SEASONS, 1)).toEqual({ season: 1, episode: 1 });
    expect(mapAbsoluteEpisode(SEASONS, 7)).toEqual({ season: 1, episode: 7 });
    expect(mapAbsoluteEpisode(SEASONS, 8)).toEqual({ season: 2, episode: 1 });
    expect(mapAbsoluteEpisode(SEASONS, 20)).toEqual({ season: 2, episode: 13 });
  });

  it("falls back to season 1 when the sizes are unknown", () => {
    expect(mapAbsoluteEpisode([], 4)).toEqual({ season: 1, episode: 4 });
    expect(mapAbsoluteEpisode(undefined, 4)).toEqual({ season: 1, episode: 4 });
  });
});

describe("newestProviderEpisode", () => {
  it("picks the highest numbered regular episode", () => {
    const details: TVDetailsLike = {
      episodes: [
        { season_number: 1, episode_number: 1 },
        { season_number: 2, episode_number: 13, air_date: "2010-04-25" },
        { season_number: 1, episode_number: 7 },
      ],
    };
    expect(newestProviderEpisode(details)).toEqual({ season: 2, episode: 13, airDate: "2010-04-25" });
  });

  it("ignores specials and entries without numbers", () => {
    const details: TVDetailsLike = {
      episodes: [
        { season_number: 0, episode_number: 5 },
        { season_number: 1, episode_number: null },
        { season_number: 1, episode_number: 3 },
      ],
    };
    expect(newestProviderEpisode(details)).toEqual({ season: 1, episode: 3, airDate: undefined });
  });

  it("returns null without an episode list", () => {
    expect(newestProviderEpisode(null)).toBeNull();
    expect(newestProviderEpisode({ episodes: [] })).toBeNull();
  });
});

describe("resolveEpisodePosition", () => {
  it("prefers the source's last aired episode", () => {
    const details: TVDetailsLike = {
      last_episode_to_air: { season_number: 3, episode_number: 4, air_date: "2024-05-01" },
      episodes: [{ season_number: 5, episode_number: 1 }],
    };
    expect(resolveEpisodePosition(details, 1)).toEqual({ season: 3, episode: 4, airDate: "2024-05-01" });
  });

  it("derives the position from the provider episode list", () => {
    const details: TVDetailsLike = {
      seasons: SEASONS,
      episodes: [
        { season_number: 1, episode_number: 1 },
        { season_number: 2, episode_number: 13, air_date: "2010-04-25" },
      ],
    };
    expect(resolveEpisodePosition(details, 21)).toEqual({ season: 2, episode: 13, airDate: "2010-04-25" });
  });

  it("falls back to the absolute counter when nothing else is known", () => {
    expect(resolveEpisodePosition({ seasons: SEASONS }, 8)).toEqual({ season: 2, episode: 1 });
    expect(resolveEpisodePosition(null, 8)).toEqual({ season: 1, episode: 8 });
  });

  it("ignores an incomplete last-episode record", () => {
    const details: TVDetailsLike = {
      last_episode_to_air: { season_number: 3 },
      episodes: [{ season_number: 1, episode_number: 2 }],
    };
    expect(resolveEpisodePosition(details, 1)).toEqual({ season: 1, episode: 2, airDate: undefined });
  });
});
