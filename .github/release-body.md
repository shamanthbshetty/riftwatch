## What's new in 0.3.18

### Fixed
- **Seeking no longer leaves the video lagging behind**: jumping forward — including an automatic intro/outro skip — could stall the decoder, especially on the 1080p stream, until you paused and resumed by hand. The app now restarts the loader and re-asserts playback when a seek lands in unbuffered data, and keeps the stall watchdog armed instead of clearing it the moment the seek finishes.
- **The up-next countdown respects pause**: it used to keep counting down on wall-clock time even while the video was paused. It now freezes while paused, seeking or buffering and resumes from the same second. Dismissing the card stops it, and a one-shot guard prevents "Play now" and the countdown from skipping two episodes.
- **The up-next card appears at the right time**: the old "last 8%" rule showed it two minutes early on an episode and about fourteen minutes early on a film. The window is now capped at the last 45 seconds.
- **Dubbed episodes can use the full English subtitles**: dub providers usually ship only a title-card caption. The complete English track from the sub streams of the same episode is now offered as a labelled alternative, so you can pick it in the Subtitles tab. Timing may differ slightly from the dub encode; the Timing correction slider is there for that.
- **More English subtitle tracks are recognised**: providers often send garbled language labels, so valid English files were dropped from the picker. Language is now also detected from the subtitle text itself, duplicates are removed, and each track from another server is labelled with its source.

### Changed
- The up-next countdown never displays a negative number of seconds.
