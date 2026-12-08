// Tests for the player-facing server labels.

use super::*;

#[test]
fn servers_get_riftwatch_labels_in_order() {
    let mut sources = vec![
        json!({ "sourceName": "Anikoto HD-2" }),
        json!({ "sourceName": "Aniwatch Direct" }),
        json!({ "sourceName": "Anizone" }),
    ];
    brand_sources(&mut sources);

    // The stable identity is untouched, so saved provider preferences and
    // the referer rules in the player keep working.
    assert_eq!(sources[0]["sourceName"], "Anikoto HD-2");
    assert_eq!(sources[0]["displayName"], "Rift HD");
    assert_eq!(sources[1]["displayName"], "Rift Stream");
    assert_eq!(sources[2]["displayName"], "Rift Direct");
}

#[test]
fn extra_servers_get_numbered_labels() {
    let mut sources: Vec<Value> = (0..10)
        .map(|i| json!({ "sourceName": format!("S{i}") }))
        .collect();
    brand_sources(&mut sources);
    assert_eq!(sources[7]["displayName"], "Rift Extra");
    assert_eq!(sources[8]["displayName"], "Rift 9");
    assert_eq!(sources[9]["displayName"], "Rift 10");
}
