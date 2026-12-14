## What's new in 1.1.21

### Fixed

- **The buffering spinner now appears when playback really is stuck**: an HLS fragment can time out while the browser still reports enough data to avoid a `waiting` event. The player now watches the playhead clock as well, so a frozen frame always shows the wheel and clears it again once playback resumes.
- **Scrub thumbnails follow the pointer**: hovering quickly across the time bar used to keep postponing the seek and leave the first hovered frame on screen. Hover positions are now throttled with the latest position winning, the first hover survives metadata still loading, and a stale thumbnail is cleared while the new one decodes.
- **Auto-advance loads the next episode immediately**: the next episode's source list and route are warmed while the up-next card is counting down, instead of being resolved from scratch after the countdown expires.
