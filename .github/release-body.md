## What's new in 0.3.17

### Fixed
- **Dubbed episodes now have subtitles**: the watch page used to turn captions off whenever you chose dub, even when the provider sent a real English track. Captions now auto-select the best English track in every mode, just like sub episodes and movies — you can still turn them off in the Subtitles tab.
- **The fake "Subtitles" track is gone**: some providers ship a thumbnail sprite sheet next to the real subtitle file. It had timing lines, so it appeared as a second caption track but showed nothing when selected. Those sprite files are now filtered out, leaving only real subtitles.
- **The website download buttons no longer 404**: they pointed at filenames pinned to an old version, so the Apple Silicon and Linux downloads broke after the next release. Every button now resolves the current installer from the latest release, and the main button picks the right one for your system — including Apple Silicon, even when the browser's user agent says Intel.
- **macOS now explains how to open an unsigned app**: the download page gives the command that clears Gatekeeper's quarantine (`xattr -cr /Applications/RiftWatch.app`) instead of only suggesting a right-click.
- The bundled JSON library was updated to a patched version after a new security advisory.
