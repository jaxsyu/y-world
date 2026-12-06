mod commands;
mod file_service;
mod recovery;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let state = commands::init_state(app.handle());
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
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}