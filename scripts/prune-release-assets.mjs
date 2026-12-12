#!/usr/bin/env node
// Removes the release assets RiftWatch does not publish.
//
// A release carries four downloads — the Windows installer, the macOS Intel
// and Apple Silicon disk images and the Linux AppImage — plus the signature
// files, the updater bundles and latest.json. The MSI, the deb/rpm packages
// and the extra AppImage tarball are alternative packages that nobody
// downloads, so they are dropped again.
//
//   node scripts/prune-release-assets.mjs <tag>

import { execFileSync } from "node:child_process";

const REPO = process.env.GITHUB_REPOSITORY || "shamanthbshetty/riftwatch";

/** Suffixes that are never published. */
const UNWANTED = [/\.msi$/i, /\.deb$/i, /\.rpm$/i, /\.appimage\.tar\.gz$/i];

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

const release = ghJson("GET", `repos/${REPO}/releases/tags/${tag}`);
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
