## What's new in 0.3.15

### Fixed
- **Checking for updates is fast again**: the updater no longer waits ~20 seconds when one of GitHub's CDN addresses is unreachable, so the prompt and the "Check now" button respond promptly.
- **Anime episodes start much faster when a server is failing**: the player no longer spends ~30 seconds retrying a dead stream before switching servers. Recovery retries still apply once playback has actually started.
- **Anikoto works again**: the app now offers every server Anikoto lists (not just the first one), so a server whose CDN happens to be blocked no longer takes the whole provider down with it. The app also sends the Referer the Megaplay player requires, which is what made those servers answer with an error page.
- **Anime search works for every title**: Anikoto moved its search to a different address, so shows that were not on the front page could not be found at all. The new address is used now, with the old one kept as a fallback.
- **Dubbed episodes are found again**: the dub detection looked at the whole embed address, so a server with a CDN selector in it was mistaken for a Japanese stream. The English audio track is now selected correctly when a dub is playing.
- **Broken Anikoto/Megaplay sources are filtered out before playback**: their segment hosts are sometimes blocked upstream, and the app now detects that and starts on a working server instead of stalling on the broken one.
- **Blocked providers are recognised sooner**: a source that answers with a "website access blocked" page instead of a video is now classified as dead, so the app switches to another server instead of waiting on it.
- **Watch history now matches titles reliably**: the text comparison used for matching a title against your history could never match anything, so entries were not recognised as already watched. Romanised and accented titles are now compared properly as well.
- **Dubs and subs no longer overwrite each other in your history**: watching the dubbed version of a show used to replace the subtitled entry instead of adding a second one.

### Changed
- The "What's new" panel in Settings now shows the changelog as formatted headings, bullet points and bold text instead of raw markdown syntax.
- Re-opening an episode you already watched is now instant: resolved sources are cached for a few minutes instead of being looked up again from every provider.
- The server list shows the real server names (for example "Anikoto VidPlay" or "Anikoto HD-2") so it is clear which one you are watching.
- **The app now keeps a log file**: the backend writes JSON logs to `%APPDATA%\com.riftwatch.app\logs\riftwatch-backend.log` on Windows, `~/Library/Logs/com.riftwatch.app/` on macOS and `~/.local/state/com.riftwatch.app/logs/` on Linux. The file rotates at 5 MiB and keeps three older copies. Settings → Diagnostics shows the path so it can be attached to a bug report.
- **Every push is checked automatically**: continuous integration now runs the linter, the type checker, the formatter check, the frontend and backend test suites, a strict clippy pass and a dependency audit on every push, and Dependabot proposes dependency updates every week.
- **The known dependency vulnerabilities are fixed**: Next.js was updated to 16.5.0 and a URL-parsing flaw in the backend's HTTP client (RUSTSEC-2026-0592) was patched. The dependency audit now reports no known vulnerabilities.
- **The code base is smaller and easier to follow**: the store, the video player, the top bar, the anime watch page, the backend's AniList client and the anime routes were split into focused modules, the whole repository now uses one formatter, and the project gained a changelog and a contribution guide.
