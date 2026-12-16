fn build_appkit_bridge() {
    use std::{env, path::PathBuf, process::Command};
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let arch = match env::var("CARGO_CFG_TARGET_ARCH").unwrap().as_str() {
        "aarch64" => "arm64",
        "x86_64" => "x86_64",
        other => panic!("Unsupported macOS architecture {other}"),
    };
    let mut archive = Command::new("xcrun");
    archive
        .args(["libtool", "-static", "-o"])
        .arg(out.join("libyworld_mac.a"));
    for module in ["macos_defaults", "macos_dock"] {
        let source = format!("src/{module}.m");
        println!("cargo:rerun-if-changed={source}");
        let object = out.join(format!("{module}.o"));
        let status = Command::new("xcrun")
            .args([
                "--sdk",
                "macosx",
                "clang",
                "-arch",
                arch,
                "-fobjc-arc",
                "-fblocks",
                "-mmacosx-version-min=15.0",
                "-O2",
                "-c",
                &source,
                "-o",
            ])
            .arg(&object)
            .status()
            .expect("macOS Command Line Tools");
        assert!(status.success(), "Could not compile {source}");
        archive.arg(object);
    }
    assert!(archive.status().expect("libtool").success());
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-lib=static=yworld_mac");
    println!("cargo:rustc-link-lib=framework=AppKit");
    println!("cargo:rustc-link-lib=framework=UniformTypeIdentifiers");
}

fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        build_appkit_bridge();
    }
    println!("cargo:rerun-if-changed=icons/dock-icon.png");
    println!("cargo:rerun-if-changed=icons/icon.icns");
    println!("cargo:rerun-if-env-changed=YWORLD_OPEN_PROBE");
    if std::env::var("YWORLD_OPEN_PROBE").ok().as_deref() == Some("1") {
        println!("cargo:rustc-env=YWORLD_OPEN_PROBE=1");
    }
    let attrs =
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&[
            "register_paths",
            "pick_open_files",
            "read_file_bytes",
            "get_file_meta",
            "save_file_bytes",
            "notify_edit",
            "write_recovery_snapshot",
            "list_recovery_snapshots",
            "read_recovery_snapshot",
            "dismiss_recovery_snapshot",
            "list_recents",
            "forget_recent",
            "find_open_session",
            "adopt_disk_baseline",
            "blank_docx_template",
            "take_pending_open_paths",
            "close_file_session",
            "exit_app",
            "write_asset_relative",
            "resolve_markdown_asset",
            "pick_save_path",
            "write_bytes_to_path",
            "perf_record",
            "preview_navigate",
            "preview_refresh",
            "preview_list_apps",
            "preview_open_with",
            "preview_choose_app",
            "preview_external",
            "preview_image",
            "preview_prompt",
            "system_defaults",
            "sync_dock_tabs",
            "take_dock_actions",
            "get_open_preferences",
            "preview_ready",
            "preview_show",
            "preview_signal",
            "set_open_preference",
            "open_in_editor",
            "editor_painted",
            "editor_handoff_failed",
            "take_editor_handoff",
            "reveal_in_finder",
        ]));
    if let Err(error) = tauri_build::try_build(attrs) {
        panic!("tauri build failed: {error}");
    }
}
