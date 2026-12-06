use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::file_service::{FileSessionStore, OpenedFileDto, SaveResultDto};
use crate::recovery::{RecoveryListing, RecoveryStore};

pub struct AppState {
    pub sessions: Arc<FileSessionStore>,
    pub recovery: Arc<RecoveryStore>,
}

fn data_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_data_dir()
        .expect("app data dir")
}

fn register_paths_impl(
    sessions: &FileSessionStore,
    paths: Vec<String>,
) -> Result<Vec<OpenedFileDto>, String> {
    let mut opened = Vec::new();
    for p in paths {
        let path = PathBuf::from(&p);
        if !path.is_file() {
            continue;
        }
        sessions
            .open_path(path)
            .map(|dto| opened.push(dto))
            .map_err(|e| e.to_string())?;
    }
    Ok(opened)
}

#[tauri::command]
pub fn register_paths(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<OpenedFileDto>, String> {
    register_paths_impl(&state.sessions, paths)
}

#[tauri::command]
pub async fn pick_open_files(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<OpenedFileDto>, String> {
    let paths = app
        .dialog()
        .file()
        .add_filter("Documents", &["md", "markdown", "docx", "pdf"])
        .blocking_pick_files();

    let Some(files) = paths else {
        return Ok(vec![]);
    };

    let path_strings: Vec<String> = files
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect();

    register_paths_impl(&state.sessions, path_strings)
}

#[tauri::command]
pub fn read_file_bytes(state: State<'_, AppState>, file_id: String) -> Result<Vec<u8>, String> {
    state
        .sessions
        .read_bytes(&file_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_file_meta(state: State<'_, AppState>, file_id: String) -> Result<OpenedFileDto, String> {
    state
        .sessions
        .peek_meta(&file_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_file_bytes(
    state: State<'_, AppState>,
    file_id: String,
    bytes: Vec<u8>,
    edit_generation: u64,
) -> Result<SaveResultDto, String> {
    state
        .sessions
        .save(&file_id, bytes, edit_generation)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn notify_edit(state: State<'_, AppState>, file_id: String) -> Result<u64, String> {
    state
        .sessions
        .bump_edit_generation(&file_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_recovery_snapshot(
    app: AppHandle,
    state: State<'_, AppState>,
    file_id: String,
    bytes: Vec<u8>,
    edit_generation: u64,
) -> Result<(), String> {
    let path = state.sessions.path_for_session(&file_id).map_err(|e| e.to_string())?;
    state
        .recovery
        .write_snapshot(&file_id, &path, &bytes, edit_generation)
        .map_err(|e| e.to_string())?;
    let _ = app;
    Ok(())
}

#[tauri::command]
pub fn list_recovery_snapshots(state: State<'_, AppState>) -> Result<Vec<RecoveryListing>, String> {
    state.recovery.list_snapshots().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_recovery_snapshot(
    state: State<'_, AppState>,
    snapshot_id: String,
) -> Result<Vec<u8>, String> {
    state
        .recovery
        .read_snapshot_content(&snapshot_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn dismiss_recovery_snapshot(
    state: State<'_, AppState>,
    snapshot_id: String,
) -> Result<(), String> {
    state
        .recovery
        .remove_snapshot(&snapshot_id)
        .map_err(|e| e.to_string())
}

pub fn init_state(app: &AppHandle) -> AppState {
    let base = data_dir(app);
    let backups = base.join("backups");
    let recovery_root = base.join("recovery");
    AppState {
        sessions: Arc::new(FileSessionStore::new(backups)),
        recovery: Arc::new(RecoveryStore::new(recovery_root)),
    }
}