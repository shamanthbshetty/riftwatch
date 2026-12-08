## What's new in 0.3.17

### Fixed
- **The app no longer opens invisibly**: if RiftWatch was closed while it was minimized, the saved window position pointed off-screen with a zero size, so the next launch showed nothing at all — the app was running in the background with no window. The window state is now only saved when the window really has a size, and a position that is not on any screen falls back to a centered window.
- **Dubbed episodes now have subtitles**: the watch page used to turn captions off whenever you chose dub, even when the provider sent a real English track. Captions now auto-select the best English track in every mode, just like sub episodes and movies — you can still turn them off in the Subtitles tab.
- **The fake "Subtitles" track is gone**: some providers ship a thumbnail sprite sheet next to the real subtitle file. It had timing lines, so it appeared as a second caption track but showed nothing when selected. Those sprite files are now filtered out, leaving only real subtitles.
- **The buffering wheel no longer sits on live video**: a network hiccup or a browser "stalled" event could leave the spinner on screen while the episode kept playing. A moving playhead now clears it, and "stalled" no longer triggers the recovery ladder.
- **The website download buttons no longer 404**: they pointed at filenames pinned to an old version, so the Apple Silicon and Linux downloads broke after the next release. Every button now resolves the current installer from the latest release, and the main button picks the right one for your system — including Apple Silicon, even when the browser's user agent says Intel.
- The bundled JSON library was updated to a patched version after a new security advisory.

### Changed
- **The update prompt no longer interrupts playback**: while you are watching something, the update notice shrinks to a small icon in the bottom-left corner instead of opening a card over the video. Click it when you want the release notes and the install button.
- **Server buttons now use RiftWatch names**: Rift HD, Rift Stream, Rift Direct and so on instead of the upstream provider names. The provider underneath is unchanged, so a server you already picked is still remembered.
- **The download page has a new look**: bold display type, a cinematic hero with a single playhead animation, and quieter links with hover effects.
- **macOS explains how to open an unsigned app**: the download page gives the command that clears Gatekeeper's quarantine (`xattr -cr /Applications/RiftWatch.app`) instead of only suggesting a right-click.
