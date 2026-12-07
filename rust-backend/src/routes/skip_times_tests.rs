use super::*;

#[test]
fn only_digit_identifiers_are_accepted() {
    assert_eq!(digits("12345", 12), Some("12345"));
    assert_eq!(digits(" 42 ", 12), Some("42"));
    assert_eq!(digits("", 12), None);
    assert_eq!(digits("12/../x", 12), None);
    assert_eq!(digits("12.5", 12), None);
    assert_eq!(digits("1234567890123", 12), None);
}

#[test]
fn only_the_player_fields_survive() {
    let payload = json!({
        "found": true,
        "results": [
            {
                "skipType": "op",
                "interval": { "startTime": 0, "endTime": 89.5 },
                "skipId": "secret",
                "episodeLength": 1440
            },
            { "skipType": "ed", "interval": { "startTime": 1300, "endTime": 1440 } }
        ]
    });
    let value = normalize(&payload);
    assert_eq!(value["found"], true);
    assert_eq!(value["results"].as_array().unwrap().len(), 2);
    assert_eq!(value["results"][0]["skipType"], "op");
    assert_eq!(value["results"][0]["interval"]["endTime"], 89.5);
    assert!(value["results"][0].get("skipId").is_none());
}

#[test]
fn an_empty_or_malformed_answer_is_not_a_match() {
    let value = normalize(&json!({ "found": true, "results": [] }));
    assert_eq!(value["found"], false);
    assert!(value["results"].as_array().unwrap().is_empty());

    let value = normalize(&json!({ "found": true, "results": [{ "skipType": "op" }] }));
    assert_eq!(value["found"], false);
}
