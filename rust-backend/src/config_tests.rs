// Tests for `config.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn env_string_uses_the_default_when_missing() {
    assert_eq!(env_str_value(None, "fallback"), "fallback");
}

#[test]
fn env_string_trims_values() {
    assert_eq!(env_str_value(Some("  value  ".into()), "fallback"), "value");
}

#[test]
fn env_string_uses_the_default_when_blank() {
    assert_eq!(env_str_value(Some("   ".into()), "fallback"), "fallback");
}

#[test]
fn env_list_uses_defaults_when_missing() {
    assert_eq!(
        env_list_value(None, &["https://one.test", "https://two.test"]),
        vec!["https://one.test", "https://two.test"]
    );
}

#[test]
fn env_list_splits_comma_separated_values() {
    assert_eq!(
        env_list_value(Some("https://one.test,https://two.test".into()), &[]),
        vec!["https://one.test", "https://two.test"]
    );
}

#[test]
fn env_list_removes_blank_entries() {
    assert_eq!(
        env_list_value(Some("one,,  ,two".into()), &[]),
        vec!["one", "two"]
    );
}

#[test]
fn env_list_normalizes_trailing_slashes() {
    assert_eq!(
        env_list_value(Some("https://one.test///".into()), &[]),
        vec!["https://one.test"]
    );
}

#[test]
fn env_list_falls_back_for_a_blank_value() {
    assert_eq!(
        env_list_value(Some("   ".into()), &["default.test"]),
        vec!["default.test"]
    );
}

#[test]
fn normalize_base_trims_and_removes_slashes() {
    assert_eq!(
        normalize_base("  https://one.test///  "),
        "https://one.test"
    );
}

#[test]
fn mirror_list_keeps_explicit_labels() {
    let entries = vec!["https://one.test|Custom".to_string()];
    assert_eq!(
        parse_mirror_list(&entries, &[]),
        vec![("https://one.test".into(), "Custom".into())]
    );
}

#[test]
fn mirror_list_reuses_known_default_labels() {
    let entries = vec!["https://one.test".to_string()];
    let defaults = [("https://one.test", "Known")];
    assert_eq!(
        parse_mirror_list(&entries, &defaults),
        vec![("https://one.test".into(), "Known".into())]
    );
}

#[test]
fn mirror_list_generates_a_label_for_an_unknown_host() {
    let entries = vec!["https://new.test".to_string()];
    assert_eq!(
        parse_mirror_list(&entries, &[]),
        vec![("https://new.test".into(), "Anikoto new.test".into())]
    );
}

#[test]
fn mirror_list_normalizes_the_host() {
    let entries = vec!["https://one.test/|Custom".to_string()];
    assert_eq!(
        parse_mirror_list(&entries, &[]),
        vec![("https://one.test".into(), "Custom".into())]
    );
}
