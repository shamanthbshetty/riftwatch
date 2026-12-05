## What's new in 0.3.15

### Fixed
- **Checking for updates is fast again**: the updater no longer waits ~20 seconds when one of GitHub's CDN addresses is unreachable, so the prompt and the "Check now" button respond promptly.
- **Anime episodes start much faster when a server is failing**: the player no longer spends ~30 seconds retrying a dead stream before switching servers. Recovery retries still apply once playback has actually started.
