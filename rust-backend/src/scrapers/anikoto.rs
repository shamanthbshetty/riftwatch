// Anikoto WordPress-mirror scraper (port of src/lib/anikoto.ts). Owned by the
// stream migration. Returns StreamResult-shaped JSON objects.

use regex::Regex;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::config::{env_list, parse_mirror_list};
use crate::safe_url::is_safe_url;
use crate::title_score::identity_rank;
use scraper::{ElementRef, Html, Selector};

use super::megaplay::extract_player_sources;

const AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const CACHE_TTL: Duration = Duration::from_millis(1_800_000);
const CACHE_MAX: usize = 500;

static CACHE: LazyLock<Mutex<HashMap<String, (Value, Instant)>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static RE_DATA_ID: LazyLock<Regex> = LazyLock::new(|| Regex::new(r#"data-id="(\d+)""#).unwrap());

// Each mirror is exposed as its own player so users can fail over between them.
// Override/extend without editing source:
//   ANIKOTO_MIRRORS=https://anikoto.cz|Anikoto CZ,https://new-mirror.to|Anikoto NEW
const DEFAULT_MIRRORS: [(&str, &str); 4] = [
    ("https://anikoto.cz", "Anikoto CZ"),
    ("https://anikototv.to", "Anikoto"),
    ("https://anikoto.me", "Anikoto ME"),
    ("https://anikoto.net", "Anikoto NET"),
];

fn get_mirrors() -> Vec<(String, String)> {
    let default_entries: Vec<String> = DEFAULT_MIRRORS
        .iter()
        .map(|(h, l)| format!("{}|{}", h, l))
        .collect();
    let defaults: Vec<&str> = default_entries.iter().map(|s| s.as_str()).collect();
    let entries = env_list("ANIKOTO_MIRRORS", &defaults);
    parse_mirror_list(&entries, &DEFAULT_MIRRORS)
}

fn cache_get(key: &str) -> Option<Value> {
    let c = CACHE.lock().unwrap_or_else(|p| p.into_inner());
    c.get(key).and_then(|(v, ts)| {
        if ts.elapsed() < CACHE_TTL {
            Some(v.clone())
        } else {
            None
        }
    })
}

fn cache_set(key: String, val: Value) {
    let mut c = CACHE.lock().unwrap_or_else(|p| p.into_inner());
    if c.len() >= CACHE_MAX {
        let now = Instant::now();
        c.retain(|_, (_, ts)| now.duration_since(*ts) < CACHE_TTL);
        while c.len() >= CACHE_MAX {
            match c.iter().min_by_key(|(_, v)| v.1) {
                Some((k, _)) => {
                    let k = k.clone();
                    c.remove(&k);
                }
                None => break,
            }
        }
    }
    c.insert(key, (val, Instant::now()));
}

fn trunc(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}

fn sel(s: &str) -> Selector {
    Selector::parse(s).unwrap()
}

// axios-like GET: throws on network error and on non-2xx.
async fn get_text(client: &reqwest::Client, url: &str, timeout_ms: u64) -> Result<String, String> {
    let res = client
        .get(url)
        .header(reqwest::header::USER_AGENT, AGENT)
        .header("X-Requested-With", "XMLHttpRequest")
        .timeout(Duration::from_millis(timeout_ms))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status()));
    }
    res.text().await.map_err(|e| e.to_string())
}

// Pre-extraction source: everything StreamResult carries plus the upstream
// player label — which is often a lie ("Vidstream-1" for a Megaplay player),
// so the final name prefers the extracted playerName.
struct AnikotoSource {
    embed_url: String,
    /// The Anikoto watch page the embed was taken from. Megaplay only serves
    /// its player page when the request carries this Referer — without it the
    /// site answers with an "Error Code: 410" page.
    watch_url: String,
    label: String,
    server_label: String,
    title: String,
    dub_capable: bool,
}

fn consider(
    href: Option<&str>,
    name: &str,
    title: &str,
    seen: &mut HashSet<String>,
    candidates: &mut Vec<(String, i32)>,
) {
    let href = match href {
        Some(h) if !h.is_empty() => h,
        _ => return,
    };
    if !seen.insert(href.to_string()) {
        return;
    }
    let rank = identity_rank(title, name);
    if rank >= 0 {
        candidates.push((href.to_string(), rank));
    }
}

/// Rank the search results by how closely their title matches the wanted one.
///
/// The listing mixes series pages and individual episode permalinks, so the
/// results are ranked instead of taking the first hit.
fn rank_candidates(body: &str, title: &str) -> Vec<(String, i32)> {
    let document = Html::parse_document(body);
    let mut seen: HashSet<String> = HashSet::new();
    let mut candidates: Vec<(String, i32)> = Vec::new();

    // Each result is an .item holding a poster link plus a `a.name` title link.
    let items: Vec<ElementRef> = document.select(&sel("#list-items .item")).collect();
    if !items.is_empty() {
        let name_link_sel = sel("a.name, a.d-title");
        let href_sel = sel("a[href]");
        let img_sel = sel("img");
        for item in items {
            let name_link = item.select(&name_link_sel).next();
            let href = name_link
                .and_then(|n| n.attr("href"))
                .filter(|h| !h.is_empty())
                .or_else(|| item.select(&href_sel).next().and_then(|n| n.attr("href")));
            let name = name_link
                .map(|n| n.text().collect::<String>().trim().to_string())
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    item.select(&img_sel)
                        .next()
                        .and_then(|i| i.attr("alt"))
                        .map(String::from)
                })
                .unwrap_or_default();
            consider(href, &name, title, &mut seen, &mut candidates);
        }
    } else {
        let img_sel = sel("img");
        for node in document.select(&sel(".ani a[href], a.ani[href]")) {
            let name = node
                .attr("title")
                .filter(|s| !s.is_empty())
                .map(String::from)
                .or_else(|| {
                    node.select(&img_sel)
                        .next()
                        .and_then(|i| i.attr("alt"))
                        .map(String::from)
                })
                .unwrap_or_else(|| node.text().collect::<String>().trim().to_string());
            consider(node.attr("href"), &name, title, &mut seen, &mut candidates);
        }
    }
    candidates.sort_by_key(|(_, rank)| *rank);
    candidates
}

fn extract_data_id(body: &str) -> Option<String> {
    RE_DATA_ID.captures(body).map(|c| c[1].to_string())
}

fn select_server_jobs(
    srv_html: &str,
    mode: &str,
    ep: &str,
) -> Result<(Vec<(String, String)>, bool), String> {
    let srv_doc = Html::parse_document(srv_html);

    // Servers live under div.type[data-type="sub"|"dub"]. When the response
    // declares types we must never fall back to the other variant.
    let mut server_nodes: Vec<ElementRef> = srv_doc
        .select(&sel(&format!(
            "div.type[data-type=\"{}\"] li[data-link-id]",
            mode
        )))
        .collect();
    // Whether the audio variant was proven: only a data-type-scoped match proves
    // it. The untyped fallback (response carries no type info at all) does not.
    let verified = !server_nodes.is_empty();
    if server_nodes.is_empty() && srv_doc.select(&sel("div.type[data-type]")).next().is_none() {
        server_nodes = srv_doc.select(&sel("li[data-link-id]")).collect();
    }
    if server_nodes.is_empty() {
        return Err(format!("No {} servers for episode {}", mode, ep));
    }

    let jobs = server_nodes
        .iter()
        .filter_map(|n| {
            let link_id = n.attr("data-link-id").filter(|s| !s.is_empty())?;
            Some((
                link_id.to_string(),
                n.text().collect::<String>().trim().to_string(),
            ))
        })
        .collect();
    Ok((jobs, verified))
}

async fn resolve_from_mirror(
    client: &reqwest::Client,
    mirror: &(String, String),
    title: &str,
    ep: &str,
    mode: &str,
) -> Result<Vec<AnikotoSource>, String> {
    let (host, label) = (mirror.0.as_str(), mirror.1.as_str());

    // 1. Search — the site's own search form posts to /filter?keyword=... .
    // The old /search?keyword= path now answers with the generic browse
    // listing, so a title that is not on the first page was never found (and
    // the provider silently returned nothing). /search is kept as a fallback.
    let mut candidates: Vec<(String, i32)> = Vec::new();
    for path in ["/filter", "/search"] {
        let search_url = format!("{}{}?keyword={}", host, path, urlencoding::encode(title));
        let fetched = match get_text(client, &search_url, 8000).await {
            Ok(b) => b,
            Err(e) => {
                if path == "/filter" {
                    return Err(e);
                }
                continue;
            }
        };
        candidates = rank_candidates(&fetched, title);
        if !candidates.is_empty() {
            break;
        }
    }

    if candidates.is_empty() {
        return Err(format!("\"{}\" not found on {}", title, label));
    }

    let mut last_error = "No matching series".to_string();
    // Walk identity-ranked candidates; a show's seasons/spinoffs often split the
    // episode numbers, so the top title match may not carry the episode we need.
    for (url, rank) in candidates.iter().take(4) {
        match resolve_episode(client, host, label, url, title, ep, mode).await {
            Ok(sources) => {
                if !sources.is_empty() {
                    return Ok(sources);
                }
            }
            Err(e) => {
                last_error = trunc(&e, 90);
                // If the exact title match (rank 0) fails with "Episode X not found",
                // it likely means this is a multi-season show where the first result
                // is season 1 but we need season 2+. Continue to next candidates.
                if *rank == 0 && !last_error.contains("not found") {
                    break;
                }
            }
        }
    }
    Err(last_error)
}

async fn resolve_episode(
    client: &reqwest::Client,
    host: &str,
    label: &str,
    watch_url: &str,
    title: &str,
    ep: &str,
    mode: &str,
) -> Result<Vec<AnikotoSource>, String> {
    let absolute = if watch_url.starts_with("http") {
        watch_url.to_string()
    } else {
        format!("{}{}", host, watch_url)
    };
    // watchUrl comes from upstream search-result hrefs — a poisoned result
    // could point anywhere (internal network). Same gate as the media proxies.
    if watch_url.starts_with("http") && !is_safe_url(watch_url).await {
        return Err("Blocked unsafe watch URL".into());
    }

    // 2. Watch page -> data-id
    let watch_body = get_text(client, &absolute, 8000).await?;
    let data_id = extract_data_id(&watch_body).ok_or("Could not resolve anime ID")?;
    tracing::debug!("[anikoto] {} data-id={}", label, data_id);

    // 3. Episode list -> target episode's server payload
    let ep_body = get_text(
        client,
        &format!("{}/ajax/episode/list/{}", host, data_id),
        8000,
    )
    .await?;
    let ep_html = serde_json::from_str::<Value>(&ep_body)
        .ok()
        .and_then(|v| v.get("result").and_then(|r| r.as_str()).map(String::from))
        .unwrap_or_default();
    tracing::debug!("[anikoto] episode list bytes={}", ep_html.len());
    let ep_data_ids = {
        let ep_doc = Html::parse_document(&ep_html);
        let target = ep_doc
            .select(&sel(&format!("a[data-num=\"{}\"]", ep)))
            .next()
            .ok_or_else(|| format!("Episode {} not found", ep))?;
        // data-sub / data-dub tell us up front whether this episode has the
        // requested audio.
        if mode == "dub" && target.attr("data-dub") == Some("0") {
            return Err(format!("Episode {} has no dub on {}", ep, label));
        }
        if mode == "sub" && target.attr("data-sub") == Some("0") {
            return Err(format!("Episode {} has no sub on {}", ep, label));
        }
        let ids = target
            .attr("data-ids")
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .ok_or_else(|| format!("Episode {} not found", ep))?;
        // Drop non-Send parse state before returning.
        let _ = target;
        ids
    };

    // 4. Server list, restricted to the requested audio type
    let srv_body = get_text(
        client,
        &format!("{}/ajax/server/list?servers={}", host, ep_data_ids),
        8000,
    )
    .await?;
    let srv_html = serde_json::from_str::<Value>(&srv_body)
        .ok()
        .and_then(|v| v.get("result").and_then(|r| r.as_str()).map(String::from))
        .unwrap_or_default();
    let (jobs, verified) = select_server_jobs(&srv_html, mode, ep)?;
    tracing::debug!(
        "[anikoto] {} mode={} servers={} verified={}",
        label,
        mode,
        jobs.len(),
        verified
    );

    let mut last_error = "All servers failed".to_string();
    // Try EVERY server the provider lists, not just the first one. Anikoto
    // offers several mirrors of the same player (HD-1/HD-2/Vidstream/VidPlay)
    // and they point at *different* CDNs — one of them being blocked by
    // Cloudflare says nothing about the others. Offering only the first server
    // made the whole Anikoto entry look broken.
    let attempts = jobs.iter().map(|(link_id, name)| {
        try_server(
            client, host, link_id, name, title, label, mode, verified, &absolute,
        )
    });
    let settled = futures::future::join_all(attempts).await;
    let mut out: Vec<AnikotoSource> = Vec::new();
    for ((link_id, name), result) in jobs.iter().zip(settled) {
        match result {
            Ok(Some(src)) => out.push(src),
            Ok(None) => tracing::debug!("[anikoto] {} skipped (variant mismatch)", name),
            Err(e) => {
                tracing::debug!("[anikoto] {} ({}): {}", name, link_id, trunc(&e, 120));
                last_error = e;
            }
        }
    }
    if out.is_empty() {
        Err(last_error)
    } else {
        Ok(out)
    }
}

// Returns Ok(None) for a silent skip (no embed URL / unsafe) and Err for a
// failure that should become the reported lastError.
// The parameter list mirrors the server HTML attributes one-to-one; grouping
// them would obscure which field each value came from.
#[allow(clippy::too_many_arguments)]
async fn try_server(
    client: &reqwest::Client,
    host: &str,
    link_id: &str,
    name: &str,
    title: &str,
    label: &str,
    mode: &str,
    verified: bool,
    referer: &str,
) -> Result<Option<AnikotoSource>, String> {
    let server_url = format!("{}/ajax/server?get={}", host, link_id);
    let body = get_text(client, &server_url, 8000)
        .await
        .map_err(|e| format!("{}: {}", name, trunc(&e, 60)))?;
    let embed_url = serde_json::from_str::<Value>(&body).ok().and_then(|v| {
        v.get("result")
            .and_then(|r| r.get("url"))
            .and_then(|u| u.as_str())
            .map(String::from)
    });
    let embed_url = match embed_url {
        Some(u) if u.starts_with("http") => u,
        _ => return Ok(None),
    };
    // Megaplay embeds encode the audio variant as a trailing /sub or /dub.
    // Some upstream "dub" server lists still point at the Japanese file —
    // reject that here instead of playing Japanese under a DUB selection.
    // The CDN selector ("?s=bcdn") hides the variant in a raw string compare,
    // so the path is what decides.
    let variant = url::Url::parse(&embed_url)
        .map(|u| {
            u.path()
                .trim_end_matches('/')
                .rsplit('/')
                .next()
                .unwrap_or("")
                .to_string()
        })
        .unwrap_or_else(|_| {
            embed_url
                .trim_end_matches('/')
                .rsplit('/')
                .next()
                .unwrap_or("")
                .to_string()
        });
    if (mode == "dub" && variant.eq_ignore_ascii_case("sub"))
        || (mode == "sub" && variant.eq_ignore_ascii_case("dub"))
    {
        return Ok(None);
    }
    // embedUrl is built from upstream-controlled data — SSRF gate before fetch.
    if !is_safe_url(&embed_url).await {
        return Ok(None);
    }

    // The player page itself is the real availability check — upstream embeds
    // answer 200 with an "Error Code:" body when a source has been taken down.
    // Megaplay only serves that page when the request carries the Anikoto
    // watch page as Referer, so it has to be sent here as well.
    let check = client
        .get(&embed_url)
        .header(reqwest::header::USER_AGENT, AGENT)
        .header(reqwest::header::REFERER, referer)
        .header("X-Requested-With", "XMLHttpRequest")
        .timeout(Duration::from_millis(5000))
        .send()
        .await
        .map_err(|e| format!("{}: {}", name, trunc(&e.to_string(), 60)))?;
    let status = check.status().as_u16();
    let page = check
        .text()
        .await
        .map_err(|e| format!("{}: {}", name, trunc(&e.to_string(), 60)))?;
    if status >= 400 || page.contains("Error Code:") {
        return Err(format!("{}: HTTP {}", name, status));
    }

    Ok(Some(AnikotoSource {
        embed_url,
        watch_url: referer.to_string(),
        label: label.to_string(),
        server_label: name.to_string(),
        title: title.to_string(),
        // true only when the server was matched inside the data-type block for
        // this mode; the untyped fallback cannot promise dub.
        dub_capable: verified,
    }))
}

pub async fn get_anikoto_embeds(
    client: &reqwest::Client,
    title: &str,
    ep: &str,
    mode: &str,
) -> Result<Vec<Value>, String> {
    let key = format!("anikoto|{}|{}|{}", urlencoding::encode(title), ep, mode);
    if let Some(cached) = cache_get(&key) {
        return Ok(cached.as_array().cloned().unwrap_or_default());
    }

    // Mirrors are clones of one WordPress install and usually resolve to the
    // identical upstream player, so results are deduped by embed URL.
    let mirrors = get_mirrors();
    let futures = mirrors
        .iter()
        .map(|m| resolve_from_mirror(client, m, title, ep, mode));
    let settled = futures::future::join_all(futures).await;

    let mut seen: HashSet<String> = HashSet::new();
    let mut resolved: Vec<AnikotoSource> = Vec::new();
    let mut collapsed = false;
    let mut last_error = String::new();
    for result in settled {
        match result {
            Ok(list) => {
                for r in list {
                    if !seen.insert(r.embed_url.clone()) {
                        collapsed = true;
                        continue;
                    }
                    resolved.push(r);
                }
            }
            Err(e) => {
                tracing::debug!("[anikoto] mirror failed: {}", trunc(&e, 120));
                last_error = e;
            }
        }
    }
    if resolved.is_empty() {
        // Report the failure instead of silently returning an empty list — the
        // caller logs it and the user gets a meaningful error.
        return Err(if last_error.is_empty() {
            "No servers found".to_string()
        } else {
            last_error
        });
    }

    // Several mirrors pointed at the same player — drop the mirror suffix so
    // the server button just reads "Anikoto <player>".
    if collapsed {
        for r in &mut resolved {
            r.label = "Anikoto".to_string();
        }
    }

    // Unique player pages usually expose a direct stream. Extraction runs once
    // per unique embed — mirrors share the same player, so it happens after
    // the dedupe above, not per mirror. On any failure the embed remains as
    // fallback. All embeds are extracted in parallel: every server costs a
    // player page + getSources round-trip plus a subtitle check per track.
    let extractions = resolved
        .iter()
        .map(|r| extract_player_sources(client, &r.embed_url, &r.watch_url));
    let extracted_all = futures::future::join_all(extractions).await;

    let mut results: Vec<Value> = Vec::new();
    for (r, extracted) in resolved.into_iter().zip(extracted_all) {
        let extracted = extracted.unwrap_or_default().into_iter().next();
        // The extractor proved this server's media is unreachable (blocked
        // segment host) — offering it would only add a dead entry to the
        // server list.
        if extracted
            .as_ref()
            .and_then(|v| v.get("dead"))
            .and_then(|v| v.as_bool())
            == Some(true)
        {
            tracing::debug!("[anikoto] skipping dead server {}", r.server_label);
            continue;
        }
        let player = extracted
            .as_ref()
            .and_then(|v| v.get("playerName"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty());
        // Every Megaplay server reports the same player name, so the upstream
        // server label is what tells them apart ("VidPlay", "HD-1", ...).
        let detail = if r.server_label.is_empty() {
            player.unwrap_or("").to_string()
        } else {
            r.server_label.clone()
        };
        let server_name = format!("{} {}", r.label, detail).trim().to_string();
        let mut obj = Map::new();
        obj.insert("embedUrl".into(), json!(r.embed_url));
        obj.insert("title".into(), json!(r.title));
        obj.insert("dubCapable".into(), json!(r.dub_capable));
        obj.insert("serverName".into(), json!(server_name));
        if let Some(ex) = extracted {
            if let Some(m) = ex.as_object() {
                for (k, v) in m {
                    obj.insert(k.clone(), v.clone());
                }
            }
        }
        results.push(Value::Object(obj));
    }

    if !results.is_empty() {
        cache_set(key, json!(results));
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn consider_ignores_empty_links() {
        let mut seen = HashSet::new();
        let mut candidates = Vec::new();
        consider(None, "Naruto", "Naruto", &mut seen, &mut candidates);
        consider(Some(""), "Naruto", "Naruto", &mut seen, &mut candidates);
        assert!(candidates.is_empty());
    }

    #[test]
    fn consider_keeps_the_best_identity_rank() {
        let mut seen = HashSet::new();
        let mut candidates = Vec::new();
        consider(
            Some("/show"),
            "Naruto",
            "Naruto",
            &mut seen,
            &mut candidates,
        );
        assert_eq!(candidates[0].1, 0);
    }

    #[test]
    fn consider_deduplicates_hrefs() {
        let mut seen = HashSet::new();
        let mut candidates = Vec::new();
        consider(
            Some("/show"),
            "Naruto",
            "Naruto",
            &mut seen,
            &mut candidates,
        );
        consider(
            Some("/show"),
            "Naruto",
            "Naruto",
            &mut seen,
            &mut candidates,
        );
        assert_eq!(candidates.len(), 1);
    }

    #[test]
    fn consider_rejects_an_unrelated_title() {
        let mut seen = HashSet::new();
        let mut candidates = Vec::new();
        consider(
            Some("/other"),
            "Bleach",
            "Naruto",
            &mut seen,
            &mut candidates,
        );
        assert!(candidates.is_empty());
    }

    #[test]
    fn rank_candidates_puts_the_exact_title_first() {
        let body = r#"
            <div id="list-items">
                <div class="item"><a class="name" href="/other">Bleach</a></div>
                <div class="item"><a class="name" href="/right">Naruto</a></div>
            </div>"#;
        let ranked = rank_candidates(body, "Naruto");
        assert_eq!(ranked[0].0, "/right");
        assert_eq!(ranked[0].1, 0);
    }

    #[test]
    fn rank_candidates_supports_the_legacy_listing_markup() {
        let body = r#"
            <div class="ani"><a href="/show" title="Naruto"><img alt="Naruto"></a></div>
            <div class="ani"><a href="/other" title="Bleach"></a></div>"#;
        let ranked = rank_candidates(body, "Naruto");
        assert_eq!(ranked.len(), 1);
        assert_eq!(ranked[0].0, "/show");
    }

    #[test]
    fn data_id_is_extracted_from_the_watch_page() {
        assert_eq!(
            extract_data_id(r#"<div data-id="12345"></div>"#).as_deref(),
            Some("12345")
        );
    }

    #[test]
    fn data_id_extraction_rejects_missing_ids() {
        assert_eq!(extract_data_id("<div></div>"), None);
        assert_eq!(extract_data_id(r#"data-id="abc""#), None);
    }

    #[test]
    fn server_selection_uses_the_requested_sub_block() {
        let html = r#"
            <div class="type" data-type="sub"><ul><li data-link-id="s1">Sub</li></ul></div>
            <div class="type" data-type="dub"><ul><li data-link-id="d1">Dub</li></ul></div>"#;
        let (jobs, verified) = select_server_jobs(html, "sub", "1").unwrap();
        assert_eq!(jobs, vec![("s1".to_string(), "Sub".to_string())]);
        assert!(verified);
    }

    #[test]
    fn server_selection_uses_the_requested_dub_block() {
        let html = r#"
            <div class="type" data-type="sub"><ul><li data-link-id="s1">Sub</li></ul></div>
            <div class="type" data-type="dub"><ul><li data-link-id="d1">Dub</li></ul></div>"#;
        let (jobs, verified) = select_server_jobs(html, "dub", "1").unwrap();
        assert_eq!(jobs[0].0, "d1");
        assert!(verified);
    }

    #[test]
    fn server_selection_does_not_fall_back_to_the_other_variant() {
        let html =
            r#"<div class="type" data-type="sub"><ul><li data-link-id="s1">Sub</li></ul></div>"#;
        assert!(select_server_jobs(html, "dub", "1").is_err());
    }

    #[test]
    fn untyped_server_fallback_is_not_verified() {
        let html = r#"<ul><li data-link-id="one">Server</li></ul>"#;
        let (jobs, verified) = select_server_jobs(html, "dub", "1").unwrap();
        assert_eq!(jobs.len(), 1);
        assert!(!verified);
    }
}
