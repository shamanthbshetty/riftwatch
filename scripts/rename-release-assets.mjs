#!/usr/bin/env node
// Renames a GitHub release's assets to the "<App>-<version>-<platform>-<arch>"
// scheme (the LocalSend convention) and rewrites latest.json so the Tauri
// updater keeps resolving the new URLs.
//
// Modes:
//   node scripts/rename-release-assets.mjs <tag>
//       CI mode: rename the assets of an existing release in place. The tag
//       (and therefore the version) is unchanged.
//   node scripts/rename-release-assets.mjs <oldTag> <newTag>
//       Backfill mode: also renumber the tag, set the title to the tag, and
//       take the body from the matching CHANGELOG.md section.
//
// Both modes use the `gh` CLI (already authenticated in CI and locally).

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const REPO = process.env.GITHUB_REPOSITORY || "shamanthbshetty/riftwatch";
const CHANGELOG = fileURLToPath(new URL("../CHANGELOG.md", import.meta.url));

function run(args, input) {
  return execFileSync("gh", args, {
    input: input ?? undefined,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Run a command, retrying while the network hiccups. */
function exec(args, options = {}) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return execFileSync("gh", args, options);
    } catch (error) {
      lastError = error;
      const message = (error.stderr ?? "").toString();
      // A 404 is a real answer — only retry on transport failures.
      if (message.includes("HTTP 404") || message.includes("HTTP 422")) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500 * (attempt + 1));
    }
  }
  throw lastError;
}

function ghJson(method, path, body) {
  const args = ["api", "-X", method, path];
  const opts = { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 };
  let out;
  if (body !== undefined) {
    args.push("--input", "-");
    out = exec(args, { ...opts, input: JSON.stringify(body) });
  } else {
    out = exec(args, opts);
  }
  return out.trim() ? JSON.parse(out) : null;
}

/**
 * Find a release by tag.
 *
 * `GET /releases/tags/{tag}` only sees published releases — a draft 404s.
 * The list endpoint does return drafts, but it reports a draft's tag as
 * "untagged-<hash>" while the release itself still carries the real tag
 * name. So: list the releases, then ask each draft for its own tag.
 */
export function findRelease(tag) {
  try {
    const release = ghJson("GET", `repos/${REPO}/releases/tags/${tag}`);
    if (release) return release;
  } catch {
    // Not published (yet) — look it up in the full list below.
  }
  const all = ghJson("GET", `repos/${REPO}/releases?per_page=100`) ?? [];
  const match = all.find((r) => r.tag_name === tag);
  if (match) return match;
  for (const draft of all.filter((r) => r.draft)) {
    const full = ghJson("GET", `repos/${REPO}/releases/${draft.id}`);
    if (full?.tag_name === tag) return full;
  }
  throw new Error(`release ${tag} not found`);
}

/**
 * Set the release notes without touching the tag or the title.
 *
 * The tag has to travel with the request: patching a draft without it makes
 * GitHub detach the release from its tag and call it "untagged-<hash>".
 */
function setReleaseBody(releaseId, body, tag) {
  ghJson("PATCH", `repos/${REPO}/releases/${releaseId}`, { body, tag_name: tag });
}

/** The GitHub token — from the environment, or from the gh CLI's session. */
function token() {
  const fromEnv = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (fromEnv) return fromEnv;
  return execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
}

/**
 * Upload a binary file to a release.
 *
 * Binary uploads must go to uploads.github.com — api.github.com answers 404
 * when the release is still a draft. Node's own fetch keeps this working on
 * the Linux and macOS runners, where curl.exe does not exist.
 */
export async function uploadBinary(releaseId, filePath, name) {
  const response = await fetch(
    `https://uploads.github.com/repos/${REPO}/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token()}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/octet-stream",
        "User-Agent": "riftwatch-release-tooling",
      },
      body: readFileSync(filePath),
    },
  );
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`upload of ${name} failed: ${response.status} ${text.slice(0, 200)}`);
  }
  return JSON.parse(text);
}

/** Linear version mapping: 0.2.x → 1.0.x, 0.3.x → 1.1.x */
function linearVersion(oldTag) {
  const v = oldTag.replace(/^v/, "");
  const parts = v.split(".").map(Number);
  // Modern releases use their real version directly. Only old 0.2.x and 0.3.x
  // tags need the historical linearization to 1.0.x / 1.1.x.
  if (parts[0] === 0 && parts[1] === 2) return `1.0.${parts[2]}`;
  if (parts[0] === 0 && parts[1] === 3) return `1.1.${parts[2]}`;
  return v;
}

/** "<App>-<version>-<platform>-<arch>.<ext>" for every known Tauri bundle. */
export function newAssetName(name, oldTag) {
  const ver = linearVersion(oldTag);
  const withSig = (base, m) => `${base}${m[1] ?? ""}`;
  const rules = [
    [/^RiftWatch_[\d.]+_x64-setup\.exe(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-windows-x64-setup.exe`, m)],
    [/^RiftWatch_[\d.]+_x64_en-US\.msi(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-windows-x64.msi`, m)],
    [/^RiftWatch_[\d.]+_x64\.dmg(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-macos-x64.dmg`, m)],
    [/^RiftWatch_[\d.]+_aarch64\.dmg(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-macos-arm64.dmg`, m)],
    [/^RiftWatch_[\d.]+_amd64\.AppImage(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-linux-x64.AppImage`, m)],
    [/^RiftWatch_[\d.]+_amd64\.deb(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-linux-x64.deb`, m)],
    [/^RiftWatch[_-][\d.]+-1\.x86_64\.rpm(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-linux-x64.rpm`, m)],
    [/^RiftWatch_x64\.app\.tar\.gz(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-macos-x64.app.tar.gz`, m)],
    [/^RiftWatch_aarch64\.app\.tar\.gz(\.sig)?$/, (m) => withSig(`RiftWatch-${ver}-macos-arm64.app.tar.gz`, m)],
    [/^riftwatch-backend-v[\d.]+-windows-x64\.exe$/, () => `riftwatch-backend-v${ver}-windows-x64.exe`],
  ];
  for (const [re, fn] of rules) {
    const m = name.match(re);
    if (m) return fn(m);
  }
  return name;
}

/** "2026-12-11" -> "11 December 2026" */
function longDate(iso) {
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
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${months[m - 1]} ${y}`;
}

/** The body of a release opens with its version — one heading or the other. */
function bodyMatches(body, ver) {
  const text = body ?? "";
  return text.startsWith(`## What's new in ${ver}`) || text.startsWith(`# RiftWatch v${ver}`);
}

/**
 * Body for a version, taken from its CHANGELOG.md section.
 *
 * Every release body opens with the day the release originally shipped, so
 * the date is visible on the release page even though GitHub itself always
 * stamps a release with the moment it was (re)published.
 */
export function changelogBody(oldTag) {
  const ver = linearVersion(oldTag);
  const text = readFileSync(CHANGELOG, "utf8");
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`## [${ver}]`));
  if (start < 0) throw new Error(`no CHANGELOG section for ${ver}`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i].startsWith("## [")) {
      end = i;
      break;
    }
  }
  const header = lines[start].match(/^## \[([\d.]+)\] - (\d{4}-\d{2}-\d{2})/);
  const released = header ? `_Released ${longDate(header[2])}_\n\n` : "";
  const section = lines
    .slice(start + 1, end)
    .join("\n")
    .trim()
    .replace(new RegExp(`^# RiftWatch v${ver.replace(/\./g, "\\.")}[^\\n]*\\n+`), "")
    // Drop the link reference block at the bottom of the file.
    .replace(/\n*\[[^\]]+\]:.*$/s, "")
    .replace(/\n{3,}/g, "\n\n");
  // The first release is an introduction, not a list of changes.
  if (ver === "1.0.0") {
    return `# RiftWatch v1.0.0 — Initial Release\n\n${released}${section}\n`;
  }
  return `## What's new in ${ver}\n\n${released}${section}\n`;
}

/** Point every updater URL in latest.json at the renamed assets. */
function rewriteLatestJson(text, oldTag, newTag, notes) {
  const newVer = linearVersion(newTag);
  const data = JSON.parse(text);
  data.version = newVer;
  // The updater feed doubles as the "what's new" source for the in-app
  // update prompt, so it carries the same notes as the release page.
  const body = notes?.trim();
  if (body) {
    data.notes = body;
  } else {
    try {
      data.notes = changelogBody(newTag).trim();
    } catch {
      // No changelog section for this version — keep whatever notes exist.
    }
  }
  for (const platform of Object.values(data.platforms ?? {})) {
    let url = String(platform.url ?? "");
    url = url.replace(`/download/${oldTag}/`, `/download/${newTag}/`);
    const file = url.split("/").pop();
    if (file) url = url.slice(0, url.length - file.length) + newAssetName(file, newTag);
    platform.url = url;
  }
  return JSON.stringify(data, null, 2) + "\n";
}

async function renameRelease(oldTag, newTag) {
  const newVer = linearVersion(newTag);
  const renumbering = oldTag !== newTag;

  const release = findRelease(oldTag);
  if (!release) throw new Error(`release ${oldTag} not found`);

  // Renaming a tag makes GitHub regenerate the notes, clobbering any body set
  // in the same edit. So: rename first, set the body LAST (after assets and
  // the old-tag cleanup), then verify.
  if (renumbering) {
    run(["release", "edit", oldTag, "--repo", REPO, "--tag", newTag, "--title", `RiftWatch ${newTag}`]);
    console.log(`${oldTag} -> ${newTag}: tag and title updated`);
  }

  let latestAsset = null;
  const existingNames = new Set(release.assets.map((a) => a.name));
  for (const asset of release.assets) {
    if (asset.name === "latest.json") {
      latestAsset = asset;
      continue;
    }
    const renamed = newAssetName(asset.name, newTag);
    if (renamed === asset.name) {
      console.log(`  keeping ${asset.name}`);
      continue;
    }
    // A re-run can leave both the old and the new name in place — the
    // already renamed asset wins, the leftover is dropped.
    if (existingNames.has(renamed)) {
      ghJson("DELETE", `repos/${REPO}/releases/assets/${asset.id}`);
      console.log(`  dropped duplicate ${asset.name} (${renamed} already exists)`);
      continue;
    }
    ghJson("PATCH", `repos/${REPO}/releases/assets/${asset.id}`, { name: renamed });
    console.log(`  ${asset.name} -> ${renamed}`);
  }

  if (latestAsset) {
    const raw = run([
      "api",
      `repos/${REPO}/releases/assets/${latestAsset.id}`,
      "-H",
      "Accept: application/octet-stream",
    ]);
    const rewritten = rewriteLatestJson(raw, oldTag, newTag, release.body);
    ghJson("DELETE", `repos/${REPO}/releases/assets/${latestAsset.id}`);
    const dir = join(tmpdir(), `riftwatch-latest-${newVer}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const tmp = join(dir, "latest.json");
    writeFileSync(tmp, rewritten, "utf8");
    try {
      await uploadBinary(release.id, tmp, "latest.json");
    } finally {
      // The scratch folder does not stay behind.
      rmSync(dir, { recursive: true, force: true });
    }
    console.log("  latest.json rewritten");
  }

  if (renumbering) {
    try {
      ghJson("DELETE", `repos/${REPO}/git/refs/tags/${oldTag}`);
      console.log(`  deleted old tag ${oldTag}`);
    } catch {
      console.log(`  old tag ${oldTag} already gone`);
    }

    const tmpBody = join(tmpdir(), `riftwatch-body-${newVer}.md`);
    writeFileSync(tmpBody, changelogBody(oldTag), "utf8");
    run(["release", "edit", newTag, "--repo", REPO, "--notes-file", tmpBody]);
    unlinkSync(tmpBody);
    await new Promise((r) => setTimeout(r, 4000));
    const check = findRelease(newTag);
    if (!bodyMatches(check.body, newVer)) {
      throw new Error(`body for ${newTag} did not stick: ${JSON.stringify(check.body?.slice(0, 60))}`);
    }
    console.log(`  body set for ${newTag}`);
  }
}

async function setBody(tag) {
  const ver = linearVersion(tag);
  const release = findRelease(tag);
  setReleaseBody(release.id, changelogBody(tag), tag);
  await new Promise((r) => setTimeout(r, 3000));
  const check = findRelease(tag);
  if (!bodyMatches(check.body, ver)) {
    throw new Error(`body for ${tag} did not stick: ${JSON.stringify(check.body?.slice(0, 60))}`);
  }
  console.log(`body set for ${tag}`);
}

const [arg1, arg2] = process.argv.slice(2);
// Only run the CLI when the file is executed directly — importing the module
// (tests, tooling) must not touch GitHub.
const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invokedDirectly) {
  if (!arg1) {
    console.error("usage: rename-release-assets.mjs <tag> [<newTag>] | --body <tag>");
    process.exit(1);
  }
  if (arg1 === "--body") {
    if (!arg2) {
      console.error("usage: rename-release-assets.mjs --body <tag>");
      process.exit(1);
    }
    await setBody(arg2);
  } else {
    await renameRelease(arg1, arg2 ?? arg1);
  }
  console.log("done");
}
