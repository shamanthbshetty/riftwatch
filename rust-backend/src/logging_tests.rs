// Tests for `logging.rs`.
//
// Kept in a separate file so the module itself stays focused on the code it
// ships; `use super::*;` still refers to the parent module.

use super::*;

#[test]
fn windows_logs_use_the_roaming_app_data_directory() {
    let dir = log_dir_for(
        Platform::Windows,
        Some(r"C:\Users\Test\AppData\Roaming"),
        Some(r"C:\Users\Test"),
        None,
    )
    .unwrap();
    assert_eq!(
        dir,
        PathBuf::from(r"C:\Users\Test\AppData\Roaming")
            .join(APP_ID)
            .join("logs")
    );
}

#[test]
fn macos_logs_use_the_library_logs_directory() {
    let dir = log_dir_for(Platform::MacOs, None, Some("/Users/test"), None).unwrap();
    assert_eq!(dir, PathBuf::from("/Users/test/Library/Logs").join(APP_ID));
}

#[test]
fn linux_logs_use_xdg_state_when_available() {
    let dir = log_dir_for(
        Platform::Linux,
        None,
        Some("/home/test"),
        Some("/home/test/state"),
    )
    .unwrap();
    assert_eq!(
        dir,
        PathBuf::from("/home/test/state").join(APP_ID).join("logs")
    );
}

#[test]
fn linux_logs_fall_back_to_local_state() {
    let dir = log_dir_for(Platform::Linux, None, Some("/home/test"), None).unwrap();
    assert_eq!(
        dir,
        PathBuf::from("/home/test/.local/state")
            .join(APP_ID)
            .join("logs")
    );
}

#[test]
fn missing_platform_directories_are_errors() {
    assert!(log_dir_for(Platform::Windows, None, Some("/home/test"), None).is_err());
    assert!(log_dir_for(Platform::MacOs, None, None, None).is_err());
    assert!(log_dir_for(Platform::Linux, None, None, None).is_err());
}

#[test]
fn rotation_decision_respects_the_size_limit() {
    assert!(!should_rotate(0, 100, 100));
    assert!(!should_rotate(50, 50, 100));
    assert!(should_rotate(51, 50, 100));
}

#[test]
fn rotated_files_use_numeric_suffixes() {
    let path = PathBuf::from("riftwatch-backend.log");
    assert_eq!(
        rotated_path(&path, 1),
        PathBuf::from("riftwatch-backend.log.1")
    );
    assert_eq!(
        rotated_path(&path, 3),
        PathBuf::from("riftwatch-backend.log.3")
    );
}

#[test]
fn writer_rotates_before_exceeding_the_limit() {
    let dir = std::env::temp_dir().join(format!("riftwatch-log-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join(LOG_FILE_NAME);
    let mut writer = RotatingFile::open(path.clone(), 10, BACKUP_COUNT).unwrap();
    writer.write_all(b"12345678").unwrap();
    writer.write_all(b"abcd").unwrap();
    assert!(rotated_path(&path, 1).exists());
    assert_eq!(fs::metadata(&path).unwrap().len(), 4);
    let _ = fs::remove_dir_all(&dir);
}
