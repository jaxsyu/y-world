use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, State, WebviewWindow};

fn preview_label(label: &str) -> bool {
    label.starts_with("pv") || label.starts_with("pe")
}

fn write_allowed(label: &str, sessions: &FileSessionStore, file_id: Option<&str>) -> bool {
    !preview_label(label) && file_id.is_none_or(|id| matches!(sessions.is_read_only(id), Ok(false)))
}

fn reject_write(
    window: &WebviewWindow,
    state: &AppState,
    file_id: Option<&str>,
) -> Result<(), String> {
    if !write_allowed(window.label(), &state.sessions, file_id) {
        return Err("not allowed".to_string());
    }
    Ok(())
}
use tauri_plugin_dialog::DialogExt;

use crate::file_service::atomic_write;
use crate::file_service::{
    DocumentFormat, FileSessionStore, OpenedFileDto, ResolvedMarkdownAsset, SaveResultDto,
};
use crate::recents::{RecentEntryDto, RecentsStore};
use crate::recovery::{
    commit_recovery_snapshot, save_and_drop_snapshots, RecoveryListing, RecoveryStore,
};

// Window creation and JS listener registration are separate events.
// The queue and the transition to live delivery share a single lock.
#[derive(Default)]
pub struct EditorOpens {
    listening: bool,
    paths: Vec<String>,
}

impl EditorOpens {
    pub fn queue_until_listening(&mut self, path: &Path) -> bool {
        if self.listening {
            return false;
        }
        let path = path.to_string_lossy().into_owned();
        if !self.paths.contains(&path) {
            self.paths.push(path);
        }
        true
    }

    fn subscribe(&mut self) -> Vec<String> {
        self.listening = true;
        std::mem::take(&mut self.paths)
    }

    pub fn disconnect(&mut self) {
        self.listening = false;
    }
}

pub struct AppState {
    pub sessions: Arc<FileSessionStore>,
    pub recovery: Arc<RecoveryStore>,
    pub recents: Arc<RecentsStore>,
    pub pending_open_paths: Mutex<EditorOpens>,
}

fn data_dir(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().expect("app data dir")
}

pub fn collect_launch_file_paths() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter(|arg| {
            let lower = arg.to_ascii_lowercase();
            !lower.starts_with('-') && PathBuf::from(arg).is_file()
        })
        .collect()
}

async fn register_paths_impl(
    transfer: impl Fn(&str) -> Result<(String, tauri::async_runtime::Receiver<bool>), &'static str>,
    allow_handoff: bool,
    sessions: &FileSessionStore,
    recents: &RecentsStore,
    paths: Vec<String>,
) -> Result<Vec<OpenedFileDto>, String> {
    let mut opened = Vec::new();
    for p in paths {
        let path = PathBuf::from(&p);
        if !path.is_file() {
            continue;
        }
        if DocumentFormat::from_path(&path) == DocumentFormat::Unknown {
            continue;
        }
        let mut dto = sessions
            .open_path(path.clone())
            .map_err(|e| e.to_string())?;
        if sessions
            .is_read_only(&dto.file_id)
            .map_err(|e| e.to_string())?
        {
            // Recovery must not mount the old disk contents before restoring a snapshot.
            if !allow_handoff {
                return Err("preview active".into());
            }
            let (editor, mut result) = transfer(&dto.file_id)?;
            if result.recv().await != Some(true) {
                return Err("handoff failed".into());
            }
            if !matches!(sessions.is_read_only(&editor), Ok(false)) {
                return Err("handoff failed".into());
            }
            dto = sessions.peek_meta(&editor).map_err(|e| e.to_string())?;
        }
        let _ = recents.add(&path);
        opened.push(dto);
    }
    Ok(opened)
}

#[tauri::command]
pub async fn register_paths(
    app: AppHandle,
    state: State<'_, AppState>,
    paths: Vec<String>,
    allow_handoff: Option<bool>,
) -> Result<Vec<OpenedFileDto>, String> {
    register_paths_impl(
        |id| crate::shell::transfer_preview(&app, id),
        allow_handoff.unwrap_or(false),
        &state.sessions,
        &state.recents,
        paths,
    )
    .await
}

pub(crate) const DOCUMENT_EXTENSIONS: &[&str] = &["md", "markdown", "docx", "pdf"];

#[tauri::command]
pub async fn pick_open_files(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Vec<OpenedFileDto>, String> {
    let paths = app
        .dialog()
        .file()
        .add_filter("Documents", DOCUMENT_EXTENSIONS)
        .blocking_pick_files();

    let Some(files) = paths else {
        return Ok(vec![]);
    };

    let path_strings: Vec<String> = files
        .into_iter()
        .filter_map(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned())
        .collect();

    register_paths_impl(
        |id| crate::shell::transfer_preview(&app, id),
        true,
        &state.sessions,
        &state.recents,
        path_strings,
    )
    .await
}

#[tauri::command]
pub async fn read_file_bytes(
    window: WebviewWindow,
    state: State<'_, AppState>,
    file_id: String,
) -> Result<tauri::ipc::InvokeResponseBody, String> {
    use tauri::ipc::IpcResponse;
    if window.label() != "main" {
        return tauri::async_runtime::spawn_blocking(move || {
            crate::shell::reader::read_preview_bytes(&window, &file_id)
        })
        .await
        .map_err(|_| "unavailable".to_string())?
        .map_err(str::to_string);
    }
    // Keep the editor's existing number[] contract, including pending handoffs.
    state
        .sessions
        .read_bytes(&file_id)
        .map_err(|e| e.to_string())?
        .body()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_file_meta(
    window: WebviewWindow,
    state: State<'_, AppState>,
    file_id: String,
) -> Result<OpenedFileDto, String> {
    if !crate::shell::preview_owns_file(window.app_handle(), window.label(), &file_id) {
        return Err("not allowed".to_string());
    }
    state
        .sessions
        .peek_meta(&file_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_file_bytes(
    window: WebviewWindow,
    state: State<'_, AppState>,
    file_id: String,
    bytes: Vec<u8>,
    edit_generation: u64,
) -> Result<SaveResultDto, String> {
    reject_write(&window, &state, Some(&file_id))?;
    let result = save_and_drop_snapshots(
        &state.sessions,
        &state.recovery,
        &file_id,
        bytes,
        edit_generation,
    )?;
    if result.ok {
        if let Ok(path) = state.sessions.path_for_session(&file_id) {
            let _ = state.recents.add(&path);
        }
    }
    Ok(result)
}

#[tauri::command]
pub fn notify_edit(
    window: WebviewWindow,
    state: State<'_, AppState>,
    file_id: String,
) -> Result<u64, String> {
    reject_write(&window, &state, Some(&file_id))?;
    state
        .sessions
        .bump_edit_generation(&file_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_recovery_snapshot(
    window: WebviewWindow,
    _app: AppHandle,
    state: State<'_, AppState>,
    file_id: String,
    bytes: Vec<u8>,
    edit_generation: u64,
) -> Result<(), String> {
    reject_write(&window, &state, Some(&file_id))?;
    commit_recovery_snapshot(
        &state.sessions,
        &state.recovery,
        &file_id,
        &bytes,
        edit_generation,
    )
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
    window: WebviewWindow,
    state: State<'_, AppState>,
    snapshot_id: String,
) -> Result<(), String> {
    reject_write(&window, &state, None)?;
    state
        .recovery
        .remove_snapshot(&snapshot_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_recents(state: State<'_, AppState>) -> Result<Vec<RecentEntryDto>, String> {
    state.recents.list().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn take_pending_open_paths(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Ok(state.pending_open_paths.lock().unwrap().subscribe())
}

#[tauri::command]
pub fn forget_recent(state: State<'_, AppState>, path: String) -> Result<(), String> {
    state
        .recents
        .forget(Path::new(&path))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn find_open_session(state: State<'_, AppState>, path: String) -> Option<String> {
    state.sessions.find_id_for_path(Path::new(&path))
}

#[tauri::command]
pub fn adopt_disk_baseline(state: State<'_, AppState>, file_id: String) -> Result<(), String> {
    state
        .sessions
        .adopt_disk_baseline(&file_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn blank_docx_template() -> Vec<u8> {
    include_bytes!("../../../../../docs/template.docx").to_vec()
}

#[tauri::command]
pub fn exit_app(app: AppHandle) {
    crate::shell::allow_process_exit();
    app.exit(0);
}

#[tauri::command]
pub fn close_file_session(
    window: WebviewWindow,
    state: State<'_, AppState>,
    file_id: String,
) -> Result<(), String> {
    reject_write(&window, &state, Some(&file_id))?;
    let closed = state.sessions.close_session(&file_id);
    // Intentional close (including "don't save") drops recovery data.
    // A crash never reaches this command, so those snapshots stay.
    let _ = state.recovery.remove_snapshots_for_file(&file_id);
    closed.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pick_save_path(
    window: WebviewWindow,
    app: AppHandle,
    suggested_name: String,
    extension: String,
) -> Result<Option<String>, String> {
    if preview_label(window.label()) {
        return Err("not allowed".to_string());
    }
    let ext = extension.trim_start_matches('.');
    let path = app
        .dialog()
        .file()
        .set_file_name(&suggested_name)
        .add_filter("Document", &[ext])
        .blocking_save_file();
    Ok(path
        .and_then(|f| f.into_path().ok())
        .map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
pub fn write_bytes_to_path(
    window: WebviewWindow,
    path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    if preview_label(window.label()) {
        return Err("not allowed".to_string());
    }
    let dest = PathBuf::from(&path);
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    atomic_write(&dest, &bytes).map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MarkdownAssetDto {
    pub ok: bool,
    pub kind: &'static str,
    pub load_url: String,
    pub code: &'static str,
}

#[tauri::command]
pub fn resolve_markdown_asset(
    app: AppHandle,
    state: State<'_, AppState>,
    file_id: String,
    src: String,
) -> Result<MarkdownAssetDto, String> {
    let document = state
        .sessions
        .path_for_session(&file_id)
        .map_err(|_| "file not found in session".to_string())?;
    let resolved = crate::file_service::resolve_markdown_asset(&document, &src);
    let dto = match resolved {
        ResolvedMarkdownAsset::Remote(url) => MarkdownAssetDto {
            ok: true,
            kind: "remote",
            load_url: url,
            code: "ok",
        },
        ResolvedMarkdownAsset::Data(url) => MarkdownAssetDto {
            ok: true,
            kind: "data",
            load_url: url,
            code: "ok",
        },
        ResolvedMarkdownAsset::Local(path) => {
            app.asset_protocol_scope()
                .allow_file(&path)
                .map_err(|_| "asset scope".to_string())?;
            let window = app
                .get_webview_window("main")
                .ok_or_else(|| "main window unavailable".to_string())?;
            let load_url = window
                .convert_file_src(&path, None)
                .map_err(|_| "asset url".to_string())?;
            MarkdownAssetDto {
                ok: true,
                kind: "local",
                load_url,
                code: "ok",
            }
        }
        ResolvedMarkdownAsset::Missing => MarkdownAssetDto {
            ok: false,
            kind: "local",
            load_url: String::new(),
            code: "missing",
        },
        ResolvedMarkdownAsset::Invalid => MarkdownAssetDto {
            ok: false,
            kind: "invalid",
            load_url: String::new(),
            code: "invalid",
        },
    };
    Ok(dto)
}

#[tauri::command]
pub fn write_asset_relative(
    window: WebviewWindow,
    state: State<'_, AppState>,
    file_id: String,
    relative_path: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    reject_write(&window, &state, Some(&file_id))?;
    if relative_path.contains("..") || relative_path.starts_with('/') {
        return Err("invalid relative path".into());
    }
    let base = state
        .sessions
        .path_for_session(&file_id)
        .map_err(|e| e.to_string())?;
    let parent = base
        .parent()
        .ok_or_else(|| "document has no parent directory".to_string())?;
    let dest = parent.join(&relative_path);
    if let Some(dir) = dest.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::file_service::atomic_write(&dest, &bytes).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn perf_record(phase: String, nav_ms: u64) {
    crate::perf::record_frontend(&phase, nav_ms);
}

pub fn init_state(app: &AppHandle) -> AppState {
    let base = data_dir(app);
    let backups = base.join("backups");
    let recovery_root = base.join("recovery");
    AppState {
        sessions: Arc::new(FileSessionStore::new(backups)),
        recovery: Arc::new(RecoveryStore::new(recovery_root)),
        recents: Arc::new(RecentsStore::new(base)),
        pending_open_paths: Mutex::default(),
    }
}

#[cfg(test)]
mod handoff_tests {
    use super::*;

    #[test]
    fn cold_opens_wait_for_the_listener_in_each_main_window() {
        let mut opens = EditorOpens::default();
        for path in ["a.docx", "b.pdf", "a.docx", "c.md"] {
            assert!(opens.queue_until_listening(Path::new(path)));
        }
        assert_eq!(opens.subscribe(), ["a.docx", "b.pdf", "c.md"]);
        assert!(!opens.queue_until_listening(Path::new("live.md")));
        assert!(opens.subscribe().is_empty());
        opens.disconnect();
        assert!(opens.queue_until_listening(Path::new("new.docx")));
        assert_eq!(opens.subscribe(), ["new.docx"]);
    }

    #[test]
    fn editor_opens_return_only_committed_writable_ids() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = FileSessionStore::new(dir.path().join("backups"));
        let recents = RecentsStore::new(dir.path().join("data"));
        let mut paths = Vec::new();
        let mut previews = Vec::new();
        for name in ["a.md", "b.pdf"] {
            let path = dir.path().join(name);
            std::fs::write(&path, b"original").unwrap();
            paths.push(path.to_string_lossy().into_owned());
            previews.push(sessions.open_preview(path).unwrap().file_id);
        }
        let opened = tauri::async_runtime::block_on(register_paths_impl(
            |id| {
                let next = sessions.reserve_editor(id).unwrap();
                assert_eq!(sessions.read_bytes(&next).unwrap(), b"original");
                sessions.finish_editor(id, &next, true).unwrap();
                let (reply, result) = tauri::async_runtime::channel(1);
                reply.try_send(true).unwrap();
                Ok((next, result))
            },
            true,
            &sessions,
            &recents,
            paths,
        ))
        .unwrap();
        assert_eq!(opened.len(), 2);
        for (dto, old) in opened.iter().zip(previews) {
            assert!(sessions.peek_meta(&old).is_err());
            assert!(write_allowed("main", &sessions, Some(&dto.file_id)));
            let generation = sessions.bump_edit_generation(&dto.file_id).unwrap();
            assert!(
                sessions
                    .save(&dto.file_id, b"updated".to_vec(), generation)
                    .unwrap()
                    .ok
            );
            assert_eq!(sessions.read_bytes(&dto.file_id).unwrap(), b"updated");
        }
    }

    #[test]
    fn refused_transfer_and_recovery_leave_preview_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = FileSessionStore::new(dir.path().join("backups"));
        let recents = RecentsStore::new(dir.path().join("data"));
        let path = dir.path().join("active.md");
        std::fs::write(&path, b"original").unwrap();
        let preview = sessions.open_preview(path.clone()).unwrap().file_id;
        for allow in [false, true] {
            let result = tauri::async_runtime::block_on(register_paths_impl(
                |id| {
                    assert!(allow);
                    let next = sessions.reserve_editor(id).unwrap();
                    sessions.finish_editor(id, &next, false).unwrap();
                    let (reply, result) = tauri::async_runtime::channel(1);
                    reply.try_send(false).unwrap();
                    Ok((next, result))
                },
                allow,
                &sessions,
                &recents,
                vec![path.to_string_lossy().into_owned()],
            ));
            assert_eq!(
                result.unwrap_err(),
                if allow {
                    "handoff failed"
                } else {
                    "preview active"
                }
            );
            assert!(sessions.is_read_only(&preview).unwrap());
            assert_eq!(sessions.read_bytes(&preview).unwrap(), b"original");
            assert!(recents.list().unwrap().is_empty());
        }
    }

    #[test]
    fn writes_fail_closed_for_preview_pending_cancelled_and_expired_ids() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("test.md");
        std::fs::write(&path, b"text").unwrap();
        let sessions = FileSessionStore::new(dir.path().join("backups"));
        let id = sessions.open_preview(path).unwrap().file_id;
        let first = sessions.reserve_editor(&id).unwrap();
        assert!(!write_allowed("pv1", &sessions, None));
        assert!(!write_allowed("main", &sessions, Some(&id)));
        assert!(!write_allowed("main", &sessions, Some(&first)));
        sessions.finish_editor(&id, &first, false).unwrap();
        assert!(!write_allowed("main", &sessions, Some(&first)));
        let next = sessions.reserve_editor(&id).unwrap();
        sessions.read_bytes(&next).unwrap();
        sessions.finish_editor(&id, &next, true).unwrap();
        assert!(!write_allowed("main", &sessions, Some(&id)));
        assert!(!write_allowed("pv1", &sessions, Some(&next)));
        assert!(write_allowed("main", &sessions, Some(&next)));
    }
}
