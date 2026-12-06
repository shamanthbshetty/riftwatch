// Tests for `megaplay.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn sbox_spot_values() {
    assert_eq!(TABLES.0[0x00], 0x63);
    assert_eq!(TABLES.0[0x53], 0xED);
    assert_eq!(TABLES.0[0xFF], 0x16);
    assert_eq!(TABLES.1[0x63], 0x00);
    assert_eq!(TABLES.1[0xED], 0x53);
}

#[test]
fn aes256_decrypt_fips197_c3() {
    let key: [u8; 32] = core::array::from_fn(|i| i as u8);
    let cipher = [
        0x8e, 0xa2, 0xb7, 0xca, 0x51, 0x67, 0x45, 0xbf, 0xea, 0xfc, 0x49, 0x90, 0x4b, 0x49, 0x60,
        0x89,
    ];
    let rk = expand_key(&key);
    let mut block = cipher;
    decrypt_block(&rk, &mut block);
    let expected = [
        0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee,
        0xff,
    ];
    assert_eq!(block, expected);
}

#[test]
fn cbc_roundtrip_with_bad_padding_rejected() {
    // A single block whose plaintext ends in valid PKCS#7 padding.
    let key: [u8; 32] = core::array::from_fn(|i| i as u8);
    let iv = [0u8; 16];
    // Encrypt nothing is not available; just verify the padding gate rejects
    // the FIPS plaintext (last byte 0xff is not a valid pad length).
    let cipher = [
        0x8e, 0xa2, 0xb7, 0xca, 0x51, 0x67, 0x45, 0xbf, 0xea, 0xfc, 0x49, 0x90, 0x4b, 0x49, 0x60,
        0x89,
    ];
    assert!(aes256_cbc_decrypt(&key, &iv, &cipher).is_none());
}
