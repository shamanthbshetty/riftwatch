// Tests for this module.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn schedule_page_defaults_to_one() {
    assert_eq!(parse_schedule_page(None), 1);
    assert_eq!(parse_schedule_page(Some("abc")), 1);
    assert_eq!(parse_schedule_page(Some("0")), 1);
}

#[test]
fn schedule_page_floors_fractional_values() {
    assert_eq!(parse_schedule_page(Some("2.9")), 2);
    assert_eq!(parse_schedule_page(Some("3")), 3);
}

#[test]
fn jst_time_is_formatted_in_japan_timezone() {
    assert_eq!(format_jst(1_704_067_200), "09:00");
}

#[test]
fn schedule_day_index_is_monday_first() {
    assert_eq!(day_index(1_704_067_200), 0);
}

#[test]
fn schedule_entries_sort_by_descending_score() {
    let mut entries = vec![json!({"score": 7.0}), json!({"score": 9.0})];
    sort_entries(&mut entries);
    assert_eq!(entries[0]["score"], 9.0);
}

#[test]
fn score_conversion_rounds_to_one_decimal() {
    assert_eq!(score_or_null(&json!(86)), json!(8.6));
    assert!(score_or_null(&Value::Null).is_null());
}
