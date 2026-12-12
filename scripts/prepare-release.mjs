#!/usr/bin/env node
// Finds (or creates) the draft release for a tag and prints its numeric id.
//
// The create-release job of the desktop release workflow needs the id, and it
// has to work for a release that is still a draft — GitHub's "get a release by
// tag" endpoint does not see those, and patching a draft without its tag
// detaches the release from it.
//
//   node scripts/prepare-release.mjs <tag> --body-file <path>

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { findRelease } from "./rename-release-assets.mjs";

const REPO = process.env.GITHUB_REPOSITORY || "shamanthbshetty/riftwatch";

const tag = process.argv[2];
if (!tag) {
  console.error("usage: prepare-release.mjs <tag> --body-file <path>");
  process.exit(1);
}
const bodyIndex = process.argv.indexOf("--body-file");
const bodyFile = bodyIndex >= 0 ? process.argv[bodyIndex + 1] : null;
const body = bodyFile ? readFileSync(bodyFile, "utf8") : "";

let release = null;
try {
  release = findRelease(tag);
} catch {
  // No release for this tag yet.
}

if (!release) {
  const created = JSON.parse(
    execFileSync(
      "gh",
      [
        "api",
        "-X",
        "POST",
        `repos/${REPO}/releases`,
        "-f",
        `tag_name=${tag}`,
        "-f",
        `name=RiftWatch ${tag}`,
        "-f",
        `body=${body}`,
        "-F",
        "draft=true",
        "-F",
        "prerelease=false",
      ],
      { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    ),
  );
  console.log(created.id);
  process.exit(0);
}

// An existing release picks up the current notes — the tag travels with the
// request so a draft does not lose it.
execFileSync(
  "gh",
  [
    "api",
    "-X",
    "PATCH",
    `repos/${REPO}/releases/${release.id}`,
    "-f",
    `body=${body}`,
    "-f",
    `tag_name=${tag}`,
    "-f",
    `name=RiftWatch ${tag}`,
  ],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
);
console.log(release.id);
