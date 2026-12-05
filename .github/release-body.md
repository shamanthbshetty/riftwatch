## What's new in 0.3.14

### Fixed
- **Movies and TV shows now play in the RiftWatch player**, the same one used for anime — with the custom seek bar, saved position, subtitle menu, keyboard shortcuts and picture-in-picture — instead of a third-party embed.
- **English subtitles are now selected automatically for movies and TV too**: the provider's language names are detected and tagged properly, so English is picked first instead of whatever track happened to be listed first.
- **Movie and TV subtitles now work at all in the custom player**: the language tag was being dropped between the backend and the player.
- **Movie and TV streams are served through the local proxy**, so playback no longer depends on a third-party player's availability or CORS rules.
- **The back arrow on a TV show's watch page returns to that show**, instead of opening the unrelated movie that happens to share its TMDB ID.

### Changed
- **The best available quality is chosen automatically**, up to 1080p when the title offers it.
- **Iframe embeds are kept as a fallback** for titles where no direct stream is available.
