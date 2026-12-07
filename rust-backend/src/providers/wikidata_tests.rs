use super::*;
use serde_json::json;

#[test]
fn extracts_the_first_sparql_literal() {
    let payload = json!({
        "results": {
            "bindings": [
                { "imdb": { "type": "literal", "value": "tt0133093" } }
            ]
        }
    });
    assert_eq!(
        extract_literal(&payload, "imdb").as_deref(),
        Some("tt0133093")
    );
}

#[test]
fn ignores_missing_or_empty_bindings() {
    assert_eq!(extract_literal(&json!({}), "imdb"), None);
    assert_eq!(
        extract_literal(
            &json!({ "results": { "bindings": [{ "imdb": { "value": "" } }] } }),
            "imdb"
        ),
        None
    );
}
