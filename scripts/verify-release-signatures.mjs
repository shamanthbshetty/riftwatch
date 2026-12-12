#!/usr/bin/env node
// Verifies that the signature files attached to a release really cover the
// binaries next to them.
//
// Tauri signs every updater artifact with minisign. The public key lives in
// src-tauri/tauri.conf.json, so the pair can be checked locally — no build
// and no signing key needed.
//
//   node scripts/verify-release-signatures.mjs <tag> [<tag> ...]

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash, createPublicKey, verify } from "node:crypto";
import { findRelease } from "./rename-release-assets.mjs";

const REPO = process.env.GITHUB_REPOSITORY || "shamanthbshetty/riftwatch";
const CONFIG = readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8");

/** The updater public key, as base64 of the raw minisign public key file. */
function publicKey() {
  const match = CONFIG.match(/"pubkey"\s*:\s*"([^"]+)"/);
  if (!match) throw new Error("no updater pubkey in src-tauri/tauri.conf.json");
  const raw = Buffer.from(match[1], "base64");
  const line = raw
    .toString("utf8")
    .split("\n")
    .find((l) => l && !l.startsWith("untrusted"));
  if (!line) throw new Error("unexpected public key format");
  const body = Buffer.from(line.trim(), "base64");
  // sig_algorithm (2) | key_id (8) | public key (32)
  const key = body.subarray(10, 42);
  // Ed25519 SPKI DER prefix followed by the raw key.
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), key]);
  return { key: createPublicKey({ key: der, format: "der", type: "spki" }), keyId: body.subarray(2, 10) };
}

/**
 * Check a minisign signature file against a file.
 *
 * The primary signature is Ed25519 over Blake2b-512 of the file — that is the
 * part the Tauri updater checks before it replaces an install.
 */
export function verifySignature(sigText, filePath, pub) {
  const raw = Buffer.from(sigText.trim(), "base64").toString("utf8");
  const lines = raw.split(/\r?\n/);
  const primary = Buffer.from(lines[1].trim(), "base64");
  const trusted = (lines[2] ?? "").replace(/^trusted comment: /, "").trim();
  const signature = primary.subarray(10, 74);
  const prehash = createHash("blake2b512").update(readFileSync(filePath)).digest();
  if (!verify(null, prehash, pub.key, signature)) return { ok: false, reason: "primary signature" };
  return { ok: true, trusted };
}

const pub = publicKey();
const dir = mkdtempSync(join(tmpdir(), "riftwatch-verify-"));
const tags = process.argv.slice(2);

if (!tags.length) {
  rmSync(dir, { recursive: true, force: true });
  console.error("usage: verify-release-signatures.mjs <tag> [<tag> ...]");
  process.exit(1);
}

// Whatever happens, the downloads do not stay behind.
try {
  for (const tag of tags) {
    const release = findRelease(tag);
    const assets = new Map(release.assets.map((a) => [a.name, a]));
    const names = [...assets.keys()].filter((n) => n.endsWith(".sig"));
    console.log(`=== ${tag} ===`);
    for (const sigName of names) {
      const binaryName = sigName.slice(0, -4);
      const binary = assets.get(binaryName);
      if (!binary) {
        console.log(`  ${binaryName}: no binary next to the signature`);
        continue;
      }
      const sigText = execFileSync(
        "gh",
        ["api", `repos/${REPO}/releases/assets/${assets.get(sigName).id}`, "-H", "Accept: application/octet-stream"],
        { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
      );
      const binaryPath = join(dir, binaryName);
      const binaryBytes = execFileSync(
        "gh",
        ["api", `repos/${REPO}/releases/assets/${binary.id}`, "-H", "Accept: application/octet-stream"],
        { maxBuffer: 512 * 1024 * 1024 },
      );
      writeFileSync(binaryPath, binaryBytes);
      const result = verifySignature(sigText, binaryPath, pub);
      // The binaries are tens of megabytes each — drop them again as soon as
      // they are checked, and the whole folder when the run is over.
      unlinkSync(binaryPath);
      console.log(`  ${binaryName}: ${result.ok ? "OK" : "FAILED (" + result.reason + ")"}`);
      if (result.trusted) console.log(`      ${result.trusted.trim()}`);
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
