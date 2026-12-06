// Tests for this module.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn csv_splits_and_trims_values() {
    assert_eq!(
        csv(Some("Action, Drama".into())),
        vec![json!("Action"), json!("Drama")]
    );
}

#[test]
fn csv_ignores_empty_values() {
    assert_eq!(csv(Some("Action,, ".into())), vec![json!("Action")]);
    assert!(csv(None).is_empty());
}
