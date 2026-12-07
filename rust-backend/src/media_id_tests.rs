use super::*;

#[test]
fn bare_numeric_ids_remain_tmdb_ids() {
    assert_eq!(MediaId::parse("603").unwrap(), MediaId::Tmdb(603));
    assert_eq!(MediaId::parse(" 603 ").unwrap(), MediaId::Tmdb(603));
    assert_eq!(MediaId::parse("603").unwrap().to_json(), Value::from(603));
}

#[test]
fn explicit_tmdb_ids_are_accepted() {
    assert_eq!(MediaId::parse("tmdb:603").unwrap(), MediaId::Tmdb(603));
    assert_eq!(MediaId::parse("tmdb:603").unwrap().canonical(), "603");
}

#[test]
fn imdb_ids_require_an_explicit_source() {
    assert_eq!(
        MediaId::parse("imdb:tt0133093").unwrap(),
        MediaId::Imdb("tt0133093".into())
    );
    assert!(MediaId::parse("tt0133093").is_err());
}

#[test]
fn tvmaze_ids_require_an_explicit_source() {
    assert_eq!(MediaId::parse("tvmaze:169").unwrap(), MediaId::Tvmaze(169));
    assert!(!matches!(
        MediaId::parse("169").unwrap(),
        MediaId::Tvmaze(_)
    ));
}

#[test]
fn invalid_ids_are_rejected() {
    assert!(MediaId::parse("").is_err());
    assert!(MediaId::parse("0").is_err());
    assert!(MediaId::parse("tmdb:0").is_err());
    assert!(MediaId::parse("tmdb:12.3").is_err());
    assert!(MediaId::parse("imdb:tt123").is_err());
    assert!(MediaId::parse("tvmaze:abc").is_err());
    assert!(MediaId::parse("unknown:123").is_err());
}

#[test]
fn storage_key_delimiters_are_rejected() {
    assert!(MediaId::parse("imdb:tt0133093|1").is_err());
}

#[test]
fn alternative_ids_serialize_as_strings() {
    let id = MediaId::parse("imdb:tt0133093").unwrap();
    assert_eq!(id.to_json(), Value::String("imdb:tt0133093".into()));
    assert_eq!(id.canonical(), "imdb:tt0133093");
}
