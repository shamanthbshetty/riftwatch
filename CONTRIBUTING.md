# Contributing to RiftWatch

RiftWatch is a solo-maintained desktop app, so this file is short on purpose —
it exists to save the next person (including future you) from having to
rediscover the conventions.

## Getting set up

You need Node.js 22+ and a Rust toolchain. Then:

```bash
npm ci
npm run dev
```

`npm run dev` builds the Rust sidecar, copies it into `src-tauri/binaries/` and
starts the desktop app. The frontend alone can be served with `npm run dev:next`,
but the app will not play anything without the backend running.

## Layout

| Path | What lives there |
| --- | --- |
| `src/app` | Next.js routes (home, browse, watch, watchlist, settings) |
| `src/components` | Reusable UI, including `VideoPlayer.tsx` and `player/` |
| `src/lib` | Client-side logic: storage, show matching, caching, updater store |
| `rust-backend/src` | Axum server: `routes/`, `scrapers/`, providers, caches |
| `rust-backend/src/scrapers` | One module per upstream site |
| `src-tauri` | The Tauri shell (window, updater, sidecar lifecycle) |
| `scripts` | Build and check helpers |

## Style

Formatting is automated, not a matter of taste:

- **Frontend** — Prettier, configured in `.prettierrc.json` (`printWidth: 120`).
  Run `npm run format`.
- **Rust** — rustfmt, the ecosystem default. Run `npm run fmt:rust`.

Both are checked in CI, so a commit that does not match will fail the build.

Beyond formatting, the conventions that matter:

- Comments explain **why**, not what. If a workaround looks odd, there is
  usually a comment explaining the upstream behaviour that forced it — keep
  those comments, and add one when you add a workaround.
- The upstream sites RiftWatch scrapes change without notice. Code that depends
  on an upstream's exact markup or URL shape should be defensive and should
  have a test covering the shape it parses.
- Keep the dependency count small. The backend deliberately avoids a large
  crate tree; prefer a small, well-understood crate over a large one.
- Keep modules focused. A file that grows past roughly 500 lines is usually
  several responsibilities wearing one name — split it into a directory of
  small modules (`store-anime.ts`, `player/useHlsSource.ts`,
  `routes/anime_api/`) rather than letting it keep growing. Tests belong in
  their own file too, so the production module shows only what it ships.

## Tests

```bash
npm test           # frontend (Vitest)
npm run test:rust  # backend (cargo test)
```

Both suites run in CI. When you touch logic that has broken before, add a test
that pins the behaviour and say in a comment which bug it guards against.

## Dependency updates

Dependabot opens pull requests for npm, Cargo and GitHub Actions updates. Merge
them only after CI is green and the app still plays — several updates here
touch the scraping stack, so a green build is not proof that playback works.

## Branch protection

`main` is protected, so the merge path is the only path that matters:

| Rule | Why |
| --- | --- |
| Pull request required | a change never lands on `main` unseen |
| `Desktop frontend`, `Rust backend` and `Dependency audit` must pass | the merge button stays disabled until CI is green |
| Branch must be up to date with `main` | a PR cannot merge stale code — update the branch first |
| Linear history | no merge commits; `main` stays readable as a straight line |
| Force pushes and deletions blocked | a rewritten or deleted `main` cannot be recovered from GitHub |
| Conversations must be resolved | open review threads do not get lost in a merge |

The repository owner is exempt from the pull-request rule, so direct pushes to
`main` still work for solo maintenance — but everything else above still
applies. Dependabot rebases its branches instead of merging `main` into them,
which keeps the history linear and keeps the required checks green.

## Releasing

Releases are **not** cut automatically. The sequence is:

1. Update `.github/release-body.md` with the changelog for the new version.
   This single file is the source of truth: the release page body and the
   `latest.json` notes that the in-app updater shows are both generated from
   it, and `CHANGELOG.md` is regenerated from the published release bodies.
2. Bump the version in `package.json`, `package-lock.json`,
   `rust-backend/Cargo.toml`, `src-tauri/Cargo.toml` and both `Cargo.lock`
   files.
3. Commit, tag `v<version>` and push the tag. The tag push is what starts
   `.github/workflows/desktop-release.yml`.
4. The workflow builds a draft release, uploads the assets, renames them, rewrites
   the updater feed and publishes the release. Nothing has to be clicked.

### Release asset rules

Every release contains **exactly** these eleven assets — nothing else:

| Asset | Platform |
| --- | --- |
| `RiftWatch-<version>-linux-x64.AppImage` + `.sig` | Linux x64 |
| `RiftWatch-<version>-windows-x64-setup.exe` + `.sig` | Windows x64 |
| `RiftWatch-<version>-macos-arm64.app.tar.gz` + `.sig` | macOS Apple Silicon |
| `RiftWatch-<version>-macos-arm64.dmg` | macOS Apple Silicon |
| `RiftWatch-<version>-macos-x64.app.tar.gz` + `.sig` | macOS Intel |
| `RiftWatch-<version>-macos-x64.dmg` | macOS Intel |
| `latest.json` | the updater feed |

The macOS `.app.tar.gz` is the file the in-app updater downloads; the `.dmg` is
the one a person installs.

No `.deb`, `.rpm` or `.msi` packages. If the workflow ever produces extra
assets, `scripts/prune-release-assets.mjs` removes them before publishing.

### Rebuilding a release

Two helpers exist for when a published release needs repairing:

- `scripts/rebuild-latest-json.mjs <tag>` rebuilds the updater feed from the
  signature files attached to the release. The `.sig` assets *are* the feed's
  signatures, so the feed can always be reconstructed without the signing key.
- `scripts/verify-release-signatures.mjs <tag>` checks each binary against the
  signature next to it, using the public key in `src-tauri/tauri.conf.json`.

`scripts/rename-release-assets.mjs` renames the assets of a release and
`scripts/publish-release.mjs` flips a draft to published.

### The version of a release

`scripts/set-version.mjs <version>` writes the version into every manifest
(`package.json`, the lock files, `src-tauri/tauri.conf.json` and both Cargo
manifests). The release workflows call it with the tag before anything is
compiled, so the app always reports the version it is published under — even
when the binaries are rebuilt from an older commit, as the historical releases
are.

### Release notes

Changelog only: `Fixed` and `Changed` sections, describing what the user sees.
Never include download or installation instructions — the release page links to
the installers already.

### Signing

The updater signing keys live in `src-tauri/keys/` and are gitignored. The same
key must be used for every release, or existing installs will refuse to verify
the update. Back it up: losing it means no install can ever update again.

## Reporting a bug

The most useful report includes:

- the app version (Settings → Software update),
- what you played and which provider/server you selected,
- the backend log file (see below).

## Logs

The backend writes a rotating log file next to the app's configuration, which
is usually the fastest way to see what a provider actually returned:

- Windows: `%APPDATA%\com.riftwatch.app\logs\riftwatch-backend.log`
- macOS: `~/Library/Logs/com.riftwatch.app/riftwatch-backend.log`
- Linux: `~/.local/state/com.riftwatch.app/logs/riftwatch-backend.log`

Set `RUST_LOG=debug` in `.env.local` for verbose output.
