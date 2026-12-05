## What's new in 0.3.13

### Fixed
- **English subtitles are now picked automatically**: the player chooses the first genuinely English track instead of whatever the provider happened to list first, which was often Arabic or a Forced variant.
- **Subtitle languages are now tagged correctly**: tracks were being labelled with invalid language codes (`eng`, `ara`, `ger`), and some providers marked every track as English. English, Arabic, German, Spanish and the rest are now identified properly, and a track with an unknown language no longer pretends to be English.
- **Empty subtitle files are no longer offered**: a track whose file contains no actual subtitles is dropped when the episode loads, so pressing CC can no longer select a track that shows nothing.
- **The CC button now turns on the English track** rather than the first one in the list.
- **The movies page no longer jumps when the featured films load**: the featured area reserves its full height from the first frame, exactly like the anime page, so the rails below stay put instead of snapping down half a screen.
- **The update prompt no longer takes over the app**: it is a small corner card instead of a full-screen modal, so it never interrupts what you are watching.
- **Installing an update now asks for confirmation**: a single stray click can no longer replace the running app — the prompt asks first, and you can cancel.
- **"Check now" in Settings brings the update prompt back**: choosing Later on the startup prompt no longer hides updates for the rest of the session.
- **The updater installs the release it already showed** instead of asking GitHub a second time, which could fail with "No update available".
- **The web build no longer calls the desktop updater**, which previously threw on every page load.
- **Updating no longer breaks the taskbar pin**: the app now uses the same Windows app identity as its shortcut, so the pinned icon stays pinned instead of a second one appearing that you had to unpin and re-pin.

### Changed
- **Release notes now appear inside the update prompt** and are shown as plain text instead of raw markdown.
- **The update prompt shows the changelog for the release it is offering**, falling back to the published release notes when the update feed does not carry them.
- **The update prompt shows download progress** with a percentage while the installer is downloading, instead of an indefinite spinner.
