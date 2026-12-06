// Tests for `movie_providers.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn component_encoding_matches_encode_uri_component() {
    assert_eq!(encode_component("a b"), "a%20b");
    assert_eq!(encode_component("a/b"), "a%2Fb");
    assert_eq!(encode_component("a-b_c.d!~*'()"), "a-b_c.d!~*'()");
}

#[test]
fn vidlink_token_uses_a_zero_nonce() {
    let token = vidlink_token_with_expiry(42, 1234);
    let prefix = URL_SAFE_NO_PAD.decode(&token[..32]).unwrap();
    assert_eq!(prefix, vec![0u8; 24]);
}

#[test]
fn vidlink_token_contains_the_id_and_expiry() {
    let expiry = 1_700_000_000_u64;
    let token = vidlink_token_with_expiry(42, expiry);
    let boxed = URL_SAFE_NO_PAD.decode(token).unwrap();
    let cipher = XSalsa20Poly1305::new(Key::from_slice(&VIDLINK_PUBLIC_KEY));
    let payload = cipher
        .decrypt(Nonce::from_slice(&[0u8; 24]), boxed[24..].as_ref())
        .unwrap();
    assert_eq!(&payload[..2], b"42");
    assert_eq!(u64::from_be_bytes(payload[2..].try_into().unwrap()), expiry);
}

#[test]
fn vidlink_token_is_unpadded_base64url() {
    let token = vidlink_token_with_expiry(42, 1234);
    assert!(!token.contains('='));
    assert!(!token.contains('+'));
    assert!(!token.contains('/'));
}

#[test]
fn movie_paths_include_only_the_movie_id() {
    let (api, page) = vidlink_paths("token", 42, "movie", Some(1), Some(2));
    assert_eq!(api, "/api/b/movie/token");
    assert_eq!(page, "/movie/42");
}

#[test]
fn tv_paths_include_season_and_episode() {
    let (api, page) = vidlink_paths("token", 42, "tv", Some(2), Some(3));
    assert_eq!(api, "/api/b/tv/token/2/3");
    assert_eq!(page, "/tv/42/2/3");
}

#[test]
fn tv_paths_default_to_the_first_episode() {
    let (api, page) = vidlink_paths("token", 42, "tv", None, None);
    assert_eq!(api, "/api/b/tv/token/1/1");
    assert_eq!(page, "/tv/42/1/1");
}
