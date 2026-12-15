## What's new in 1.1.22

### Fixed

- **The buffering wheel now clears as soon as you pause**: it only appears when the playhead is genuinely stuck, and pausing cancels the recovery ladder instead of quietly resuming the episode behind your back.
- **Scrub previews are ready before you hover**: thumbnails are captured once when the episode loads, so sweeping the time bar shows frames instantly without fetching a new segment for every position.
- **Catalogue-only "specials" no longer appear as dead episodes**: entries such as Episode 0 and 13.5 that no provider actually hosts are filtered from the episode list and the counts, so `SUB (25)` matches the 25 buttons you can actually play.
- **Rewinding to the start no longer freezes at 0:00**: seeking back into the first seconds now lands just inside the first segment and nudges the loader if the first frame stays stuck, instead of sitting frozen.

### Changed

- **Playback settings carry over to the next episode**: speed, quality, subtitle track and sync offset, volume and mute are remembered across episodes and anime instead of resetting on every source change.
