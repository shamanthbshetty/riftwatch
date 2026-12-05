## What's new in 0.3.15

### Fixed
- **Checking for updates is fast again**: the updater no longer waits ~20 seconds when one of GitHub's CDN addresses is unreachable, so the prompt and the "Check now" button respond promptly.
- **Anime episodes start much faster when a server is failing**: the player no longer spends ~30 seconds retrying a dead stream before switching servers. Recovery retries still apply once playback has actually started.
- **Anikoto works again**: the app now offers every server Anikoto lists (not just the first one), so a server whose CDN happens to be blocked no longer takes the whole provider down with it. The app also sends the Referer the Megaplay player requires, which is what made those servers answer with an error page.
- **Anime search works for every title**: Anikoto moved its search to a different address, so shows that were not on the front page could not be found at all. The new address is used now, with the old one kept as a fallback.
- **Dubbed episodes are found again**: the dub detection looked at the whole embed address, so a server with a CDN selector in it was mistaken for a Japanese stream. The English audio track is now selected correctly when a dub is playing.
- **Broken Anikoto/Megaplay sources are filtered out before playback**: their segment hosts are sometimes blocked upstream, and the app now detects that and starts on a working server instead of stalling on the broken one.

### Changed
- The "What's new" panel in Settings now shows the changelog as formatted headings, bullet points and bold text instead of raw markdown syntax.
- Re-opening an episode you already watched is now instant: resolved sources are cached for a few minutes instead of being looked up again from every provider.
- The server list shows the real server names (for example "Anikoto VidPlay" or "Anikoto HD-2") so it is clear which one you are watching.
