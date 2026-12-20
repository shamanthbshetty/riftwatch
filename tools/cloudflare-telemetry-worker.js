// Deploy with Cloudflare Workers + D1.
//
// 1. npm install -g wrangler
// 2. wrangler login
// 3. wrangler d1 create riftwatch-telemetry
// 4. Add the returned database_name/database_id to wrangler.telemetry.toml
// 5. wrangler d1 execute riftwatch-telemetry --remote --file tools/cloudflare-telemetry-schema.sql
// 6. wrangler deploy --config wrangler.telemetry.toml
//
// The public route is: https://your-worker.workers.dev/telemetry

const worker = {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
        },
      });
    }

    if (request.method === "POST" && url.pathname === "/telemetry") {
      let body;
      try {
        body = await request.json();
      } catch {
        return new Response("invalid json", { status: 400 });
      }

      if (!body || typeof body !== "object" || typeof body.event !== "string") {
        return new Response("invalid event", { status: 400 });
      }

      const event = body.event.slice(0, 80);
      const ts = Number(body.ts) || Date.now();
      let props = {};
      if (body.props && typeof body.props === "object") {
        for (const [key, value] of Object.entries(body.props).slice(0, 12)) {
          if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
            props[key.slice(0, 40)] = value;
          }
        }
      }

      const installId = typeof props.installId === "string" ? props.installId : "unknown";
      const platform = typeof props.platform === "string" ? props.platform : "unknown";
      await env.DB.prepare(
        "INSERT INTO telemetry_events (event, ts, props, install_id, platform) VALUES (?, ?, ?, ?, ?)",
      )
        .bind(event, ts, JSON.stringify(props), installId, platform)
        .run();

      if (installId !== "unknown") {
        await env.DB.prepare(`
          INSERT INTO telemetry_installs (install_id, platform, first_seen, last_seen)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(install_id) DO UPDATE SET
            platform = excluded.platform,
            last_seen = MAX(last_seen, excluded.last_seen)
        `)
          .bind(installId, platform, ts, ts)
          .run();
      }

      return new Response(null, {
        status: 204,
        headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" },
      });
    }

    if (request.method === "GET" && url.pathname === "/stats") {
      const result = await env.DB.prepare(
        "SELECT event, COUNT(*) AS count FROM telemetry_events GROUP BY event ORDER BY count DESC",
      ).all();
      const total = await env.DB.prepare(
        "SELECT COUNT(*) AS count, MAX(ts) AS last_seen FROM telemetry_events",
      ).first();
      const installs = await env.DB.prepare(
        "SELECT COUNT(*) AS count, MAX(last_seen) AS last_seen FROM telemetry_installs",
      ).first();
      const platforms = await env.DB.prepare(
        "SELECT platform, COUNT(*) AS count FROM telemetry_installs GROUP BY platform ORDER BY count DESC",
      ).all();

      return new Response(
        JSON.stringify(
          {
            total: total?.count ?? 0,
            uniqueInstalls: installs?.count ?? 0,
            byEvent: Object.fromEntries((result.results ?? []).map((row) => [row.event, row.count])),
            byPlatform: Object.fromEntries((platforms.results ?? []).map((row) => [row.platform, row.count])),
            lastSeen: total?.last_seen ?? null,
          },
          null,
          2,
        ),
        {
          headers: {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store",
          },
        },
      );
    }

    return new Response("not found", { status: 404 });
  },
};

export default worker;
