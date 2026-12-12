#!/usr/bin/env node
// Removes the release assets RiftWatch does not publish.
//
// A release carries four downloads — the Windows installer, the macOS Intel
// and Apple Silicon disk images and the Linux AppImage — together with the
// signature files, the macOS updater bundles and latest.json. The MSI and the
// deb/rpm packages are alternative packages that nobody downloads, so they
// are dropped again.
//
// The macOS `.app.tar.gz` is kept on purpose: it is the file the in-app
// updater downloads on macOS (the `.dmg` is the human-facing install), and
// latest.json points at it.
//
//   node scripts/prune-release-assets.mjs <tag>

import { execFileSync } from "node:child_process";
import { findRelease } from "./rename-release-assets.mjs";

const REPO = process.env.GITHUB_REPOSITORY || "shamanthbshetty/riftwatch";

/** Suffixes that are never published. */
const UNWANTED = [/\.msi(\.sig)?$/i, /\.deb(\.sig)?$/i, /\.rpm(\.sig)?$/i, /\.appimage\.tar\.gz$/i];

function ghJson(method, path) {
  const out = execFileSync("gh", ["api", "-X", method, path], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return out.trim() ? JSON.parse(out) : null;
}

const tag = process.argv[2];
if (!tag) {
  console.error("usage: prune-release-assets.mjs <tag>");
  process.exit(1);
}

const release = findRelease(tag);
if (!release) {
  console.error(`release ${tag} not found`);
  process.exit(1);
}

let removed = 0;
for (const asset of release.assets) {
  if (!UNWANTED.some((pattern) => pattern.test(asset.name))) continue;
  ghJson("DELETE", `repos/${REPO}/releases/assets/${asset.id}`);
  removed++;
  console.log(`removed ${asset.name}`);
}
console.log(`${tag}: removed ${removed} asset(s), ${release.assets.length - removed} left`);
