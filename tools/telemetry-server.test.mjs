import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

async function waitFor(url) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`collector did not start at ${url}`);
}

test("collector accepts anonymous events and reports counts", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "riftwatch-telemetry-"));
  const log = path.join(dir, "events.jsonl");
  const port = 18780 + Math.floor(Math.random() * 100);
  const child = spawn(process.execPath, ["tools/telemetry-server.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", TELEMETRY_LOG: log },
    stdio: "ignore",
  });

  try {
    await waitFor(`http://127.0.0.1:${port}/stats`);

    const post = await fetch(`http://127.0.0.1:${port}/telemetry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "app_open", ts: 1234, props: {} }),
    });
    assert.equal(post.status, 204);

    const stats = await (await fetch(`http://127.0.0.1:${port}/stats`)).json();
    assert.equal(stats.total, 1);
    assert.equal(stats.byEvent.app_open, 1);

    const line = await readFile(log, "utf8");
    const record = JSON.parse(line.trim());
    assert.equal(record.event, "app_open");
    assert.equal(record.ts, 1234);
  } finally {
    child.kill("SIGTERM");
    await rm(dir, { recursive: true, force: true });
  }
});

test("collector rejects malformed events", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "riftwatch-telemetry-"));
  const log = path.join(dir, "events.jsonl");
  const port = 18880 + Math.floor(Math.random() * 100);
  const child = spawn(process.execPath, ["tools/telemetry-server.mjs"], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", TELEMETRY_LOG: log },
    stdio: "ignore",
  });

  try {
    await waitFor(`http://127.0.0.1:${port}/stats`);
    const post = await fetch(`http://127.0.0.1:${port}/telemetry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ts: 1234 }),
    });
    assert.equal(post.status, 400);
  } finally {
    child.kill("SIGTERM");
    await rm(dir, { recursive: true, force: true });
  }
});
