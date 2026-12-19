#!/usr/bin/env node
// Rebuilds a release's latest.json (the Tauri updater feed) from the
// signature files that are attached to the release.
//
// Every updater artifact ships with a `.sig` next to it, and that signature
// file is exactly what latest.json carries — base64 encoded. So the feed can
// always be reconstructed from the release itself, without the signing key
// and without re-running the build.
//
//   node scripts/rebuild-latest-json.mjs <tag> [--dry-run]

import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { findRelease, uploadBinary } from "./rename-release-assets.mjs";

const REPO = process.env.GITHUB_REPOSITORY || "shamanthbshetty/riftwatch";

/**
 * The platform keys the Tauri updater looks for, and the artifact each one
 * points at. The keys come from tauri-action's updater JSON.
 */
const PLATFORMS = [
  ["linux-x86_64", "linux-x64.AppImage"],
  ["linux-x86_64-appimage", "linux-x64.AppImage"],
  ["darwin-aarch64", "macos-arm64.app.tar.gz"],
  ["darwin-aarch64-app", "macos-arm64.app.tar.gz"],
  ["darwin-x86_64", "macos-x64.app.tar.gz"],
  ["darwin-x86_64-app", "macos-x64.app.tar.gz"],
  ["windows-x86_64", "windows-x64-setup.exe"],
  ["windows-x86_64-nsis", "windows-x64-setup.exe"],
];

const tag = process.argv[2];
if (!tag) {
  console.error("usage: rebuild-latest-json.mjs <tag> [--dry-run]");
  process.exit(1);
}
const dryRun = process.argv.includes("--dry-run");
const version = tag.replace(/^v/, "");
const prefix = `RiftWatch-${version}-`;

const release = findRelease(tag);
const assets = new Map(release.assets.map((a) => [a.name, a]));

function download(assetId, target) {
  const data = execFileSync(
    "gh",
    ["api", `repos/${REPO}/releases/assets/${assetId}`, "-H", "Accept: application/octet-stream"],
    { maxBuffer: 64 * 1024 * 1024 },
  );
  writeFileSync(target, data);
  return data;
}

const dir = mkdtempSync(join(tmpdir(), "riftwatch-latest-"));
const platforms = {};

try {
  for (const [key, artifact] of PLATFORMS) {
    const name = `${prefix}${artifact}`;
    const sig = assets.get(`${name}.sig`);
    if (!sig) {
      console.log(`  skip ${key}: ${name}.sig is missing`);
      continue;
    }
    // The .sig asset already holds the base64 of the minisign signature block,
    // and that is exactly what the updater feed carries.
    const signature = download(sig.id, join(dir, `${key}.sig`))
      .toString("utf8")
      .trim();
    // GitHub's release asset metadata already carries the byte size. Put it in
    // the feed so the updater can show "23 MB" before the user clicks Install.
    const size = assets.get(name)?.size ?? null;
    platforms[key] = {
      signature,
      url: `https://github.com/${REPO}/releases/download/${tag}/${name}`,
      ...(typeof size === "number" ? { size } : {}),
    };
  }

  const feed = {
    version,
    notes: release.body ?? "",
    pub_date: release.published_at ?? new Date().toISOString(),
    platforms,
  };
  const json = JSON.stringify(feed, null, 2) + "\n";
  const out = join(dir, "latest.json");
  writeFileSync(out, json, "utf8");

  if (dryRun) {
    console.log(json);
    process.exit(0);
  }

  const existing = assets.get("latest.json");
  if (existing) {
    execFileSync("gh", ["api", "-X", "DELETE", `repos/${REPO}/releases/assets/${existing.id}`], {
      encoding: "utf8",
    });
    console.log("removed the old latest.json");
  }
  await uploadBinary(release.id, out, "latest.json");
  console.log(`${tag}: latest.json rebuilt with ${Object.keys(platforms).length} platform(s)`);
} finally {
  // The scratch folder does not stay behind.
  rmSync(dir, { recursive: true, force: true });
}
