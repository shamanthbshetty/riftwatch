// The upstream probe behind /api/health.
//
// Every provider host is pinged with a short timeout; a group counts as down
// only when EVERY domain in it fails, so one dead mirror does not take the
// whole source down.

use axum::{extract::State, response::IntoResponse, Json};
use chrono::{SecondsFormat, Utc};
use serde_json::{json, Map, Value};
use std::time::{Duration, Instant};

use crate::config;
use crate::AppState;

// ── /api/health ──

const CHROME_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

struct Probe {
    ok: bool,
    status: Value,
    latency_ms: u64,
}

async fn probe(client: &reqwest::Client, url: &str) -> Probe {
    let start = Instant::now();
    match client
        .get(url)
        .header("User-Agent", CHROME_UA)
        .timeout(Duration::from_secs(6))
        .send()
        .await
    {
        // Any HTTP response (even 404/403) proves DNS + TCP + TLS work — only
        // 5xx / network throws count as down.
        Ok(res) => Probe {
            ok: res.status().as_u16() < 500,
            status: json!(res.status().as_u16()),
            latency_ms: start.elapsed().as_millis() as u64,
        },
        Err(e) => Probe {
            ok: false,
            status: json!(e.to_string().chars().take(80).collect::<String>()),
            latency_ms: start.elapsed().as_millis() as u64,
        },
    }
}

async fn probe_group(
    client: &reqwest::Client,
    bases: &[String],
    suffix: &str,
) -> Vec<(String, Probe)> {
    let futs = bases.iter().map(|b| {
        let url = format!("{}{}", b, suffix);
        async move { (b.clone(), probe(client, &url).await) }
    });
    futures::future::join_all(futs).await
}

fn probe_obj(probes: Vec<(String, Probe)>) -> Value {
    let mut m = Map::new();
    for (k, p) in probes {
        m.insert(
            k,
            json!({ "ok": p.ok, "status": p.status, "latencyMs": p.latency_ms }),
        );
    }
    Value::Object(m)
}

fn any_down(probes: &[(String, Probe)]) -> bool {
    probes.iter().all(|(_, p)| !p.ok)
}

pub async fn health(State(state): State<AppState>) -> impl IntoResponse {
    let aniwatch_bases = config::env_list("ANIWATCH_BASES", &["https://aniwatch.co.at"]);
    let anikoto_raw = config::env_list(
        "ANIKOTO_MIRRORS",
        &[
            "https://anikoto.cz",
            "https://anikototv.to",
            "https://anikoto.me",
            "https://anikoto.net",
        ],
    );
    let anikoto_hosts: Vec<String> = anikoto_raw
        .iter()
        .filter_map(|e| e.split('|').next())
        .map(|h| h.trim().to_string())
        .filter(|h| !h.is_empty())
        .collect();
    let kb_default = config::env_str("KENJITSU_BASE", "https://kenjitsu.vercel.app");
    let kenjitsu_bases = config::env_list("KENJITSU_BASES", &[kb_default.as_str()]);
    let backend = config::env_str("ALLANIME_BACKEND", "mkissa.net");
    let backend = backend
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://");
    let allanime_url = format!("https://api.{}/api", backend);
    let vidsrc_domains = config::env_list(
        "VIDSRC_DOMAINS",
        &[
            "https://vidsrc.sh",
            "https://vidsrc2.ru",
            "https://vidsrc.ir",
            "https://vsembed.su",
        ],
    );

    let (aniwatch, anikoto, kenjitsu, allanime, vidsrc) = tokio::join!(
        probe_group(&state.http_safe, &aniwatch_bases, "/"),
        probe_group(&state.http_safe, &anikoto_hosts, "/"),
        probe_group(
            &state.http_safe,
            &kenjitsu_bases,
            "/api/anizone/anime/search?q=naruto"
        ),
        probe(&state.http_safe, &allanime_url),
        probe_group(&state.http_safe, &vidsrc_domains, "/"),
    );

    let ok = !any_down(&aniwatch) || !any_down(&anikoto) || !any_down(&kenjitsu);
    Json(json!({
        "ok": ok,
        "ts": Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
        "upstreams": {
            "aniwatch": probe_obj(aniwatch),
            "anikoto": probe_obj(anikoto),
            "kenjitsu": probe_obj(kenjitsu),
            "allanime": json!({ "ok": allanime.ok, "status": allanime.status, "latencyMs": allanime.latency_ms }),
            "vidsrc": probe_obj(vidsrc),
        },
        "hint": "A group counts as down only when EVERY domain in it fails. If one domain is down, override via ANIWATCH_BASES / ANIKOTO_MIRRORS / KENJITSU_BASES / ALLANIME_BACKEND / VIDSRC_DOMAINS (see .env.example) and restart.",
    }))
}
