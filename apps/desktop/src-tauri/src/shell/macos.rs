//! Main-thread AppKit bridge. The preview has no IPC access to these commands.
use super::*;
use crate::recents::{RecentChange, RecentsStore};
use std::ffi::{c_char, c_void, CStr, CString};
use std::os::unix::ffi::OsStrExt;
use std::sync::OnceLock;
use tauri::async_runtime::{channel, Sender};

static APP: OnceLock<AppHandle> = OnceLock::new();
const RECENT_LIMIT: usize = 10;

extern "C" {
    fn yw_begin(ready: extern "C" fn());
    fn yw_set_english(english: bool);
    fn yw_default_status() -> u32;
    fn yw_request_default(
        format: u32,
        context: *mut c_void,
        complete: extern "C" fn(*mut c_void, u32),
    );
    fn yw_install_dock(fill: extern "C" fn(*mut c_void), action: extern "C" fn(*const c_char));
    fn yw_dock_entry(menu: *mut c_void, path: *const c_char, token: *const c_char);
    fn yw_start_recents(limit: usize) -> bool;
    fn yw_finish_import();
    fn yw_recent_document(path: *const c_char, forget: bool);
    fn yw_document_window(window: *mut c_void);
    fn yw_focus_dock_panel() -> bool;
    fn yw_pick_documents(
        parent: *mut c_void,
        extensions: *const c_char,
        picked: extern "C" fn(*const c_char),
    );
}

pub fn start(app: &AppHandle) {
    if APP.set(app.clone()).is_ok() {
        // Tauri Ready runs on the main thread. Opened events stay queued until ready().
        // AppKit discovers the Dock menu during launch, before the deferred prompt.
        unsafe {
            yw_install_dock(populate, select);
            yw_begin(ready);
        }
    }
}

extern "C" fn ready() {
    if let Some(app) = APP.get() {
        let state = app.state::<AppState>();
        let store = &state.recents;
        // Seed once on upgrade. A later macOS Clear Menu must stay cleared.
        if unsafe { yw_start_recents(RECENT_LIMIT) } {
            if let Ok(paths) = recent_paths(store) {
                for path in paths.iter().rev() {
                    update_recent(RecentChange::Opened(Path::new(path)));
                }
                unsafe { yw_finish_import() };
            }
        }
        let _ = store.on_change.set(update_recent);
        on_ready(app);
    }
}

pub(super) fn prepare_window(window: &WebviewWindow) {
    if let Ok(ptr) = window.ns_window() {
        unsafe { yw_document_window(ptr) };
    }
}

fn main_only(label: &str) -> Result<(), &'static str> {
    if label == "main" {
        Ok(())
    } else {
        Err("main window required")
    }
}

fn format_mask(format: Option<&str>) -> Result<u32, &'static str> {
    match format {
        None => Ok(0),
        Some("markdown") => Ok(1),
        Some("pdf") => Ok(2),
        _ => Err("unsupported default"),
    }
}

extern "C" fn complete(ptr: *mut c_void, status: u32) {
    // yw_request_default calls this once, including on cancel.
    let tx = unsafe { Box::from_raw(ptr.cast::<Sender<u32>>()) };
    let _ = tx.try_send(status);
}

#[tauri::command]
pub async fn system_defaults(
    window: WebviewWindow,
    format: Option<String>,
) -> Result<u32, &'static str> {
    main_only(window.label())?;
    let mask = format_mask(format.as_deref())?;
    let (tx, mut rx) = channel(1);
    window
        .run_on_main_thread(move || {
            if mask == 0 {
                let _ = tx.try_send(unsafe { yw_default_status() });
            } else {
                let ptr = Box::into_raw(Box::new(tx)).cast();
                unsafe { yw_request_default(mask, ptr, complete) };
            }
        })
        .map_err(|_| "app unavailable")?;
    rx.recv().await.ok_or("app unavailable")
}

#[tauri::command]
pub fn sync_dock_tabs(
    window: WebviewWindow,
    file_ids: Vec<String>,
    english: bool,
) -> Result<(), &'static str> {
    main_only(window.label())?;
    unsafe { yw_set_english(english) };
    shell(window.app_handle()).inner.lock().unwrap().editor_tabs = file_ids;
    Ok(())
}

#[tauri::command]
pub fn take_dock_actions(window: WebviewWindow) -> Result<Vec<String>, &'static str> {
    main_only(window.label())?;
    Ok(std::mem::take(
        &mut shell(window.app_handle())
            .inner
            .lock()
            .unwrap()
            .dock_actions,
    ))
}

fn update_recent(change: RecentChange<'_>) {
    let (path, forget) = match change {
        RecentChange::Opened(path) => (path, false),
        RecentChange::Forgotten(path) => (path, true),
    };
    if DocumentFormat::from_path(path) == DocumentFormat::Unknown {
        return;
    }
    if let Ok(path) = CString::new(path.as_os_str().as_bytes()) {
        // AppKit copies the path before scheduling the update on its main queue.
        unsafe { yw_recent_document(path.as_ptr(), forget) };
    }
}

fn recent_paths(store: &RecentsStore) -> std::io::Result<Vec<String>> {
    Ok(store
        .list()?
        .into_iter()
        .map(|entry| entry.path)
        .filter(|path| DocumentFormat::from_path(Path::new(path)) != DocumentFormat::Unknown)
        .take(RECENT_LIMIT)
        .collect())
}

fn open_ids(inner: &ShellInner) -> Vec<(String, bool)> {
    let mut previews: Vec<_> = inner
        .slots
        .iter()
        .filter(|(label, _)| inner.visible.contains(*label))
        .filter_map(|(_, slot)| slot.file_id.clone())
        .collect();
    previews.sort();
    inner
        .editor_tabs
        .iter()
        .cloned()
        .map(|id| (id, false))
        .chain(previews.into_iter().map(|id| (id, true)))
        .collect()
}

extern "C" fn populate(menu: *mut c_void) {
    if !READY.load(Ordering::SeqCst) {
        return;
    }
    let Some(app) = APP.get() else { return };
    let state = app.state::<AppState>();
    // macOS prepends its recent documents even when the app is running.
    let ids = open_ids(&shell(app).inner.lock().unwrap());
    let mut seen = HashSet::new();
    for (id, preview) in ids {
        if !matches!(state.sessions.is_read_only(&id), Ok(value) if value == preview) {
            continue;
        }
        if let Ok(path) = state.sessions.path_for_session(&id) {
            if !seen.insert(id.clone()) {
                continue;
            }
            if let (Ok(path), Ok(token)) = (
                CString::new(path.as_os_str().as_bytes()),
                CString::new(format!("file:{id}")),
            ) {
                unsafe { yw_dock_entry(menu, path.as_ptr(), token.as_ptr()) };
            }
        }
    }
}

// The Dock picker must not register a writable session
// before deciding whether to preview. Keep the main window's Cmd+O separate.
fn dock_route(format: DocumentFormat, editor: bool, preview: bool) -> Option<Route> {
    match format {
        DocumentFormat::Markdown | DocumentFormat::Pdf => {
            Some(open_route::route_preview_drop(editor, preview))
        }
        DocumentFormat::Docx => Some(open_route::route_in_app(editor)),
        DocumentFormat::Unknown => None,
    }
}

fn open_document(app: &AppHandle, path: PathBuf) {
    if !path.is_file() {
        return;
    }
    let (editor, preview) = session_flags(app, &path);
    if let Some(route) = dock_route(DocumentFormat::from_path(&path), editor, preview) {
        dispatch_route(app, path, route);
    }
}

pub(super) fn focus_dock_panel() -> bool {
    // Called only from AppKit's main-thread reopen event.
    unsafe { yw_focus_dock_panel() }
}

extern "C" fn picked(path: *const c_char) {
    if let Some(app) = APP.get() {
        // AppKit lends the URL's file system representation for this call only.
        let bytes = unsafe { CStr::from_ptr(path) }.to_bytes();
        open_document(app, PathBuf::from(std::ffi::OsStr::from_bytes(bytes)));
    }
}

fn pick_documents(app: &AppHandle) {
    let parent = app
        .webview_windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false))
        .and_then(|window| window.ns_window().ok())
        .unwrap_or(std::ptr::null_mut());
    let extensions = CString::new(crate::commands::DOCUMENT_EXTENSIONS.join(",")).unwrap();
    // The menu callback runs on the main thread. AppKit consumes both
    // arguments synchronously and calls picked only for confirmed files.
    unsafe { yw_pick_documents(parent, extensions.as_ptr(), picked) };
}

extern "C" fn select(token: *const c_char) {
    if !READY.load(Ordering::SeqCst) {
        return;
    }
    let Some(app) = APP.get() else { return };
    // Owned by the selected NSMenuItem during this callback.
    let Ok(token) = unsafe { CStr::from_ptr(token) }.to_str() else {
        return;
    };
    let state = app.state::<AppState>();
    if token == "open" {
        pick_documents(app);
    } else if token == "new" {
        if create_main(app, "dock").is_ok() {
            shell(app)
                .inner
                .lock()
                .unwrap()
                .dock_actions
                .push(token.to_owned());
            let _ = app.emit_to("main", "dock-action", ());
        }
    } else if let Some(id) = token.strip_prefix("file:") {
        if let Ok(path) = state.sessions.path_for_session(id) {
            match state.sessions.is_read_only(id) {
                Ok(true) => focus_existing_preview(app, &path),
                Ok(false) => focus_editor(app, &path),
                Err(_) => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dock_opens_readable_formats_in_preview_and_reuses_existing_sessions() {
        for name in ["a.md", "b.markdown", "c.PDF"] {
            let format = DocumentFormat::from_path(Path::new(name));
            assert_eq!(
                dock_route(format, false, false),
                Some(Route::OpenPreview { prompt: false })
            );
            assert_eq!(dock_route(format, false, true), Some(Route::FocusPreview));
            assert_eq!(dock_route(format, true, false), Some(Route::FocusEditor));
        }
        assert_eq!(
            dock_route(DocumentFormat::Docx, false, false),
            Some(Route::OpenEditor)
        );
        assert_eq!(
            dock_route(DocumentFormat::Docx, true, false),
            Some(Route::FocusEditor)
        );
        assert_eq!(dock_route(DocumentFormat::Unknown, false, false), None);
    }

    #[test]
    fn preview_cannot_request_defaults_or_control_the_dock() {
        assert!(main_only("main").is_ok());
        for label in ["pv123", "pe123", "other"] {
            assert!(main_only(label).is_err());
        }
        assert_eq!(format_mask(None), Ok(0));
        assert_eq!(format_mask(Some("markdown")), Ok(1));
        assert_eq!(format_mask(Some("pdf")), Ok(2));
        assert!(format_mask(Some("docx")).is_err());
        assert!(format_mask(Some("public.text")).is_err());
        let preview = include_str!("../../capabilities/preview.json");
        for name in ["system-defaults", "sync-dock-tabs", "take-dock-actions"] {
            assert!(!preview.contains(name));
        }
    }

    #[test]
    fn current_files_follow_tabs_and_visible_previews_only() {
        let mut inner = ShellInner::default();
        assert!(open_ids(&inner).is_empty());
        inner.editor_tabs.push("editor".into());
        for label in ["visible", "hidden"] {
            inner.slots.insert(
                label.into(),
                HandshakeSlot {
                    file_id: Some(label.into()),
                    ..Default::default()
                },
            );
        }
        inner.visible.insert("visible".into());
        inner.visible.insert("error".into());
        inner.slots.insert("error".into(), HandshakeSlot::default());
        assert_eq!(
            open_ids(&inner),
            vec![("editor".into(), false), ("visible".into(), true)]
        );
    }

    #[test]
    fn initial_import_is_limited_after_filtering_missing_and_unsupported_files() {
        let dir = tempfile::tempdir().unwrap();
        let store = crate::recents::RecentsStore::new(dir.path().join("data"));
        for i in 0..13 {
            let path = dir.path().join(format!("笔记 {i}.md"));
            std::fs::write(&path, b"# test").unwrap();
            store.add(&path).unwrap();
        }
        let other = dir.path().join("other.bin");
        std::fs::write(&other, b"").unwrap();
        store.add(&other).unwrap();
        std::fs::remove_file(dir.path().join("笔记 12.md")).unwrap();
        let paths = recent_paths(&store).unwrap();
        assert_eq!(paths.len(), 10);
        assert!(paths.first().unwrap().ends_with("笔记 11.md"));
        assert!(paths.last().unwrap().ends_with("笔记 2.md"));
        assert!(store.list().unwrap().len() > 10);
    }
}
