// Tests for `schedule.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn schedule_defaults_for_missing_media() {
    let out = parse_schedule(&json!({"data": {"Media": null}}));
    assert_eq!(out["status"], "");
    assert!(out["nextEpisode"].is_null());
}

#[test]
fn schedule_maps_the_next_episode() {
    let response = json!({"data": {"Media": {
        "status": "RELEASING",
        "nextAiringEpisode": {"episode": 12}
    }}});
    let out = parse_schedule(&response);
    assert_eq!(out["status"], "RELEASING");
    assert_eq!(out["nextEpisode"]["episode"], 12);
}

#[test]
fn airing_lookup_finds_the_requested_episode() {
    let nodes = json!([
        {"episode": 1, "airingAt": 100},
        {"episode": 2, "airingAt": 200}
    ]);
    assert_eq!(parse_airing_at(&nodes, 2), Some(200));
}

#[test]
fn airing_lookup_ignores_missing_and_invalid_timestamps() {
    let nodes = json!([
        {"episode": 1, "airingAt": 0},
        {"episode": 2}
    ]);
    assert_eq!(parse_airing_at(&nodes, 1), None);
    assert_eq!(parse_airing_at(&nodes, 2), None);
}
