// Tests for `anikoto.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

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
    let html = r#"<div class="type" data-type="sub"><ul><li data-link-id="s1">Sub</li></ul></div>"#;
    assert!(select_server_jobs(html, "dub", "1").is_err());
}

#[test]
fn untyped_server_fallback_is_not_verified() {
    let html = r#"<ul><li data-link-id="one">Server</li></ul>"#;
    let (jobs, verified) = select_server_jobs(html, "dub", "1").unwrap();
    assert_eq!(jobs.len(), 1);
    assert!(!verified);
}
