## What's new in 1.3.0

### New

- **Custom Windows titlebar**: a 40 px in-app bar with a Back button, Minimize, Maximize/Restore and Close, plus a right-click window menu showing the current section and dimming when the window loses focus. macOS and Linux keep their native decorations.
- **1080p movies and TV**: movie and episode streams now use the 1080p embed servers directly instead of the low-resolution, unreliable direct stream. The custom video player stays for anime and offline Library playback.
- **Better subtitle handling**: auto-generated/Whisper captions are ranked below human-authored tracks, and subtitle files declared as CP1252 are converted properly instead of showing garbled text.

### Fixed

- **Continue Watching resumes where you left off**: playback positions are now saved and restored under the same key, so reopening an episode no longer restarts from 0:00.
- **Auto-next and Continue Watching load faster**: resolved streams stay cached for an hour instead of ten minutes.
- **Auto-skip re-arms after rewinding**: skipping an intro or outro no longer latches for the rest of the episode once you seek back before it.
- **Window restore is reliable**: maximized and saved positions restore correctly, off-screen positions fall back to a centered window, and scrollbars are hidden across the app without breaking wheel, touch or keyboard scrolling.
