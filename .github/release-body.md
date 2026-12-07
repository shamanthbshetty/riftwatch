## What's new in 0.3.16

### Added
- **Movies and TV shows no longer depend on TMDB alone**: when TMDB is missing a key, blocked, rate limited or simply has no match, the app answers from independent providers instead — Cinemeta for movies and series, TVMaze for shows and their episode lists, and Wikidata to bridge a title to the number the stream providers need. Search, details, seasons, episodes, trailers, artwork and recommendations all keep working.
- **A title keeps its identity wherever it came from**: a movie found through a fallback provider is marked with its own ID (`imdb:tt0111161`, `tvmaze:169`), so the watchlist, the history and the resume position never mix two spellings of the same title up. A plain number still always means TMDB.
- **Every provider endpoint can be pointed at a mirror** through `CINEMETA_BASE_URL`, `TVMAZE_BASE_URL` and `WIKIDATA_BASE_URL`, and `/health` reports which sources are currently active.

### Changed
- **The video player settings menu has a new compact design**: quality, speed and subtitles now live in a smaller popover that takes up less of the video.
- **Playback speed now uses a slider**: drag the bar or click anywhere on it to choose a speed from 0.25× to 2×.
- **Subtitle timing is easier to adjust**: the timing correction control is now a compact slider as well.
- **The update check and the anime skip times now go through the local backend**: the webview can no longer be blocked from reaching GitHub or AnimeSkip directly.

### Fixed
- Pressing Escape now closes the player settings even when the speed or subtitle timing slider is focused.
- **The player no longer hops to another server while an episode is playing fine**: a recovered network hiccup used to eat the recovery budget for the whole episode, so three unrelated blips were enough to abandon a healthy server. The budget now covers consecutive failures only, and a stalled stream is recovered by restarting the loader instead of tearing the HLS session down.
- The server you picked is kept when a stream is re-resolved, and a provider that drops out of the list no longer makes the player jump to the first entry.
- A slow or unreachable provider no longer stalls the whole app: requests are paced, retried with a backoff, cached for a short while and temporarily bypassed when a service keeps failing.
