// Recreates the GitHub releases for the renumbered history.
//
//   node scripts/recreate-releases.mjs [--dry-run]
//
// The releases are created oldest first so the release list on GitHub is
// ordered by version, and every release is tagged with the original commit
// so the API reports the original chronology.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changelogBody } from "./rename-release-assets.mjs";

const REPO = "shamanthbshetty/riftwatch";
const MAP = JSON.parse(
  readFileSync(join(tmpdir(), "opencode", "release-map.json"), "utf8").replace(/^\uFEFF/, ""),
);
const dryRun = process.argv.includes("--dry-run");

function gh(args, input) {
  return execFileSync("gh", args, {
    input,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

// 1. remove the current releases (assets are restored by the backfill
//    workflow, the bodies and the ordering are set here).
if (!dryRun) {
  const current = JSON.parse(gh(["api", `repos/${REPO}/releases?per_page=100`]));
  for (const rel of current) {
    gh(["api", "-X", "DELETE", `repos/${REPO}/releases/${rel.id}`]);
    console.log(`deleted ${rel.tag_name}`);
    await new Promise((r) => setTimeout(r, 400));
  }
}

// 2. recreate them oldest first.
const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const sorted = [...MAP].sort((a, b) => (a.date < b.date ? -1 : 1));
for (const [index, entry] of sorted.entries()) {
  const tag = entry.new;
  const body = changelogBody(entry.old);
  const isLatest = entry.new === "v1.1.19";
  const [y, m, d] = entry.date.split("T")[0].split("-").map(Number);
  const payload = {
    tag_name: tag,
    name: `RiftWatch ${tag} — ${d} ${months[m - 1]} ${y}`,
    body,
    draft: false,
    prerelease: false,
    make_latest: isLatest ? "true" : "false",
  };
  if (dryRun) {
    console.log(`--- ${tag} (${entry.date}) ---\n${body.slice(0, 120)}...`);
    continue;
  }
  const file = join(tmpdir(), "opencode", "release-create.json");
  writeFileSync(file, JSON.stringify(payload), "utf8");
  gh(["api", "-X", "POST", `repos/${REPO}/releases`, "--input", file]);
  console.log(`created ${tag} (${entry.date})${isLatest ? " [latest]" : ""}`);
  await new Promise((r) => setTimeout(r, 1200));
}
console.log("done");
