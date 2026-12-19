## What's new in 1.1.23

### New

- **Offline Library for anime, movies and TV**: browse saved titles and episodes, play them offline, and remove downloads from one place.
- **Choose download quality**: select an available stream level before saving an episode.
- **Progress you can follow**: the corner ring shows a percentage; click it for each active download or double-click to open the Library.

### Fixed

- **HLS progress is accurate and stable**: the total is measured from real segments, appears after enough data arrives, then stays fixed and never falls below bytes saved.
- **Already-downloaded episodes are protected**: the player labels them as saved and disables duplicate downloads.
- **Dragging rails and spotlight banners no longer opens a title by accident**: swipes scroll or change slides; ordinary clicks still navigate.
- **Offline playback starts at the beginning**, instead of resuming an online timestamp.
- **Library and top navigation switch without a page reload or loading flash.**
- **Downloads removed outside the app disappear from the Library**, and the dock clears when a download finishes or fails.
- **Idle CPU and memory use are reduced** while RiftWatch is minimized or in the background.
- **Playback settings and the download sheet no longer get covered by the Up Next card.**

### Changed

- **HLS episodes are stored as one video file** with a small byte-range `.m3u8` index, rather than a folder of segment files.
- **Download folders use readable title names**, with a suffix only when two titles share a name.
- **Storage settings show one downloads folder path** for all saved content.
- **Movie detail recommendations share the app's standard section header, gutters and poster rail.**
