# Changelog

All notable changes to RiftWatch are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
project uses [semantic versioning](https://semver.org/spec/v2.0.0.html).

Each release page on GitHub carries the same notes, and the in-app update prompt
shows them. The notes for the next release are written in
`.github/release-body.md` before the tag is pushed, so the release page, the
updater feed (`latest.json`) and this file never drift apart.

## [1.3.0] - 2026-12-30

### New

- **Custom Windows titlebar**: 40 px in-app bar with Back, Minimize, Maximize/Restore and Close, a right-click window menu, a section label, and focus dimming; macOS and Linux keep native decorations.
- **1080p movies and TV**: movie and episode streams now use the 1080p embed servers instead of the broken/low-res direct stream. The custom video player remains for anime and offline Library playback.
- **Better subtitle handling**: auto-generated captions rank below human-authored tracks, and CP1252 subtitle files are transcoded correctly.

### Fixed

- **Continue Watching resumes from the saved position** instead of restarting at 0:00.
- **Auto-next and Continue Watching load faster**: stream cache TTL raised from 10 minutes to 1 hour.
- **Auto-skip re-arms after rewinding** past an intro/outro interval.
- **Window state restores reliably**: maximized and saved geometry restore correctly, off-screen positions fall back to centered, and app-wide scrollbars are hidden without breaking scrolling.

## [1.2.2] - 2026-12-22

### Fixed

- **Idle CPU spikes are gone**: spotlight auto-rotation now pauses whenever the window is unfocused, hidden or minimized instead of waking the renderer every 6 seconds.

## [1.2.1] - 2026-12-20

### Fixed

- **The updater feed lists all platforms again**: v1.2.0 asset names are corrected and `latest.json` contains Windows, macOS and Linux installer entries.
- **Telemetry is configured in published builds**: release CI now supplies the public Cloudflare telemetry URL, so Settings no longer says no endpoint is configured.
- **Storage settings are cleaner**: the redundant “Copy downloads path” button is gone, and the remaining Open button glows on hover like Import.

## [1.2.0] - 2026-12-20

### New

- **Optional anonymous telemetry with unique install counts**: each installation gets a random anonymous ID, and Cloudflare records unique Windows/macOS/Linux installs plus launch and download events. Titles, watch history, file paths and names are never included. The toggle is in **Settings → Privacy**.

### Fixed

- **The trailer close button no longer overlaps YouTube's settings gear**: it now sits above the video instead of on top of the embed controls.
- **The tutorial has a real Skip button** instead of the X that only closed the current step.
- **Unreleased episodes are hidden**: the episode list is capped at the last episode AniList confirms has aired, so an upcoming series no longer offers episodes that do not exist.

## [1.1.23] - 2026-12-19

### New

- **A Library for everything you downloaded**: anime, movies and TV now have their own page, split into **Anime / TV / Movies / All** tabs. Every downloaded title shows its poster, how many episodes are saved and how much space they take; open one and you get the list of downloaded episodes, each one playable offline or removable with a single click.
- **Downloads land in dedicated folders**: the app keeps everything under its own `downloads` folder with separate `anime`, `movies` and `tv` directories plus a `posters` cache, and a `library.json` manifest that records every file. **Settings → Storage & Downloads** shows the exact paths, the item/episode/size totals, and can open or copy them.
- **Download progress lives in the corner**: a percentage ring appears while files download; click it for per-title progress, or double-click to open the Library. It disappears when the last download finishes.
- **Pick the quality before you save**: the download button in the player opens a quality sheet listing the levels the current stream actually offers (720p, 1080p, 3000k, …) plus "Auto / source default", so the saved file matches what you were watching.
- **Updates show their size first**: the update card now states how large the download is before you click, and one click installs it — no second confirmation.

### Fixed

- **Switching Library tabs no longer feels like a reload**: moving between Anime, TV, Movies and All used to navigate the app, which blanked the grid for a moment ("Loading library…") and repainted every card. The tab now changes in place, and the artwork is already there when the new tab appears.
- **The top tabs switch without refreshing the whole page**: Anime, Movies, Watchlist and Library used to reload the app (and flash the navigation bar) because the static build's route requests missed their RSC payloads. Navigation now resolves correctly so the bar stays put and the new page appears in place.
- **Download progress only moves forward**: the percentage no longer jumps back and forth when a large segment arrives — it holds steady and keeps climbing until the file is done.
- **The download indicator is a clean ring**: the wavy animation is gone; the corner dock now shows a circular progress arc with the number of downloads in the middle.
- **The "Up next" card no longer covers playback settings**: opening the settings or download sheet makes the card step aside instead of floating over the panel you are using.
- **The download dock stays quiet on hover**: no red outline or native tooltip pops up on the corner progress ring.
- **The download dock shows progress, not a count**: the ring displays the percentage; click it to see every title still downloading with its own bar, and double-click to open the Library.
- **Download size stays stable and honest**: progress measures the real stream after a few segments arrive, then freezes the estimate; it never reports a total smaller than the bytes already saved.
- **The download size is never smaller than the file**: the size of a stream is only known once it has arrived, and the old estimate came from the first segment alone, so a longer episode showed "177 MB of 164 MB" and a percentage over 100. The total is now measured from the segments themselves and never drops below the bytes already on disk.
- **An episode that is already saved says so**: the download button turns into a tick, the player reports "Already downloaded" and the episode is not downloaded a second time.
- **Dragging a poster rail no longer opens the card**: the click a drag leaves behind is swallowed before it can navigate, including by the app's dynamic-route interceptor.
- **Dragging the hero banner no longer opens the title**: the large carousel at the top of the page has its own drag handling, and a swipe across it used to open the "Watch now" link underneath. A plain click still works.
- **The X button actually closes the details panel**: it used to fall back to showing the first title again, so the panel never really closed.
- **A deleted download leaves the Library**: a title whose file was removed outside the app no longer sticks around as a card that opens an empty player.
- **The app stops burning CPU while it sits idle**: the notification badge used to loop a shadow animation forever, which kept the browser painting frames around the clock even when nothing on screen changed. The glow now plays once when the count changes, and every animation is paused while the window is hidden. The app now watches the native window state too — WebView2 keeps a minimized window's page marked "visible", so this was the reason a hidden app kept painting frames and holding on to memory.
- **HLS progress no longer jumps to 100% early**: the download begins without a guessed total, measures the actual bytes and duration after a few segments, then keeps a stable total as it continues.
- **The Library shows what is already on disk**: the page loads the saved list when it opens, so episodes downloaded earlier are there instead of an empty shelf.
- **Failed downloads are not silent**: the player says why a download stopped instead of leaving the dock spinning.
- **Library posters always show**: artwork is copied into the library when a title is saved and served from there, and the original address is kept as a fallback, so a poster never turns into a blank tile.
- **The download and update icons no longer look alike**: saving uses a "save to disk" arrow, the update prompt uses a refresh arrow.
- **An episode that is already saved says so**: the download button becomes a disabled checkmark and prevents a duplicate download.
- **The download indicator no longer sticks around**: a finished (or failed) download clears the dock instead of leaving an empty button in the corner.

### Changed

- **An episode is one file, not hundreds of pieces**: a saved HLS episode used to land as a folder full of `seg_00000.ts` chunks next to a playlist. The segments are now joined into a single video file (`EP13-dub.ts`) and the playlist is a small index that points at the parts of it. The folder now holds the video you can open in any player plus one tiny `.m3u8` file.
- **Download folders are named after the title**: they used to carry the database id as well (`Fairy Tail [adh14322DHH4*&!@#]`). The folder is now simply `Fairy Tail`; two different titles with the same name are kept apart with a ` (2)` suffix instead of overwriting each other.
- **The storage settings show one folder**: everything you download lives in a single folder (`…\com.riftwatch.app\downloads`), so the settings no longer list the anime, movies and TV sub folders separately - one path to open, one path to copy.
- **RiftWatch uses far less memory**: only the spotlight image you are looking at stays in memory instead of all seven at once, and a window that has been left in the background hands its pages back to Windows instead of holding on to them for hours.
- **The top navigation no longer jumps**: switching between Anime, Movies, Watchlist and Library keeps the same fixed position instead of snapping sideways when a page gains or loses the scrollbar.
- **The movie detail recommendations fit the rest of the page**: “More Like This” now uses the shared section header, page gutters, and consistent movie cards and rail.
- **The background update check stays quiet**: a failed check during startup no longer throws a red error card at you; only an explicit "Check now" in Settings reports a problem.

## [1.1.22] - 2026-12-15

### Fixed

- **The buffering wheel now clears as soon as you pause**: it only appears when the playhead is genuinely stuck, and pausing cancels the recovery ladder instead of quietly resuming the episode behind your back.
- **Scrub previews are ready before you hover**: thumbnails are captured once when the episode loads, so sweeping the time bar shows frames instantly without fetching a new segment for every position.
- **Catalogue-only "specials" no longer appear as dead episodes**: entries such as Episode 0 and 13.5 that no provider actually hosts are filtered from the episode list and the counts.
- **Rewinding to the start no longer freezes at 0:00**: seeking back into the first seconds now lands just inside the first segment and nudges the loader if the first frame stays stuck, instead of sitting frozen.

### Changed

- **Playback settings carry over to the next episode**: speed, quality, subtitle track and sync offset, volume and mute are remembered across episodes and anime instead of resetting on every source change.

## [1.1.21] - 2026-12-14

### Fixed

- **The buffering spinner now appears when playback really is stuck**: an HLS fragment can time out while the browser still reports enough data to avoid a `waiting` event. The player now watches the playhead clock as well, so a frozen frame always shows the wheel and clears it again once playback resumes.
- **Scrub thumbnails follow the pointer**: hovering quickly across the time bar used to keep postponing the seek and leave the first hovered frame on screen. Hover positions are now throttled with the latest position winning, the first hover survives metadata still loading, and a stale thumbnail is cleared while the new one decodes.
- **Auto-advance loads the next episode immediately**: the next episode's source list and route are warmed while the up-next card is counting down, instead of being resolved from scratch after the countdown expires.

## [1.1.20] - 2026-12-12

### Changed

- **The tour is built on a battle-tested library**: the hand-drawn coach marks were replaced with [react-joyride](https://github.com/gilbarbara/react-joyride) (MIT, React 19 compatible). The spotlight, the tooltip and the arrowhead are now drawn by the library, so the arrow is properly proportioned and stops short of the highlight ring instead of stabbing into it. Keyboard navigation, screen-reader labels and a focus trap came with the swap.
- **Settings no longer has a Help & Tutorial section**: it was redundant next to the **?** button in the nav bar, which stays the way to replay the tour at any time.

### Fixed

- **The tour still appears exactly once**: it opens the first time you launch the app and never again on later updates. Replay it whenever you like from **?** in the nav bar.
- **Dub-only series no longer report "No sources found"**: some shows are indexed upstream with a dub server block but no sub block (Shin Chan, for example), so a sub request errored out even though episodes were playable. Sub now falls back to the dubbed streams, clearly labelled in the server list.

## [1.1.19] - 2026-12-11

### New

- **A quick animated tour**: first launch opens a six-step tour that spotlights the real controls — search (Ctrl+K), the EN/JP title toggle, your watchlist and Settings — with a curved arrow that sweeps in from each caption card. Reopen it any time from the ? button in the nav bar or **Settings → Replay tour**. Keyboard friendly (arrows/Esc) and respects reduced-motion.

### Fixed

- **The EN/JP title toggle now applies everywhere**: "You might like" recommendations and Continue Watching ignored the title-language setting, so Japanese (romaji) titles showed up even with English selected. Both rails now respect the toggle.

### Changed

- **Settings shows your current version**: a "Current version: 1.1.18" line under Software Update, read straight from the app bundle — no network check needed to confirm where you stand.
- **What's New is just a brief**: it now shows a one-line summary with a link to the full release notes, instead of dumping the entire GitHub body into a scroll box.

## [1.1.18] - 2026-12-09

### Fixed

- **Seeking no longer leaves the video lagging behind**: jumping forward — including an automatic intro/outro skip — could stall the decoder, especially on the 1080p stream, until you paused and resumed by hand. The app now restarts the loader and re-asserts playback when a seek lands in unbuffered data, and keeps the stall watchdog armed instead of clearing it the moment the seek finishes.
- **The up-next countdown respects pause**: it used to keep counting down on wall-clock time even while the video was paused. It now freezes while paused, seeking or buffering and resumes from the same second. Dismissing the card stops it, and a one-shot guard prevents "Play now" and the countdown from skipping two episodes.
- **The up-next card appears at the right time**: the old "last 8%" rule showed it two minutes early on an episode and about fourteen minutes early on a film. The window is now capped at the last 45 seconds.
- **Dubbed episodes can use the full English subtitles**: dub providers usually ship only a title-card caption. The complete English track from the sub streams of the same episode is now offered as a labelled alternative, so you can pick it in the Subtitles tab. Timing may differ slightly from the dub encode; the Timing correction slider is there for that.
- **More English subtitle tracks are recognised**: providers often send garbled language labels, so valid English files were dropped from the picker. Language is now also detected from the subtitle text itself, duplicates are removed, and each track from another server is labelled with its source.

### Changed

- The up-next countdown never displays a negative number of seconds.

## [1.1.17] - 2026-12-08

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

## [1.1.16] - 2026-12-07

### Added

- **Movies and TV shows no longer depend on TMDB alone**: when TMDB is missing a key, blocked, rate limited or simply has no match, the app answers from independent providers instead — Cinemeta for movies and series, TVMaze for shows and their episode lists, and Wikidata to bridge a title to the number the stream providers need. Search, details, seasons, episodes, trailers, artwork and recommendations all keep working.
- **A title keeps its identity wherever it came from**: a movie found through a fallback provider is marked with its own ID (`imdb:tt0111161`, `tvmaze:169`), so the watchlist, the history and the resume position never mix two spellings of the same title up. A plain number still always means TMDB.
- **Every provider endpoint can be pointed at a mirror** through `CINEMETA_BASE_URL`, `TVMAZE_BASE_URL` and `WIKIDATA_BASE_URL`, and `/health` reports which sources are currently active.

### Changed

- **The video player settings menu has a new compact design**: quality, speed and subtitles now live in a smaller popover that takes up less of the video.
- **Playback speed now uses a slider**: drag the bar or click anywhere on it to choose a speed from 0.25× to 2×.
- **Subtitle timing is easier to adjust**: the timing correction control is now a compact slider as well.
- **The update check and the anime skip times now go through the local backend**: the webview can no longer be blocked from reaching GitHub or AnimeSkip directly.

### Fixed

- Pressing Escape now closes the player settings even when the speed or subtitle timing slider is focused.
- **The player no longer hops to another server while an episode is playing fine**: a recovered network hiccup used to eat the recovery budget for the whole episode, so three unrelated blips were enough to abandon a healthy server. The budget now covers consecutive failures only, and a stalled stream is recovered by restarting the loader instead of tearing the HLS session down.
- The server you picked is kept when a stream is re-resolved, and a provider that drops out of the list no longer makes the player jump to the first entry.
- A slow or unreachable provider no longer stalls the whole app: requests are paced, retried with a backoff, cached for a short while and temporarily bypassed when a service keeps failing.

## [1.1.15] - 2026-12-05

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

## [1.1.14] - 2026-12-05

### Fixed

- **Movies and TV shows now play in the RiftWatch player**, the same one used for anime — with the custom seek bar, saved position, subtitle menu, keyboard shortcuts and picture-in-picture — instead of a third-party embed.
- **English subtitles are now selected automatically for movies and TV too**: the provider's language names are detected and tagged properly, so English is picked first instead of whatever track happened to be listed first.
- **Movie and TV subtitles now work at all in the custom player**: the language tag was being dropped between the backend and the player.
- **Movie and TV streams are served through the local proxy**, so playback no longer depends on a third-party player's availability or CORS rules.
- **The back arrow on a TV show's watch page returns to that show**, instead of opening the unrelated movie that happens to share its TMDB ID.

### Changed

- **The best available quality is chosen automatically**, up to 1080p when the title offers it.
- **Iframe embeds are kept as a fallback** for titles where no direct stream is available.

## [1.1.13] - 2026-12-05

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

## [1.1.12] - 2026-12-04

### Fixed

- **The update prompt now looks like RiftWatch**: the native operating-system dialog has been replaced with a themed in-app popup that matches the rest of the app, shows the new version and its release notes, and offers **Install now** and **Later**.

### Changed

- **Settings now has a Software Update section**: use **Check now** to look for a newer release at any time, and **Install update** to apply it. This is the permanent way to update if you previously chose **Later** on the startup prompt.

## [1.1.11] - 2026-12-04

### Fixed

- **Home page no longer jumps while loading**: the Featured hero reserves its full 520px height and the "You might like" rail reserves its height from the first frame, so sections below stay put instead of snapping down when data arrives.

### Improved

- **Episode metadata loads much faster**: the full response is now cached to disk. The first visit takes ~0.5s; revisits and app restarts are ~0.05s.

## [1.1.10] - 2026-12-04

### Fixed

- **Fool Night and similar titles now play real dub**: some providers put Japanese and English audio in one HLS file instead of separate files. These were previously rejected as fake dubs and fell back to "Japanese audio". The player now selects the English audio track automatically.
- **Anikoto sources load reliably**: provider timeout raised from 10s to 20s so slow mirrors no longer return zero sources.
- **Home page, anime details and Advanced Search no longer get stuck loading**: restored the original working fetch transport (the Advanced Search hang was caused by `useSearchParams` suspension, not the fetch), injected the backend port into the page, and enabled CORS Private Network Access so the webview can reach the sidecar.
- **Instant app reopen**: AniList responses are cached to disk with async writes, so restarting no longer re-fetches everything or hits rate limits.
- **Airing schedule auto-retries** on AniList rate limits (429) instead of showing an error panel.

### Changed

- **TV Short titles removed** from browse, schedule, trending, spotlight and all rails.
- Episode range filter is now **inclusive**.
- The window opens **directly at the saved size** (no small-to-large flash).
- Filter buttons now use the app's **red accent** instead of hardcoded blue.
- All filter controls were verified end-to-end.

## [1.1.9] - 2026-12-02

New in 1.1.9:

- **Home page & details no longer stuck loading** — restored original fetch transport (useSearchParams suspension was the actual Advanced Search bug, not the fetch)
- **Sidecar port injected into HTML** — frontend never waits on IPC to discover the backend port
- **CORS Private Network Access enabled** — WebView2 now allows direct http://127.0.0.1 requests
- **Airing schedule auto-retries** on 429 (rate limit) instead of showing error panel
- **Backend cache persisted to disk** — instant app startup after first launch, no 429 storms
- **Async cache writes** — no more synchronous disk I/O blocking API responses
- **TV Short titles removed** from all rails (browse, schedule, trending, spotlight, etc.)
- **Episode range now inclusive** (AniList strict inequalities shifted by ±1)
- **Window opens at saved size** (no small→big flash)
- **Filter buttons use red accent** instead of hardcoded blue
- **All filter controls verified end-to-end** with URL sync
- **Reduced 'You might like' API calls** from 6 to 3

## [1.1.8] - 2026-12-01

New in 1.1.8:

- Advanced Search no longer gets stuck on skeleton cards (removed useSearchParams suspension; sidecar port injected into HTML so no IPC round-trip)
- Sidecar calls use XHR instead of Tauri's overridden fetch, which was hanging on every /api request
- Filter buttons use the app's red accent instead of hardcoded blue
- TV Short titles removed from search and all rails
- All filter controls verified end-to-end; episode range is now inclusive
- Port discovery and fetches are time-bounded so a slow sidecar can never freeze the UI

## [1.1.7] - 2026-12-01

New in 1.1.7:

- Advanced Search no longer gets stuck on skeleton cards: removed the useSearchParams suspension that could hang the static Tauri export indefinitely
- Port discovery is now time-bounded (3s max) so a slow sidecar can never freeze every /api call
- All filter controls verified end-to-end: genre multi-select, season, year, type, status, language, rating, source, episode range (inclusive), sort, exclude-my-list, search, Filter, Clear, Load more, column views

## [1.1.6] - 2026-12-01

New in 1.1.6:

- Browse & Filter no longer gets stuck loading: requests time out and show a Retry button, and filter changes avoid a router navigation that could hang the static build
- Every filter now applies correctly: genre multi-select, season, year, type, status, language, rating, source, episode range (inclusive), sort, exclude-my-list and search
- Load more and the 2/3/4 column controls verified working

## [1.1.5] - 2026-11-30

New in 1.1.5:

- EN / romaji title switch in the top bar (hidden on movies); JP now means romaji, not Japanese script
- Advanced search with custom filter controls, opened by the Filter button in search
- Latest Episodes rail with rank left / rating right; Upcoming and Top Anime sections removed
- Verified episode and audio: fake dubs and shared placeholder streams are rejected; no-dub cases fall back to clearly labelled Japanese audio
- Poster fallback tile and sidecar image proxy so covers load correctly
- Adult titles filtered from airing data

## [1.1.4] - 2026-11-29

### New

- **macOS and Linux installers are here**: every release now ships a Windows installer, a macOS disk image for Intel and Apple Silicon and a Linux AppImage, all built by the same release pipeline.
- **The landing page was rewritten**: it now says plainly what RiftWatch is and does instead of using stock hero-copy, and it uses the real RiftWatch logo instead of a placeholder.
- **Links no longer look like links**: the default underlines are gone, so the page reads like a page and not like a list of blue text.

### Changed

- **The Linux build no longer needs OpenSSL**: the Tauri crate switched to rustls, so the AppImage builds on a clean Linux runner without extra system packages.
- **macOS notarization is wired up**: the release workflow signs and notarizes the macOS builds as soon as the Apple Developer credentials are available.

## [1.1.3] - 2026-11-29

New in 1.1.3:

- Latest Episodes and Upcoming Anime rails; Day/Week/Month top anime
- Richer anime details: studios, season, aired date, duration, review count, EN/JP title toggle
- Weekly airing schedule fixed to use JST day buckets and no longer collapses to a sparse fallback
- Fool Night and other shows with missing provider episode ids now show a full episode list
- Fake 'New: N dub' notifications removed; notifications now compare actual episode numbers
- Brighter dark-mode text

## [1.1.2] - 2026-11-27

### Fixed

- **Dubbed episodes really play in dub**: a server that only served the Japanese audio was picked over the real dub, so choosing dub fell back to Japanese. Real dub sources are now preferred, and subtitles start off in dub mode.
- **The server you picked sticks**: the chosen provider is remembered when you move on to the next episode or to another show, instead of snapping back to the first entry.

## [1.1.1] - 2026-11-27

### New

- **Keyboard and media-key control**: N and P jump between episodes, and the Windows media keys work even while the app is in the background.
- **Offline downloads**: an episode can be saved straight from the player as an MP4, and a pure-Rust HLS downloader grabs the playlist and its segments without needing ffmpeg.
- **Search filters and bulk marking**: filter the search results and mark a whole season as watched in one go.
- **Automatic backups**: the app keeps five rolling snapshots of its data, so a bad write can never lose everything.
- **The window remembers where it was**: it reopens at the same size and position, with a reset button in Settings.

### Changed

- **Settings was simplified**: the Playback and Window sections are gone and "What's New" moved to the bottom, with the full release notes opening in your browser.
- **The download button moved into the player**, so saving an episode is one click away while you watch it.

### Fixed

- **The window opens centred** on launch and no longer shows the WebView2 right-click menu over the app.
- **Movie history entries keep their poster** and can be removed again.

## [1.1.0] - 2026-11-27

### New

- **RiftWatch is a desktop app now**: the web-only project became a native application built with Tauri — a real window with the Rust backend bundled next to it. The Windows installer is attached below.
- **The app updates itself**: a signed updater checks for new releases at startup and offers the install from a native prompt.
- **A release pipeline that builds every platform**: continuous integration now builds the desktop app, the web export and the Rust backend on every push, and produces signed installers.
- **"You might like" learns from your history**: the recommendations are now weighted by the genres you actually watch, using the complete watch history.
- **Episode titles are cached locally**: reopening a show no longer re-fetches the episode list every time.

### Fixed

- **Subtitles work in the desktop build**: caption tracks were dropped on the way into the app and are now passed on to the player.
- **The watch history collapses across aliases**: the same show reached through a different id (TMDB, AniList or a title alias) is one entry now, not three.
- **The trailer modal no longer leaves black pillars**: the player fills short windows and the right-hand edge no longer clips.
- **Deep links work in the packaged app**: dynamic routes are resolved from the URL, and the asset resolver serves the app shell instead of the home page.

## [1.0.2] - 2026-11-23

Fixes the mid-episode buffering stall that could hang playback until you seeked ahead and back.

## Fix

- **Video no longer dies 30 seconds into playback.** The backend shared one HTTP client with a 30-second total request timeout — and in reqwest that timeout covers the response body too. Every MP4 stream through `/api/movies/mp4-proxy` was cut mid-body at the 30s mark, so the player sat there buffering forever; skipping ahead opened a fresh connection, which is why that appeared to "fix" it.
  - Media downloads now use a dedicated streaming client: connect timeout + 25s idle-read timeout, and **no total body deadline**.
  - If the upstream connection dies, ends early, or goes silent, the proxy resumes from the last byte sent with a fresh `Range` request (up to 6 reconnects), keeping `Content-Length` intact for the player.
- **Cleaner player fallback.** After 10s with no progress the player reloads the source once at the same position, then fails over to another server. The jittery seek-ahead/seek-back hack is gone.

## Verification

- 100 MB range through the proxy: previously died at 45,043,185 bytes / 30.6s (`curl` exit 18). Now delivers all 104,857,600 bytes in 58.3s.
- Full 22:51 episode played start to finish at 6× with zero buffering gaps, then auto-advanced to episode 2.
- `npx tsc --noEmit`, `npm run lint`, and `cargo build --release` (0 warnings) are clean.

## Downloads

- `riftwatch-backend-v1.0.2-windows-x64.exe` — standalone Rust API backend for Windows x64 (6.2 MB, unsigned — SmartScreen may prompt).

```powershell
git clone https://github.com/shamanthbshetty/riftwatch.git
cd riftwatch
npm install
# add TMDB_API_KEY=your_key_here to .env.local
npm run dev
```

**Commits:** https://github.com/shamanthbshetty/riftwatch/commits/v1.0.2

## [1.0.1] - 2026-11-20

Patch release on top of v1.0.0. Fixes notification episode links and a playback regression.

## Fixes

- **Anime notifications no longer jump to "ep 1".** When a show went 0 → N available in a single sweep, the notice linked to episode 1 even though N episodes existed. Links/chips now open the latest available episode (e.g. `SUB 7`).
- **Anime notifications now carry a release date.** Each new notice shows the episode's air date under the title (`Ep 7 · Released Nov 14, 2026`). Fetched from AniList only when a notification is actually created, so the poll path stays rate-limit safe.
- **TV/movie notifications open the newest aired episode** (via TMDB `last_episode_to_air`) and show its air date, instead of the first episode the counter gained.
- **Quintuplets movie no longer plays TV episode 1.** `identity_rank` rejected a TV entry standing in for a movie request ("… Quintuplets Movie" prefix-matched the series with rank 3 and played TV S1E1). Format disagreement now returns -1; added 4 regression tests (all 7 backend tests pass).
- **Diacritic-aware title matching** preserved (`normalizes_latin_diacritics`).

## Downloads

- `riftwatch-backend-v1.0.1-windows-x64.exe` — standalone Rust API backend for Windows x64 (6.1 MB, unsigned — SmartScreen may prompt).

```powershell
git clone https://github.com/shamanthbshetty/riftwatch.git
cd riftwatch
npm install
# add TMDB_API_KEY=your_key_here to .env.local
npm run dev
```

**Commits:** https://github.com/shamanthbshetty/riftwatch/commits/v1.0.1

## [1.0.0] - 2026-11-19

# RiftWatch v1.0.0 — Initial Release

Free anime, movies and TV — no account, no sign-up. Stream sub or dub, track watchlists and download for offline viewing.

Key features:

- **Stream anime and movies** — sub and dub, with HLS playback and quality selection
- **Watchlist & Continue Watching** — never lose your place across restarts
- **EN/JP title toggle** — switch between English and original titles
- **Cross-source trailer lookup** — trailers always play in-app
- **Diacritic-aware titles** — `Shippūden` and `Pokémon` normalize to plain ASCII
- **Dark mode** — cinema-dark theme across the app
- **Auto-updater** — built-in update notifications and installs

Downloads:

- `riftwatch-backend-v1.0.0-windows-x64.exe` — the Windows x64 backend (the desktop app arrives with v1.1.0)

**Commits:** https://github.com/shamanthbshetty/riftwatch/commits/v1.0.0

[unreleased]: https://github.com/shamanthbshetty/riftwatch/compare/v1.2.2...HEAD
[1.2.2]: https://github.com/shamanthbshetty/riftwatch/compare/v1.2.1...v1.2.2
[1.2.1]: https://github.com/shamanthbshetty/riftwatch/compare/v1.2.0...v1.2.1
[1.2.0]: https://github.com/shamanthbshetty/riftwatch/compare/v1.1.23...v1.2.0
[1.1.23]: https://github.com/shamanthbshetty/riftwatch/compare/v1.1.22...v1.1.23
