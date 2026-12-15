fn main() {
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
