// Tests for this module.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn numeric_id_parser_accepts_digits() {
    assert_eq!(parse_id(&Some("123".into())), Some(123));
    assert_eq!(parse_id(&Some("0".into())), Some(0));
}

#[test]
fn numeric_id_parser_rejects_non_numeric_values() {
    assert_eq!(parse_id(&Some("12a".into())), None);
    assert_eq!(parse_id(&Some("-1".into())), None);
    assert_eq!(parse_id(&Some(String::new())), None);
    assert_eq!(parse_id(&None), None);
}
