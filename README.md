# RiftWatch

**RiftWatch is a free, open-source anime and movie streaming desktop app for Windows, macOS and Linux.** Stream anime series, anime movies, live-action films and TV shows in sub or dub, follow a weekly airing schedule, track what you watch and save episodes for offline viewing — with no account, subscription or ads.

Website: [shamanthbshetty.github.io/riftwatch](https://shamanthbshetty.github.io/riftwatch/) · [Download an installer](https://github.com/shamanthbshetty/riftwatch/releases/latest)

| Platform | Installer |
| --- | --- |
| Windows x64 | `RiftWatch-<version>-windows-x64-setup.exe` (NSIS) |
| macOS Intel | `RiftWatch-<version>-macos-x64.dmg` |
| macOS Apple Silicon | `RiftWatch-<version>-macos-arm64.dmg` |
| Linux x64 | `RiftWatch-<version>-linux-x64.AppImage` |

Each installer ships with a `.sig` signature next to it, plus a `latest.json`
update feed. No `.msi`, `.deb` or `.rpm` packages are published.

macOS builds are unsigned until Apple Developer credentials are configured in the release environment. If Gatekeeper blocks the app, move it to Applications and clear the quarantine flag:

```bash
xattr -cr /Applications/RiftWatch.app
```

Then open RiftWatch again. Right-click → Open also works for a one-off.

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
- A one-time guided tour on first launch spotlights the real controls — search, the EN/JP title toggle, your watchlist and Settings. Replay it any time from the **?** button in the nav bar.
- **Privacy**: optional anonymous telemetry (event names and counts only) is on by default and can be switched off in Settings → Privacy. No titles, history or file paths are ever included. Hosted by Cloudflare D1 at `https://riftwatch-telemetry.riftwatch.workers.dev/telemetry`; the current public stats endpoint is `https://riftwatch-telemetry.riftwatch.workers.dev/stats`. The same repo also includes a local collector in `tools/telemetry-server.mjs` (`npm run telemetry`, `npm run test:telemetry`) for private testing.
- Rolling local backups (newest 5) plus manual Export/Import in Settings.
- Remembers window size/position, with a **Reset window** button in Settings.
- "Save offline" stores media in a `downloads` folder inside the app config directory:
  direct MP4s as a single file, HLS streams as one merged video plus a small
  byte-range playlist index (downloaded in Rust, no ffmpeg needed). Encrypted
  streams are not supported.
- A **Library** page lists everything you saved, split into Anime / TV / Movies:
  posters, episode counts, the episodes of each title, offline playback and removal.
  Files live in dedicated `anime`, `movies` and `tv` folders, and the download
  button in the player lets you pick the quality to save. Progress shows in a
  small corner dock that disappears when the last file is done.

## Prerequisites

- Node.js 22+ — [https://nodejs.org](https://nodejs.org)
- A Rust toolchain (for the backend sidecar and the Tauri app)
- Windows 10/11 with WebView2 (preinstalled), macOS 13+, or Linux with WebKit2GTK
  and GTK3 available.

On Windows with winget:

```powershell
winget install OpenJS.NodeJS.LTS
```

## Development

```bash
npm ci                # install frontend dependencies
npm run dev           # run the desktop app (builds the Rust sidecar first)
```

The repository is a Next.js static export plus a Rust/Axum sidecar. Everyday
commands:

| Command | What it does |
| --- | --- |
| `npm run check` | ESLint + `tsc --noEmit` |
| `npm test` | Frontend unit tests (Vitest) |
| `npm run test:rust` | Backend unit tests (`cargo test`) |
| `npm run format` / `npm run format:check` | Prettier over `src/` |
| `npm run fmt:rust` / `npm run fmt:rust:check` | rustfmt over `rust-backend/` |
| `npm run build:tauri` | Next.js static export |
| `npm run tauri:build` | Full desktop installer |

Rust lives in `rust-backend/`, the Tauri shell in `src-tauri/`, and the frontend
in `src/`. CI (`.github/workflows/ci.yml`) runs the lint, typecheck, format
checks, both test suites and a dependency audit on every push and pull request.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the release process and the release
asset rules, and [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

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

`TMDB_API_KEY` is optional. Without it — or while TMDB is blocked, rate
limited or simply has no match — the backend answers from independent
providers instead:

| Source | Used for |
| --- | --- |
| [Cinemeta](https://v3-cinemeta.strem.io) | Movie and series search, catalogues, details, artwork, trailers |
| [TVMaze](https://api.tvmaze.com) | TV search, details, seasons and the full episode list |
| [Wikidata](https://query.wikidata.org) | Only the TMDB ↔ IMDb identity bridge |

Every endpoint is configurable (`CINEMETA_BASE_URL`, `TVMAZE_BASE_URL`,
`WIKIDATA_BASE_URL`), so a blocked host can be pointed at a mirror without a
code change. `/health` reports which sources are active.

Titles that come from a fallback provider carry an explicit identity
(`imdb:tt0111161`, `tvmaze:169`); a bare number always means TMDB. Playback
still needs a numeric TMDB ID, so the backend resolves the identity through the
alias cache (and Wikidata) before it contacts any stream provider — an
alternative ID is never handed to VidLink or VidSrc directly.

The webview cannot reach AnimeSkip or the GitHub release API from its custom
protocol origin, so those requests are routed through the local backend at
`/api/skip-times` and `/api/releases/latest`.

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
`latest.json` to a single **draft** release. The workflow then renames every
asset to the `RiftWatch-<version>-<platform>-<arch>` scheme, rewrites the
updater feed to match, drops the packages RiftWatch does not publish and
publishes the release — so pushing the tag is all it takes.

The macOS builds also carry a `.app.tar.gz` next to the `.dmg`: the `.dmg` is
what a person installs, the tarball is what the in-app updater downloads.
