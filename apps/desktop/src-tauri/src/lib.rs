mod commands;
mod file_service;
#[cfg(all(target_os = "macos", not(debug_assertions)))]
mod macos_dock_icon;
mod recents;
mod recovery;

use tauri::{Manager, RunEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let pending = commands::collect_launch_file_paths();
            let state = commands::init_state(app.handle());
            *state.pending_open_paths.lock().unwrap() = pending;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::register_paths,
            commands::pick_open_files,
            commands::read_file_bytes,
            commands::get_file_meta,
            commands::save_file_bytes,
            commands::notify_edit,
            commands::write_recovery_snapshot,
            commands::list_recovery_snapshots,
            commands::read_recovery_snapshot,
            commands::dismiss_recovery_snapshot,
            commands::list_recents,
            commands::forget_recent,
            commands::find_open_session,
            commands::adopt_disk_baseline,
            commands::blank_docx_template,
            commands::take_pending_open_paths,
            commands::close_file_session,
            commands::write_asset_relative,
            commands::resolve_markdown_asset,
            commands::pick_save_path,
            commands::write_bytes_to_path,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|_app_handle, event| {
            match event {
                RunEvent::Ready | RunEvent::Resumed => {
                    // Release only: running Dock tile (dev keeps Tauri’s square embed — OK).
                    #[cfg(all(target_os = "macos", not(debug_assertions)))]
                    macos_dock_icon::apply();
                }
                _ => {}
            }
        });
}
