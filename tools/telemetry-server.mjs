#!/usr/bin/env node
// Tiny, self-hosted telemetry collector for RiftWatch.
//
// Deploy it anywhere Node runs, then build the app with
//   NEXT_PUBLIC_TELEMETRY_URL=https://your-host/telemetry
//
// Events are appended as JSON lines to TELEMETRY_LOG (default: ./telemetry.jsonl)
// and can be checked with GET /stats. The payload contains only event names,
// timestamps and small counters — never titles, history or file paths.
//
//   node tools/telemetry-server.mjs
//   PORT=8787 TELEMETRY_LOG=/var/data/riftwatch.jsonl node tools/telemetry-server.mjs

import { createServer } from "node:http";
import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || "0.0.0.0";
const LOG = path.resolve(process.env.TELEMETRY_LOG || "telemetry.jsonl");
const MAX_BYTES = 16 * 1024;

const counts = new Map();
let total = 0;
let lastSeen = null;

async function loadExisting() {
  try {
    const text = await readFile(LOG, "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line);
        tally(event);
      } catch {
        /* skip a truncated line */
      }
    }
  } catch {
    /* a fresh log is fine */
  }
}

function tally(event) {
  total += 1;
  const name = String(event?.event ?? "unknown").slice(0, 80);
  counts.set(name, (counts.get(name) ?? 0) + 1);
  const ts = Number(event?.ts);
  if (Number.isFinite(ts)) lastSeen = Math.max(lastSeen ?? 0, ts);
}

function send(res, status, body, type = "text/plain") {
  res.writeHead(status, {
    "Content-Type": type,
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

const server = createServer((req, res) => {
  if (req.method === "OPTIONS") return send(res, 204, "");

  if (req.method === "POST" && req.url?.split("?")[0] === "/telemetry") {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", async () => {
      try {
        const event = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!event || typeof event !== "object" || typeof event.event !== "string") {
          return send(res, 400, "invalid event");
        }
        const record = {
          event: event.event.slice(0, 80),
          ts: Number(event.ts) || Date.now(),
          props: event.props && typeof event.props === "object" ? event.props : {},
        };
        await appendFile(LOG, JSON.stringify(record) + "\n", "utf8");
        tally(record);
        send(res, 204, "");
      } catch {
        send(res, 400, "invalid json");
      }
    });
    return;
  }

  if (req.method === "GET" && req.url?.split("?")[0] === "/stats") {
    return send(
      res,
      200,
      JSON.stringify(
        { total, byEvent: Object.fromEntries([...counts].sort()), lastSeen },
        null,
        2,
      ),
      "application/json",
    );
  }

  send(res, 404, "not found");
});

await loadExisting();
server.listen(PORT, HOST, () => {
  console.log(`RiftWatch telemetry collector on http://${HOST}:${PORT}`);
  console.log(`log: ${LOG}`);
});
