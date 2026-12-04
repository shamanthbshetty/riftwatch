## What's new in 0.3.13

### Fixed
- **English subtitles are now picked automatically**: the player chooses the first genuinely English track instead of whatever the provider happened to list first, which was often Arabic or a Forced variant.
- **Subtitle languages are now tagged correctly**: tracks were being labelled with invalid language codes (`eng`, `ara`, `ger`), and some providers marked every track as English. English, Arabic, German, Spanish and the rest are now identified properly, and a track with an unknown language no longer pretends to be English.
- **Empty subtitle files are no longer offered**: a track whose file contains no actual subtitles is dropped when the episode loads, so pressing CC can no longer select a track that shows nothing.
- **The CC button now turns on the English track** rather than the first one in the list.
- **"Check now" in Settings brings the update prompt back**: choosing Later on the startup prompt no longer hides updates for the rest of the session.
- **The updater installs the release it already showed** instead of asking GitHub a second time, which could fail with "No update available".
- **The web build no longer calls the desktop updater**, which previously threw on every page load.

### Changed
- **Release notes now appear inside the update prompt** and are shown as plain text instead of raw markdown.
- **The update prompt shows the changelog for the release it is offering**, falling back to the published release notes when the update feed does not carry them.
