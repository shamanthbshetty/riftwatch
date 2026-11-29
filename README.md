# RiftWatch

**RiftWatch is a free, open-source anime and movie streaming desktop app for Windows, macOS and Linux.** Stream anime series, anime movies, live-action films and TV shows in sub or dub, follow a weekly airing schedule, track what you watch and save episodes for offline viewing — with no account, subscription or ads.

Website: [shamanthbshetty.github.io/riftwatch](https://shamanthbshetty.github.io/riftwatch/) · [Download an installer](https://github.com/shamanthbshetty/riftwatch/releases/latest)

| Platform | Installer |
| --- | --- |
| Windows x64 | `RiftWatch_*_x64-setup.exe` (NSIS) or `.msi` |
| macOS Intel | `RiftWatch_*_x64.dmg` |
| macOS Apple Silicon | `RiftWatch_*_aarch64.dmg` |
| Linux x64 | `.AppImage` or `.deb` |

macOS builds are unsigned unless Apple signing secrets are configured in the release environment. If Gatekeeper blocks the app, open it once with right-click → Open, or run `xattr -d com.apple.quarantine /Applications/RiftWatch.app`.

Built with Next.js, React, TypeScript, Tauri v2 and a Rust/Axum backend. The frontend ships as a static export inside the desktop app — there is no web deployment of the player itself.

## Why RiftWatch?

- **Anime discovery without clutter** — trending, popular and top-rated anime, advanced genre/season/year/type/status filters, an A–Z catalogue and a weekly airing schedule.
- **Anime and movies in one place** — films and TV shows via TMDB, with trailers, seasons, episode lists and adjustable quality.
- **Sub, dub and offline** — switch tracks and providers, then save MP4 or HLS streams to watch without internet.
- **Private by default** — watchlists, history and resume positions live in local storage; no account required.

Great if you are looking for an open-source alternative to paid anime streaming apps, a lightweight desktop anime player, or a movie streaming app with offline downloads.

## Screenshots

**Home — anime**

![RiftWatch home showing featured anime and continue watching](docs/screenshots/home-anime.png)

**Home — movies & TV**

![RiftWatch movies tab](docs/screenshots/home-movies.png)

**Player with subtitles and episode list**

![RiftWatch video player](docs/screenshots/watch-player.png)

**Movie details**

![RiftWatch movie details](docs/screenshots/movie-detail.png)

**Settings**

![RiftWatch settings](docs/screenshots/settings.png)

## Features

- Anime and movie/TV discovery, search with filters (genre, year, score, status, dub),
  watchlists, history, notifications, resume positions, and theming.
- Video player with subtitles, auto-skip for openings/endings, speed/quality controls,
  and keyboard shortcuts (space/K play, J/K/L seek, arrows, N/P episodes, F fullscreen,
  number keys jump by 10%). Media keys are supported on Windows; macOS may not
  let a third-party app bind them.
- Settings → **What's New** shows the latest GitHub release notes; auto-updates are signed.
- Rolling local backups (newest 5) plus manual Export/Import in Settings.
- Remembers window size/position, with a **Reset window** button in Settings.
- "Save offline" stores media in a `downloads` folder inside the app config directory:
  direct MP4s as a single file, HLS streams as a local playlist plus its segments
  (downloaded in Rust, no ffmpeg needed). Encrypted streams are not supported.

## Prerequisites

- Node.js 22+ — [https://nodejs.org](https://nodejs.org)
- A Rust toolchain (for the backend sidecar and the Tauri app)
- Windows 10/11 with WebView2 (preinstalled), macOS 13+, or Linux with WebKit2GTK
  and GTK3 available.

On Windows with winget:

```powershell
winget install OpenJS.NodeJS.LTS
```

## How it works

- The Rust backend starts as a sidecar with `PORT=0`; the OS picks a free port
  and the app reads `RIFTWATCH_PORT=` from its stdout. All `/api/*` requests are
  rewritten to that port.
- Next static export can only emit one file per dynamic route, so those pages
  are built as `_` placeholders (`anime/_.html`, `watch/_.html`, ...). The
  custom protocol serves the placeholder for any id and the client reads the
  real id from the URL.
- History, watchlists, settings and resume positions are stored in the webview's
  `localStorage`, so data survives app updates.

## Backend configuration

The Rust backend reads `.env.local` from its working directory. The desktop app
runs it from the per-user config folder:

- Windows: `%APPDATA%\com.riftwatch.app\.env.local`
- macOS: `~/Library/Application Support/com.riftwatch.app/.env.local`
- Linux: `~/.config/com.riftwatch.app/.env.local`

When you launch the app from the repository (including `npm run dev`), the file
is copied there automatically on first run. For an installed app, create it
manually with at least `TMDB_API_KEY`:

```
TMDB_API_KEY=your_key_here
```

## Updates

The app checks GitHub Releases `latest.json` on startup and offers to install a
newer signed build. Releases are built by
`.github/workflows/desktop-release.yml` when a `v*` tag is pushed (or manually
via workflow dispatch).

Signing keys live in `src-tauri/keys/` and are gitignored. Keep
`riftwatch.key` and `riftwatch.key.password` there for local signed builds, and
add these GitHub Actions secrets for CI:

- `TAURI_SIGNING_PRIVATE_KEY` — contents of `riftwatch.key`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — contents of `riftwatch.key.password`

For notarized macOS builds also add `APPLE_SIGNING_IDENTITY`, `APPLE_CERTIFICATE`,
`APPLE_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_PASSWORD` and `APPLE_TEAM_ID`.
Without them the DMGs still build but are unsigned.

The public key is committed in `src-tauri/tauri.conf.json`. Losing the private
key means existing installs cannot verify future updates, so back it up.

The release workflow builds a matrix of Windows x64, macOS Intel, macOS Apple
Silicon and Linux x64, then uploads the installers, `.sig` files and a generated
`latest.json` to a single **draft** release. Publish that draft so
`releases/latest/download/latest.json` points at the new version.
