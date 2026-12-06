// Tests for this module.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn az_letter_defaults_to_a() {
    assert_eq!(normalize_az_letter(None), "A");
    assert_eq!(normalize_az_letter(Some("bad")), "A");
}

#[test]
fn az_letter_uppercases_single_letters() {
    assert_eq!(normalize_az_letter(Some("b")), "B");
    assert_eq!(normalize_az_letter(Some("Z")), "Z");
}

#[test]
fn az_letter_maps_special_categories() {
    assert_eq!(normalize_az_letter(Some("other")), "#");
    assert_eq!(normalize_az_letter(Some("0-9")), "0");
}
