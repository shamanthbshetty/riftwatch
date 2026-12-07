use super::*;

#[test]
fn the_release_fields_the_ui_needs_are_kept() {
    let value = normalize(&json!({
        "tag_name": "v0.3.15",
        "name": "RiftWatch 0.3.15",
        "body": "## Changes",
        "html_url": "https://github.com/shamanthbshetty/riftwatch/releases/tag/v0.3.15",
        "published_at": "2026-01-01T00:00:00Z",
        "assets": []
    }))
    .unwrap();
    assert_eq!(value["tag_name"], "v0.3.15");
    assert_eq!(value["name"], "RiftWatch 0.3.15");
    assert_eq!(value["body"], "## Changes");
    assert_eq!(value["published_at"], "2026-01-01T00:00:00Z");
    // Extra fields are not forwarded: the payload travels to the webview.
    assert!(value.get("assets").is_none());
}

#[test]
fn a_release_without_a_tag_is_rejected() {
    assert!(normalize(&json!({ "body": "notes" })).is_none());
    assert!(normalize(&json!({ "tag_name": "  " })).is_none());
}

#[test]
fn a_missing_name_falls_back_to_the_tag() {
    let value = normalize(&json!({ "tag_name": "v0.3.15" })).unwrap();
    assert_eq!(value["name"], "v0.3.15");
    assert_eq!(value["body"], "");
}
