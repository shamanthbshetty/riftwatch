## What's new in 1.2.1

### Fixed

- **The updater works for all platforms again** after correcting the v1.2.0 asset names and `latest.json` platforms.
- **Telemetry is active in published builds** so Privacy no longer reports a missing endpoint.
- **Storage settings are cleaner**: “Copy downloads path” is removed and the Open button now glows on hover like Import.

## What's new in 1.2.0

### New

- **Anonymous unique-install telemetry**: RiftWatch now records a random installation ID and platform for unique Windows, macOS and Linux counts. No title, watch history, file path or name is collected. You can turn it off in Settings → Privacy.
- **Movie and anime detail improvements**: anime details now show the catalogue fields in a clean record, limit them to three genres, and include the poster beside the title. “More Like This” now matches the rest of the movie detail page.
- **New filter pagination**: filtered catalogue pages use a compact numbered pager instead of “Load more”, while the 2/3/4-column choice is remembered and resets for each new search.

### Fixed

- **The top navigation stays in place**: switching between Anime, Movies, Watchlist and Library no longer shifts it sideways as scrollbars appear or disappear.
- **The Privacy toggle is fixed**: the knob stays fully inside the switch and no longer overlaps or escapes the track.
- **Trailer close buttons no longer cover YouTube controls**: they sit above the video, clear of YouTube's settings gear.
- **Tutorial Skip works**: the unusable X has been replaced with a real Skip button.
- **Unreleased episodes stay hidden**: anime grids stop at the latest episode confirmed by the airing schedule.
- **Danger Zone is now last**: Settings places destructive actions after What's New.
- **Downloads are protected against duplicates**: a saved episode shows “Already downloaded” and can't be downloaded again.
- **Download progress is stable and honest**: totals stop jumping, never fall below bytes saved, and HLS episodes remain one merged file with a tiny playlist index.
