# Changelog

All notable changes to RiftWatch are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the
project uses [semantic versioning](https://semver.org/spec/v2.0.0.html).

Each release page on GitHub carries the same notes, and the in-app update prompt
shows them. The notes for the next release are written in
`.github/release-body.md` before the tag is pushed, so the release page, the
updater feed (`latest.json`) and this file never drift apart.

## [0.3.19] - 2026-12-11

### New
- **A quick animated tour**: first launch opens a six-step tour that spotlights the real controls — search (Ctrl+K), the EN/JP title toggle, your watchlist and Settings — with a curved arrow that sweeps in from each caption card. Reopen it any time from the ? button in the nav bar or **Settings → Replay tour**. Keyboard friendly (arrows/Esc) and respects reduced-motion.

### Fixed
- **The EN/JP title toggle now applies everywhere**: "You might like" recommendations and Continue Watching ignored the title-language setting, so Japanese (romaji) titles showed up even with English selected. Both rails now respect the toggle.

### Changed
- **Settings shows your current version**: a "Current version: 0.3.19" line under Software Update, read straight from the app bundle — no network check needed to confirm where you stand.
- **What's New is just a brief**: it now shows a one-line summary with a link to the full release notes, instead of dumping the entire GitHub body into a scroll box.

## [0.3.18] - 2026-12-09

### Fixed
- **Seeking no longer leaves the video lagging behind**: jumping forward — including an automatic intro/outro skip — could stall the decoder, especially on the 1080p stream, until you paused and resumed by hand. The app now restarts the loader and re-asserts playback when a seek lands in unbuffered data, and keeps the stall watchdog armed instead of clearing it the moment the seek finishes.
- **The up-next countdown respects pause**: it used to keep counting down on wall-clock time even while the video was paused. It now freezes while paused, seeking or buffering and resumes from the same second. Dismissing the card stops it, and a one-shot guard prevents "Play now" and the countdown from skipping two episodes.
- **The up-next card appears at the right time**: the old "last 8%" rule showed it two minutes early on an episode and about fourteen minutes early on a film. The window is now capped at the last 45 seconds.
- **Dubbed episodes can use the full English subtitles**: dub providers usually ship only a title-card caption. The complete English track from the sub streams of the same episode is now offered as a labelled alternative, so you can pick it in the Subtitles tab. Timing may differ slightly from the dub encode; the Timing correction slider is there for that.
- **More English subtitle tracks are recognised**: providers often send garbled language labels, so valid English files were dropped from the picker. Language is now also detected from the subtitle text itself, duplicates are removed, and each track from another server is labelled with its source.

### Changed
- The up-next countdown never displays a negative number of seconds.

## [0.3.17] - 2026-12-08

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

## [0.3.16] - 2026-12-07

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

## [0.3.15] - 2026-12-05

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

## [0.3.14] - 2026-12-05

### Fixed
- **Movies and TV shows now play in the RiftWatch player**, the same one used for anime — with the custom seek bar, saved position, subtitle menu, keyboard shortcuts and picture-in-picture — instead of a third-party embed.
- **English subtitles are now selected automatically for movies and TV too**: the provider's language names are detected and tagged properly, so English is picked first instead of whatever track happened to be listed first.
- **Movie and TV subtitles now work at all in the custom player**: the language tag was being dropped between the backend and the player.
- **Movie and TV streams are served through the local proxy**, so playback no longer depends on a third-party player's availability or CORS rules.
- **The back arrow on a TV show's watch page returns to that show**, instead of opening the unrelated movie that happens to share its TMDB ID.

### Changed
- **The best available quality is chosen automatically**, up to 1080p when the title offers it.
- **Iframe embeds are kept as a fallback** for titles where no direct stream is available.

## [0.3.13] - 2026-12-05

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

## [0.3.12] - 2026-12-04

### Fixed
- **The update prompt now looks like RiftWatch**: the native operating-system dialog has been replaced with a themed in-app popup that matches the rest of the app, shows the new version and its release notes, and offers **Install now** and **Later**.

### Changed
- **Settings now has a Software Update section**: use **Check now** to look for a newer release at any time, and **Install update** to apply it. This is the permanent way to update if you previously chose **Later** on the startup prompt.

## [0.3.11] - 2026-12-04

### Fixed
- **Home page no longer jumps while loading**: the Featured hero reserves its full 520px height and the "You might like" rail reserves its height from the first frame, so sections below stay put instead of snapping down when data arrives.

### Improved
- **Episode metadata loads much faster**: the full response is now cached to disk. The first visit takes ~0.5s; revisits and app restarts are ~0.05s.

## [0.3.10] - 2026-12-04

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

Installer signature files (`.sig`) and `latest.json` are included for the auto-updater.

## [0.3.9] - 2026-12-02

Download the installer for your platform below. Windows: NSIS setup.exe or MSI. macOS: x64.dmg (Intel) or aarch64.dmg (Apple Silicon). Linux: AppImage or deb (rpm also available).

New in 0.3.9:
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

Installers: Windows (NSIS + MSI), macOS (Intel + Apple Silicon DMG), Linux (AppImage, deb, rpm), plus .sig files and latest.json

## [0.3.8] - 2026-12-01

Download the installer for your platform below. Windows: NSIS setup.exe or MSI. macOS: x64.dmg (Intel) or aarch64.dmg (Apple Silicon). Linux: AppImage or deb (rpm also available).

New in 0.3.8:
- Advanced Search no longer gets stuck on skeleton cards (removed useSearchParams suspension; sidecar port injected into HTML so no IPC round-trip)
- Sidecar calls use XHR instead of Tauri's overridden fetch, which was hanging on every /api request
- Filter buttons use the app's red accent instead of hardcoded blue
- TV Short titles removed from search and all rails
- All filter controls verified end-to-end; episode range is now inclusive
- Port discovery and fetches are time-bounded so a slow sidecar can never freeze the UI

## [0.3.7] - 2026-12-01

Download the installer for your platform below. Windows: NSIS setup.exe or MSI. macOS: x64.dmg (Intel) or aarch64.dmg (Apple Silicon). Linux: AppImage or deb (rpm also available).

New in 0.3.7:
- Advanced Search no longer gets stuck on skeleton cards: removed the useSearchParams suspension that could hang the static Tauri export indefinitely
- Port discovery is now time-bounded (3s max) so a slow sidecar can never freeze every /api call
- All filter controls verified end-to-end: genre multi-select, season, year, type, status, language, rating, source, episode range (inclusive), sort, exclude-my-list, search, Filter, Clear, Load more, column views

## [0.3.6] - 2026-12-01

Download the installer for your platform below. Windows: NSIS setup.exe or MSI. macOS: x64.dmg (Intel) or aarch64.dmg (Apple Silicon). Linux: AppImage or deb (rpm also available).

New in 0.3.6:
- Browse & Filter no longer gets stuck loading: requests time out and show a Retry button, and filter changes avoid a router navigation that could hang the static build
- Every filter now applies correctly: genre multi-select, season, year, type, status, language, rating, source, episode range (inclusive), sort, exclude-my-list and search
- Load more and the 2/3/4 column controls verified working

## [0.3.5] - 2026-11-30

Download the installer for your platform below. Windows: NSIS setup.exe or MSI. macOS: x64.dmg (Intel) or aarch64.dmg (Apple Silicon). Linux: AppImage or deb (rpm also available).

New in 0.3.5:
- EN / romaji title switch in the top bar (hidden on movies); JP now means romaji, not Japanese script
- Advanced search with custom filter controls, opened by the Filter button in search
- Latest Episodes rail with rank left / rating right; Upcoming and Top Anime sections removed
- Verified episode and audio: fake dubs and shared placeholder streams are rejected; no-dub cases fall back to clearly labelled Japanese audio
- Poster fallback tile and sidecar image proxy so covers load correctly
- Adult titles filtered from airing data

## [0.3.4] - 2026-11-29

Installers for Windows, macOS and Linux are attached below. Pick the one for your system.

## [0.3.3] - 2026-11-29

Download **RiftWatch_0.3.3_x64-setup.exe** below and run it. The .sig files and latest.json are used by the built-in updater.

New in 0.3.3:
- Latest Episodes and Upcoming Anime rails; Day/Week/Month top anime
- Richer anime details: studios, season, aired date, duration, review count, EN/JP title toggle
- Weekly airing schedule fixed to use JST day buckets and no longer collapses to a sparse fallback
- Fool Night and other shows with missing provider episode ids now show a full episode list
- Fake 'New: N dub' notifications removed; notifications now compare actual episode numbers
- Brighter dark-mode text

## [0.3.2] - 2026-11-27

Download `-setup.exe` below, then launch RiftWatch.

The `.sig` file next to it is used by the built-in updater and is
generated automatically by the release workflow.

**Full Changelog**: https://github.com/shamanthbshetty/riftwatch/compare/v0.3.1...v0.3.2

## [0.3.1] - 2026-11-27

Download `-setup.exe` below, then launch RiftWatch.

The `.sig` file next to it is used by the built-in updater and is
generated automatically by the release workflow.

**Full Changelog**: https://github.com/shamanthbshetty/riftwatch/compare/v0.3.0...v0.3.1

## [0.3.0] - 2026-11-27

Download `-setup.exe` below, then launch RiftWatch.

The `.sig` file next to it is used by the built-in updater and is
generated automatically by the release workflow.

## [0.2.2] - 2026-11-23

# RiftWatch v0.2.2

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

- `riftwatch-backend-v0.2.2-windows-x64.exe` — standalone Rust API backend for Windows x64 (6.2 MB, unsigned — SmartScreen may prompt).

```powershell
git clone https://github.com/shamanthbshetty/riftwatch.git
cd riftwatch
npm install
# add TMDB_API_KEY=your_key_here to .env.local
npm run dev
```

**Commits:** https://github.com/shamanthbshetty/riftwatch/commits/v0.2.2

## [0.2.1] - 2026-11-20

# RiftWatch v0.2.1

Patch release on top of v0.2.0. Fixes notification episode links and a playback regression.

## Fixes

- **Anime notifications no longer jump to "ep 1".** When a show went 0 → N available in a single sweep, the notice linked to episode 1 even though N episodes existed. Links/chips now open the latest available episode (e.g. `SUB 7`).
- **Anime notifications now carry a release date.** Each new notice shows the episode's air date under the title (`Ep 7 · Released Nov 14, 2026`). Fetched from AniList only when a notification is actually created, so the poll path stays rate-limit safe.
- **TV/movie notifications open the newest aired episode** (via TMDB `last_episode_to_air`) and show its air date, instead of the first episode the counter gained.
- **Quintuplets movie no longer plays TV episode 1.** `identity_rank` rejected a TV entry standing in for a movie request ("… Quintuplets Movie" prefix-matched the series with rank 3 and played TV S1E1). Format disagreement now returns -1; added 4 regression tests (all 7 backend tests pass).
- **Diacritic-aware title matching** preserved (`normalizes_latin_diacritics`).

## Downloads

- `riftwatch-backend-v0.2.1-windows-x64.exe` — standalone Rust API backend for Windows x64 (6.1 MB, unsigned — SmartScreen may prompt).

```powershell
git clone https://github.com/shamanthbshetty/riftwatch.git
cd riftwatch
npm install
# add TMDB_API_KEY=your_key_here to .env.local
npm run dev
```

**Commits:** https://github.com/shamanthbshetty/riftwatch/commits/v0.2.1
"}

## [0.2.0] - 2026-11-19

# RiftWatch v0.2.0

Trailers now always play in-app. When one source has no trailer, RiftWatch looks it up on the other provider instead of sending you to YouTube.

## Highlights

- **Cross-source trailer lookup** — anime falls back from AniList to TMDB; movies and TV fall back from TMDB to AniList.
- **Always in-app** — the Trailer button always opens the modal, with a "Finding the trailer…" state while the lookup runs. No automatic YouTube navigation.
- **Exact matching** — cross-source results need a normalized exact title, a release year within ±3, and matching TV/movie format, so remakes and wrong seasons cannot hijack a result.
- **Diacritic-aware titles** — spellings such as `Shippūden` and `Pokémon` normalize to plain ASCII, fixing matches like Naruto Shippuden.
- **Viewport-safe modal** — the modal is portaled to `document.body`, so page entrance animations cannot push the close button offscreen. If neither source has a trailer, the modal shows a "Search YouTube" link.

## Other fixes in this version

- Episode and stream resolution is strictly id-based and exact, with no fuzzy scoring in the playback path.
- AniList 429/503 handling and faster search responses.
- Episode-name layout fixes and removal of stale search actions.

## Downloads

- `riftwatch-backend-v0.2.0-windows-x64.exe` — standalone Rust API backend for Windows x64 (6.1 MB). The binary is unsigned, so Windows SmartScreen may ask for confirmation.

The web frontend is included in the source archives. To run the full app locally:

```powershell
git clone https://github.com/shamanthbshetty/riftwatch.git
cd riftwatch
npm install
# add TMDB_API_KEY=your_key_here to .env.local
npm run dev
```

`npm run dev` starts both the frontend and backend. To use the downloaded binary instead, place `.env.local` beside it and run it on port 3001, then start the frontend separately.

**Commits:** https://github.com/shamanthbshetty/riftwatch/commits/v0.2.0

[unreleased]: https://github.com/shamanthbshetty/riftwatch/compare/v0.3.17...HEAD
