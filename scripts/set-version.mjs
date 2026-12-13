#!/usr/bin/env node
// Sets the version of every manifest in a checkout.
//
// The release history was renumbered (0.2.x -> 1.0.x, 0.3.x -> 1.1.x), so a
// binary rebuilt from an old commit would still report "0.3.19" as its
// version even though it is published as v1.1.19 — the app would then show the
// wrong version in Settings and compare itself against the wrong release.
// This script rewrites the version everywhere before the build, so the app
// always reports the version it is actually published under.
//
//   node scripts/set-version.mjs [--root <dir>] <version>
//
// Missing files are skipped: the early web-only releases have no src-tauri.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const rootIndex = args.indexOf("--root");
const ROOT = rootIndex >= 0 ? args[rootIndex + 1] : fileURLToPath(new URL("..", import.meta.url));
const positional = args.filter((a, i) => a !== "--root" && i !== rootIndex + 1);

const version = (positional[0] ?? "").replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("usage: set-version.mjs [--root <dir>] <version>");
  process.exit(1);
}

/** Keep the file's own line endings. */
function joinLines(lines, original) {
  return lines.join(original.includes("\r\n") ? "\r\n" : "\n");
}

/** Rewrite the version of the [package] table of a Cargo.toml. */
function setCargoToml(text, newVersion) {
  const lines = text.split(/\r?\n/);
  let inPackage = false;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^\[.*\]$/.test(trimmed)) {
      inPackage = trimmed === "[package]";
      continue;
    }
    if (inPackage && /^version\s*=/.test(lines[i])) {
      const updated = lines[i].replace(/version\s*=\s*"[^"]*"/, `version = "${newVersion}"`);
      if (updated === lines[i]) return null;
      lines[i] = updated;
      return joinLines(lines, text);
    }
  }
  return null;
}

/** Rewrite the version of a package inside a Cargo.lock. */
function setCargoLock(text, packageName, newVersion) {
  const pattern = new RegExp(`(\\[\\[package\\]\\]\\r?\\nname = "${packageName}"\\r?\\nversion = ")[^"]+(")`);
  if (!pattern.test(text)) return null;
  return text.replace(pattern, `$1${newVersion}$2`);
}

/** Rewrite the version of a JSON manifest, keeping its formatting and BOM. */
function setJson(text, mutate) {
  // package-lock.json in this repository carries a UTF-8 BOM, which
  // JSON.parse rejects. Keep it verbatim so the diff stays minimal.
  const bom = text.charCodeAt(0) === 0xfeff ? "\uFEFF" : "";
  const data = JSON.parse(bom ? text.slice(1) : text);
  if (mutate(data) === false) return null;
  return bom + JSON.stringify(data, null, 2) + "\n";
}

const changed = [];

function editFile(path, transform) {
  if (!existsSync(path)) return;
  const before = readFileSync(path, "utf8");
  const after = transform(before);
  if (after === null || after === before) return;
  writeFileSync(path, after, "utf8");
  changed.push(path.replace(/\\/g, "/").replace(ROOT.replace(/\\/g, "/"), "").replace(/^\//, ""));
}

editFile(join(ROOT, "package.json"), (text) =>
  setJson(text, (d) => {
    if (d.version === version) return false;
    d.version = version;
  }),
);

editFile(join(ROOT, "package-lock.json"), (text) =>
  setJson(text, (d) => {
    let touched = false;
    if (d.version !== version) {
      d.version = version;
      touched = true;
    }
    const root = d.packages?.[""];
    if (root && root.version !== version) {
      root.version = version;
      touched = true;
    }
    return touched;
  }),
);

editFile(join(ROOT, "src-tauri", "tauri.conf.json"), (text) =>
  setJson(text, (d) => {
    if (!d.version || d.version === version) return false;
    d.version = version;
  }),
);

editFile(join(ROOT, "src-tauri", "Cargo.toml"), (text) => setCargoToml(text, version));
editFile(join(ROOT, "rust-backend", "Cargo.toml"), (text) => setCargoToml(text, version));
editFile(join(ROOT, "src-tauri", "Cargo.lock"), (text) => setCargoLock(text, "riftwatch", version));
editFile(join(ROOT, "rust-backend", "Cargo.lock"), (text) => setCargoLock(text, "riftwatch-backend", version));

console.log(`version ${version}: ${changed.length ? changed.join(", ") : "nothing to change"}`);
