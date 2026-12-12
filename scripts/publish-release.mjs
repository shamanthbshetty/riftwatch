#!/usr/bin/env node
// Publishes a draft release.
//
// `gh release edit <tag> --draft=false` looks the release up by tag, and
// GitHub's "get a release by tag" endpoint does not see drafts — so the
// release has to be found through the list endpoint and flipped through the
// REST API by its numeric id.
//
//   node scripts/publish-release.mjs <tag>

import { execFileSync } from "node:child_process";
import { findRelease } from "./rename-release-assets.mjs";

const REPO = process.env.GITHUB_REPOSITORY || "shamanthbshetty/riftwatch";

const tag = process.argv[2];
if (!tag) {
  console.error("usage: publish-release.mjs <tag>");
  process.exit(1);
}

const release = findRelease(tag);
if (!release.draft) {
  console.log(`${tag} is already published`);
  process.exit(0);
}

execFileSync(
  "gh",
  [
    "api",
    "-X",
    "PATCH",
    `repos/${REPO}/releases/${release.id}`,
    "-F",
    "draft=false",
    // The tag travels with the request — patching a draft without it makes
    // GitHub detach the release from its tag.
    "-f",
    `tag_name=${tag}`,
  ],
  {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  },
);
console.log(`${tag} published`);
