fn main() {
  tauri_build::build();

  // `tauri_build` compiles the Windows resource (icon + application manifest)
  // and links it into binaries only. Unit-test binaries need the manifest as
  // well: the `windows` crate pulls `TaskDialogIndirect` out of `comctl32`,
  // which only the v6 side-by-side assembly exports. Without the manifest the
  // test harness fails to load with STATUS_ENTRYPOINT_NOT_FOUND (0xC0000139)
  // before a single test runs.
  #[cfg(target_os = "windows")]
  {
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR");
    let has_tests = std::path::Path::new(&manifest_dir).join("tests").is_dir();
    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR");
    let resource = std::path::Path::new(&out_dir).join("libresource.a");
    if has_tests && resource.exists() {
      println!("cargo:rustc-link-arg-tests={}", resource.display());
    }
  }
}
