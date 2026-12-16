//! Preview and main window lifecycle. Paths are not logged.

mod handoff;
#[cfg(target_os = "macos")]
pub mod macos;
pub mod reader;

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::commands::AppState;
use crate::file_service::DocumentFormat;
use crate::open_route::{self, Route};
use crate::perf;
use crate::preferences::{self, OpenPreferences};
use crate::preview_asset::AssetGate;

const SHOW_TIMEOUT: Duration = Duration::from_secs(3);
const HANDOFF_TIMEOUT: Duration = Duration::from_secs(15);
/// 1×1 PNG. The preview probe serves these bytes; the URL never contains a path.
const PROBE_PNG: &[u8] = &[
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82,
];
static ALLOW_EXIT: AtomicBool = AtomicBool::new(false);
static LAST_EMPTY_MS: AtomicU64 = AtomicU64::new(u64::MAX);
static READY: AtomicBool = AtomicBool::new(false);
static ERROR_WINDOWS: AtomicU64 = AtomicU64::new(0);
static OPEN_QUEUE: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

pub fn allow_process_exit() {
    ALLOW_EXIT.store(true, Ordering::SeqCst);
}

pub fn exit_is_allowed() -> bool {
    ALLOW_EXIT.load(Ordering::SeqCst)
}

pub fn prime_launch_paths(paths: Vec<PathBuf>) {
    *OPEN_QUEUE.lock().unwrap() = paths;
}

pub fn on_opened(app: &AppHandle, paths: Vec<PathBuf>) {
    if paths.is_empty() {
        return;
    }
    shell_log(&format!("opened files={}", paths.len()));
    if !READY.load(Ordering::SeqCst) {
        OPEN_QUEUE.lock().unwrap().extend(paths);
        shell_log("opened_queued");
        return;
    }
    for path in dedupe_paths(paths) {
        dispatch_system(app, path);
    }
}

#[derive(Debug, Default)]
pub struct WindowBook {
    labels: HashSet<String>,
    preview_by_key: HashMap<String, String>,
}

impl WindowBook {
    pub fn register(&mut self, label: &str, path_key: Option<String>) {
        self.labels.insert(label.to_string());
        if let Some(key) = path_key {
            self.preview_by_key.insert(key, label.to_string());
        }
    }

    #[cfg_attr(not(test), allow(dead_code))]
    pub fn contains(&self, label: &str) -> bool {
        self.labels.contains(label)
    }

    pub fn preview_label(&self, path_key: &str) -> Option<&str> {
        self.preview_by_key.get(path_key).map(String::as_str)
    }

    pub fn forget(&mut self, label: &str) {
        self.labels.remove(label);
        self.preview_by_key.retain(|_, value| value != label);
    }
}

#[derive(Default)]
struct HandshakeSlot {
    history: reader::History,
    refresh: reader::refresh::Watch,
    claimed: bool,
    file_id: Option<String>,
    error: Option<String>,
    prompt: bool,
    external_failed: bool,
    asset_url: Option<String>,
    ready: bool,
    delivered: bool,
}

impl HandshakeSlot {
    fn deliver(&mut self) -> Option<PreviewDelivery> {
        if !self.ready || self.delivered {
            return None;
        }
        if self.file_id.is_none() && self.error.is_none() {
            return None;
        }
        self.delivered = true;
        Some(PreviewDelivery {
            file_id: self.file_id.clone(),
            error: self.error.clone(),
            prompt: self.prompt,
            external_failed: self.external_failed,
            asset_url: self.asset_url.clone(),
        })
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewDelivery {
    pub file_id: Option<String>,
    pub error: Option<String>,
    pub prompt: bool,
    pub external_failed: bool,
    pub asset_url: Option<String>,
}

#[derive(Default)]
struct ShellInner {
    book: WindowBook,
    slots: HashMap<String, HandshakeSlot>,
    visible: HashSet<String>,
    #[cfg(target_os = "macos")]
    editor_tabs: Vec<String>,
    #[cfg(target_os = "macos")]
    dock_actions: Vec<String>,
    prefs: OpenPreferences,
    prefs_path: PathBuf,
    handoffs: VecDeque<handoff::Wait>,
    external_opens: HashMap<String, Option<Instant>>,
}

pub struct ShellState {
    inner: Mutex<ShellInner>,
    assets: Arc<Mutex<AssetGate>>,
}

fn shell_log(line: &str) {
    if line.chars().any(|c| c == '/' || c == '\\') {
        return;
    }
    let row = format!("ms={} {line}", perf::elapsed_ms());
    eprintln!("yworld_preview {row}");
    let Some(path) = std::env::var_os("YWORLD_PREVIEW_LOG") else {
        return;
    };
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        use std::io::Write;
        let _ = writeln!(file, "{row}");
    }
}

fn shell(app: &AppHandle) -> Arc<ShellState> {
    app.state::<Arc<ShellState>>().inner().clone()
}

pub fn install(app: &AppHandle, assets: Arc<Mutex<AssetGate>>) {
    let prefs_path = app
        .path()
        .app_data_dir()
        .map(|dir| preferences::preferences_path(&dir))
        .unwrap_or_else(|_| PathBuf::from("open-preferences.json"));
    let prefs = preferences::load(&prefs_path);
    app.manage(Arc::new(ShellState {
        inner: Mutex::new(ShellInner {
            prefs,
            prefs_path,
            ..Default::default()
        }),
        assets,
    }));
}

pub fn on_ready(app: &AppHandle) {
    READY.store(true, Ordering::SeqCst);
    let queued = dedupe_paths(std::mem::take(&mut *OPEN_QUEUE.lock().unwrap()));
    shell_log(&format!("ready queued_files={}", queued.len()));
    if queued.is_empty() {
        let _ = create_main(app, "cold");
        return;
    }
    for path in queued {
        dispatch_system(app, path);
    }
}

// AppKit counts auxiliary windows too. They cannot replace the editor.
fn should_reopen_main(has_visible_windows: bool, webview_count: usize) -> bool {
    !has_visible_windows || webview_count == 0
}

pub fn on_reopen(app: &AppHandle, has_visible_windows: bool) {
    shell_log(&format!(
        "reopen has_visible={}",
        u8::from(has_visible_windows)
    ));
    if !READY.load(Ordering::SeqCst) {
        return;
    }
    #[cfg(target_os = "macos")]
    if macos::focus_dock_panel() {
        return;
    }
    if should_reopen_main(has_visible_windows, app.webview_windows().len()) {
        let _ = create_main(app, "reopen");
    }
}

pub fn on_preview_drop(app: &AppHandle, label: &str, paths: Vec<PathBuf>) {
    if !is_preview_label(label) {
        return;
    }
    for path in paths {
        dispatch_preview_drop(app, path);
    }
}

pub fn preview_owns_file(app: &AppHandle, label: &str, file_id: &str) -> bool {
    label == "main" || owns_preview(&shell(app).inner.lock().unwrap().slots, label, file_id)
}

fn owns_preview(slots: &HashMap<String, HandshakeSlot>, label: &str, id: &str) -> bool {
    is_preview_label(label) && slots.get(label).is_some_and(|slot| reader::owns(slot, id))
}

fn is_preview_label(label: &str) -> bool {
    label.starts_with("pv") || label.starts_with("pe")
}

fn dispatch_system(app: &AppHandle, path: PathBuf) {
    if !path.is_file() {
        shell_log("open_skip_missing");
        return;
    }
    let format = DocumentFormat::from_path(&path);
    if format == DocumentFormat::Unknown {
        shell_log("open_skip_unknown");
        return;
    }
    let (in_editor, in_preview) = session_flags(app, &path);
    let preference = shell(app).inner.lock().unwrap().prefs.for_format(format);
    let route = open_route::route_system_open(format, preference, in_editor, in_preview);
    dispatch_route(app, path, route);
}

fn dispatch_route(app: &AppHandle, path: PathBuf, route: Route) {
    match route {
        Route::OpenPreview { prompt } => open_preview_window(
            app,
            path,
            if prompt {
                PreviewStart::Prompt
            } else {
                PreviewStart::Normal
            },
        ),
        Route::OpenEditor => open_in_main(app, path),
        Route::FocusPreview => focus_existing_preview(app, &path),
        Route::FocusEditor => focus_editor(app, &path),
        Route::OpenExternal(choice) => dispatch_external(app, path, choice),
    }
}

// Coalesce duplicated system events while opening and suppress an immediate
// bounce back from another handler. Different documents remain independent.
fn begin_external(opens: &mut HashMap<String, Option<Instant>>, key: String, now: Instant) -> bool {
    opens.retain(|_, end| end.is_none_or(|time| now.duration_since(time) < Duration::from_secs(1)));
    if opens.contains_key(&key) {
        return false;
    }
    opens.insert(key, None);
    true
}

fn dispatch_external(app: &AppHandle, path: PathBuf, choice: open_route::SavedApp) {
    let key = path_key(&path);
    if !begin_external(
        &mut shell(app).inner.lock().unwrap().external_opens,
        key.clone(),
        Instant::now(),
    ) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let opened = reader::external_apps::open_saved(&path, &choice, |real| {
            real.to_str() == Some(key.as_str()) && session_flags(&app, real) == (false, false)
        });
        if opened.is_ok() {
            shell(&app)
                .inner
                .lock()
                .unwrap()
                .external_opens
                .insert(key, Some(Instant::now()));
            return;
        }
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            shell(&handle)
                .inner
                .lock()
                .unwrap()
                .external_opens
                .remove(&key);
            // A document may have been opened in Yworld during discovery.
            match session_flags(&handle, &path) {
                (true, _) => focus_editor(&handle, &path),
                (_, true) => focus_existing_preview(&handle, &path),
                _ => open_preview_window(&handle, path, PreviewStart::ExternalFailed),
            }
        });
    });
}

fn dispatch_preview_drop(app: &AppHandle, path: PathBuf) {
    if !path.is_file() {
        return;
    }
    if !matches!(
        DocumentFormat::from_path(&path),
        DocumentFormat::Markdown | DocumentFormat::Pdf
    ) {
        return;
    }
    let (in_editor, in_preview) = session_flags(app, &path);
    dispatch_route(
        app,
        path,
        open_route::route_preview_drop(in_editor, in_preview),
    );
}

fn session_flags(app: &AppHandle, path: &Path) -> (bool, bool) {
    let sessions = app.state::<AppState>();
    let Some(file_id) = sessions.sessions.find_id_for_path(path) else {
        return (false, false);
    };
    match sessions.sessions.is_read_only(&file_id) {
        Ok(true) => (false, true),
        Ok(false) => (true, false),
        Err(_) => (false, false),
    }
}

fn dedupe_paths(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for path in paths {
        if seen.insert(path_key(&path)) {
            out.push(path);
        }
    }
    out
}

fn path_key(path: &Path) -> String {
    path.canonicalize()
        .unwrap_or_else(|_| path.to_path_buf())
        .to_string_lossy()
        .into_owned()
}

enum PreviewStart {
    Normal,
    Prompt,
    ExternalFailed,
}

fn open_preview_window(app: &AppHandle, path: PathBuf, start: PreviewStart) {
    let sessions = app.state::<AppState>();
    match sessions.sessions.open_preview(path.clone()) {
        Ok(dto) => {
            let label = format!("pv{}", dto.file_id.replace('-', ""));
            let key = path_key(&path);
            let state = shell(app);
            let mut inner = state.inner.lock().unwrap();
            inner.book.register(&label, Some(key));
            let slot = inner.slots.entry(label.clone()).or_default();
            slot.file_id = Some(dto.file_id.clone());
            slot.error = None;
            slot.prompt = matches!(start, PreviewStart::Prompt);
            slot.external_failed = matches!(start, PreviewStart::ExternalFailed);
            if std::env::var("YWORLD_PREVIEW_ASSET_PROBE").ok().as_deref() == Some("1") {
                let token = state
                    .assets
                    .lock()
                    .unwrap()
                    .mint(&label, PROBE_PNG.to_vec());
                slot.asset_url = Some(format!("ywasset://localhost/{token}"));
            }
            drop(inner);
            if build_preview(app, &label).is_err() {
                shell_log("preview_window_failed");
            } else {
                let _ = sessions.recents.add(&path);
            }
        }
        Err(_) => open_error_window(app, "无法打开文件"),
    }
}

fn open_error_window(app: &AppHandle, message: &str) {
    let n = ERROR_WINDOWS.fetch_add(1, Ordering::Relaxed);
    let label = format!("pe{n}");
    let state = shell(app);
    let mut inner = state.inner.lock().unwrap();
    inner.book.register(&label, None);
    let slot = inner.slots.entry(label.clone()).or_default();
    slot.error = Some(message.to_string());
    drop(inner);
    shell_log(&format!("error_window_registered label={label}"));
    if build_preview(app, &label).is_err() {
        shell_log("preview_window_failed");
    }
}

fn build_preview(app: &AppHandle, label: &str) -> Result<(), ()> {
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::App("preview.html".into()))
        .title("Yworld")
        .inner_size(960.0, 720.0)
        .visible(false)
        .build()
        .map_err(|_| ())?;
    #[cfg(target_os = "macos")]
    macos::prepare_window(&window);
    apply_theme_background(&window);
    arm_show_timeout(app.clone(), label.to_string());
    shell_log(&format!("preview_window_created label={label}"));
    Ok(())
}

fn apply_theme_background(window: &WebviewWindow) {
    let dark = matches!(window.theme(), Ok(Theme::Dark));
    let color = if dark {
        tauri::window::Color(0x1c, 0x1b, 0x19, 255)
    } else {
        tauri::window::Color(0xf4, 0xf1, 0xea, 255)
    };
    let _ = window.set_background_color(Some(color));
    shell_log(&format!("preview_background dark={}", u8::from(dark)));
}

fn arm_show_timeout(app: AppHandle, label: String) {
    std::thread::spawn(move || {
        std::thread::sleep(SHOW_TIMEOUT);
        show_window(&app, &label, "timeout");
    });
}

fn show_window(app: &AppHandle, label: &str, reason: &str) {
    if !matches!(reason, "signal" | "error" | "timeout") {
        return;
    }
    let state = shell(app);
    let mut inner = state.inner.lock().unwrap();
    if !inner.visible.insert(label.to_string()) {
        return;
    }
    drop(inner);
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.show();
        let _ = window.set_focus();
        shell_log(&format!("preview_shown label={label} reason={reason}"));
    }
    if reason == "signal"
        && std::env::var("YWORLD_PREVIEW_HANDOFF_PROBE")
            .ok()
            .as_deref()
            == Some("1")
    {
        let file_id = shell(app)
            .inner
            .lock()
            .unwrap()
            .slots
            .get(label)
            .and_then(|slot| slot.file_id.clone());
        if let Some(file_id) = file_id {
            let _ = handoff::begin(app, label, &file_id);
            shell_log("handoff_probe");
        }
    }
}

fn focus_existing_preview(app: &AppHandle, path: &Path) {
    let key = path_key(path);
    let label = shell(app)
        .inner
        .lock()
        .unwrap()
        .book
        .preview_label(&key)
        .map(str::to_string);
    if let Some(label) = label {
        if let Some(window) = app.get_webview_window(&label) {
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
            shell_log("preview_focus");
            return;
        }
    }
    shell_log("preview_reopen");
    open_preview_window(app, path.to_path_buf(), PreviewStart::Normal);
}

// A preview can navigate, so resolve the current owner instead of deriving
// its window label from the first document it displayed.
pub(crate) fn transfer_preview(
    app: &AppHandle,
    preview: &str,
) -> Result<(String, tauri::async_runtime::Receiver<bool>), &'static str> {
    let state = app
        .try_state::<Arc<ShellState>>()
        .ok_or("no preview shell")?;
    let label = state
        .inner
        .lock()
        .unwrap()
        .slots
        .iter()
        .find(|(_, slot)| reader::owns(slot, preview))
        .map(|(label, _)| label.clone())
        .ok_or("preview unavailable")?;
    handoff::begin(app, &label, preview)
}

fn deliver_editor(app: &AppHandle, path: &Path, file_id: String, reason: &str) -> bool {
    let sessions = app.state::<AppState>();
    let queued = sessions
        .pending_open_paths
        .lock()
        .unwrap()
        .queue_until_listening(path);
    let _ = create_main(app, reason);
    if !queued {
        let _ = app.emit_to("main", "editor-focus", file_id);
    }
    !queued
}

fn focus_editor(app: &AppHandle, path: &Path) {
    let sessions = app.state::<AppState>();
    let Some(file_id) = sessions.sessions.find_id_for_path(path) else {
        return;
    };
    deliver_editor(app, path, file_id, "focus");
    shell_log("editor_focus");
}

fn open_in_main(app: &AppHandle, path: PathBuf) {
    let sessions = app.state::<AppState>();
    let Ok(dto) = sessions.sessions.open_path(path.clone()) else {
        shell_log("editor_open_failed");
        return;
    };
    if !matches!(sessions.sessions.is_read_only(&dto.file_id), Ok(false)) {
        focus_existing_preview(app, &path);
        return;
    }
    if deliver_editor(app, &path, dto.file_id, "edit") {
        // Queued paths enter recents when the main window registers them.
        let _ = sessions.recents.add(&path);
    }
}

pub fn note_exit(code_some: bool, window_count: usize) {
    shell_log(&format!(
        "exit_requested code_some={} windows={window_count}",
        u8::from(code_some)
    ));
}

pub fn note_windows_maybe_empty(app: &AppHandle) {
    if app.webview_windows().len() <= 1 {
        LAST_EMPTY_MS.store(perf::elapsed_ms() as u64, Ordering::SeqCst);
        shell_log("windows_empty");
    }
}

pub fn should_keep_running(code_some: bool, window_count: usize) -> bool {
    if code_some || exit_is_allowed() {
        return false;
    }
    if window_count > 0 {
        return true;
    }
    let closed = LAST_EMPTY_MS.load(Ordering::SeqCst);
    closed != u64::MAX && perf::elapsed_ms().saturating_sub(u128::from(closed)) < 1000
}

fn create_main(app: &AppHandle, reason: &str) -> Result<(), ()> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        shell_log(&format!("main_focus reason={reason}"));
        return Ok(());
    }
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .cloned()
        .ok_or(())?;
    let _window = WebviewWindowBuilder::from_config(app, &config)
        .map_err(|_| ())?
        .build()
        .map_err(|_| ())?;
    #[cfg(target_os = "macos")]
    macos::prepare_window(&_window);
    shell_log(&format!("main_window_created reason={reason}"));
    Ok(())
}

pub fn note_signal(app: &AppHandle, label: &str, kind: &str) {
    let shown = shell(app).inner.lock().unwrap().visible.contains(label);
    shell_log(&format!(
        "signal label={label} kind={kind} shown={}",
        u8::from(shown)
    ));
}

pub fn forget_window(app: &AppHandle, label: &str) {
    if let Some(state) = app.try_state::<Arc<ShellState>>() {
        if label == "main" {
            app.state::<AppState>()
                .pending_open_paths
                .lock()
                .unwrap()
                .disconnect();
        }
        handoff::cancel_window(app, label);
        let mut inner = state.inner.lock().unwrap();
        inner.book.forget(label);
        if let Some(id) = inner.slots.remove(label).and_then(|slot| slot.file_id) {
            let sessions = app.state::<AppState>();
            if matches!(sessions.sessions.is_read_only(&id), Ok(true)) {
                let _ = sessions.sessions.close_session(&id);
            }
        }
        #[cfg(target_os = "macos")]
        if label == "main" {
            inner.editor_tabs.clear();
            inner.dock_actions.clear();
        }
        inner.visible.remove(label);
        drop(inner);
        state.assets.lock().unwrap().revoke_window(label);
    }
}

#[tauri::command]
pub fn preview_ready(app: AppHandle, window: WebviewWindow) -> Option<PreviewDelivery> {
    let state = shell(&app);
    let mut inner = state.inner.lock().unwrap();
    let slot = inner.slots.entry(window.label().to_string()).or_default();
    slot.ready = true;
    slot.deliver()
}

#[tauri::command]
pub fn preview_show(app: AppHandle, window: WebviewWindow, reason: String) {
    show_window(&app, window.label(), &reason);
}

#[tauri::command]
pub fn preview_signal(app: AppHandle, window: WebviewWindow, kind: String) {
    if kind.len() > 32 || !kind.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return;
    }
    note_signal(&app, window.label(), &kind);
}

#[tauri::command]
pub async fn set_open_preference(
    window: WebviewWindow,
    format: String,
    mode: String,
    prompted: bool,
) -> Result<bool, &'static str> {
    if window.label() != "main" || !prompted {
        return Err("not allowed");
    }
    let document_format = match format.as_str() {
        "markdown" => DocumentFormat::Markdown,
        "pdf" => DocumentFormat::Pdf,
        _ => return Err("unsupported type"),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let open_mode = match mode.as_str() {
            "preview" => open_route::OpenMode::Preview,
            "edit" => open_route::OpenMode::Edit,
            "external" => {
                let Some(app) = reader::external_apps::pick_saved(&window)? else {
                    return Ok(false);
                };
                open_route::OpenMode::External(app)
            }
            _ => return Err("unsupported mode"),
        };
        let app = window.app_handle();
        let state = shell(app);
        let mut inner = state.inner.lock().unwrap();
        let mut next = inner.prefs.clone();
        if !next.set(
            document_format,
            open_route::TypePreference {
                mode: open_mode,
                prompted,
            },
        ) {
            return Err("unsupported type");
        }
        preferences::save(&inner.prefs_path, &next).map_err(|_| "save failed")?;
        inner.prefs = next;
        // An explicit Settings change wins over an outstanding question.
        let sessions = app.state::<AppState>();
        for slot in inner.slots.values_mut().filter(|s| s.claimed) {
            if slot
                .file_id
                .as_ref()
                .and_then(|id| sessions.sessions.peek_meta(id).ok())
                .is_some_and(|meta| meta.format == document_format)
            {
                slot.claimed = false;
            }
        }
        Ok(true)
    })
    .await
    .map_err(|_| "selection failed")?
}

#[tauri::command]
pub async fn open_in_editor(
    app: AppHandle,
    window: WebviewWindow,
    file_id: String,
    anchor: Option<u32>,
) -> Result<(), String> {
    let path = reader::document(&window, &file_id)?;
    let sessions = app.state::<AppState>();
    let format = DocumentFormat::from_path(&path);
    let heading_count = if anchor.is_some() && format == DocumentFormat::Markdown {
        let bytes = sessions
            .sessions
            .read_bytes(&file_id)
            .map_err(|_| "not allowed".to_string())?;
        let text = String::from_utf8_lossy(&bytes);
        open_route::markdown_heading_count(&text)
    } else {
        0
    };
    if !open_route::anchor_in_range(heading_count, anchor) {
        shell_log("handoff_rejected_anchor");
        return Err("anchor out of range".to_string());
    }
    let (_, mut result) = handoff::begin(&app, window.label(), &file_id)?;
    match result.recv().await {
        Some(true) => Ok(()),
        _ => Err("handoff failed".into()),
    }
}

#[tauri::command]
pub async fn editor_painted(
    app: AppHandle,
    window: WebviewWindow,
    file_id: String,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("not allowed".into());
    }
    // Manual timeout probe: suspend only the first acknowledgement, never the UI.
    #[cfg(debug_assertions)]
    {
        static DELAYED: AtomicBool = AtomicBool::new(false);
        if std::env::var("YWORLD_PREVIEW_DELAY_ACK_ONCE").as_deref() == Ok("1")
            && !DELAYED.swap(true, Ordering::SeqCst)
        {
            let _ = tauri::async_runtime::spawn_blocking(|| {
                std::thread::sleep(HANDOFF_TIMEOUT + Duration::from_secs(5));
            })
            .await;
        }
    }
    if handoff::finish(&app, &file_id, true) != Some(true) {
        return Err("handoff expired".into());
    }
    Ok(())
}

#[tauri::command]
pub fn editor_handoff_failed(app: AppHandle, window: WebviewWindow, file_id: String) {
    if window.label() == "main" {
        handoff::finish(&app, &file_id, false);
    }
}

#[tauri::command]
pub fn take_editor_handoff(app: AppHandle, window: WebviewWindow) -> Option<String> {
    shell(&app).inner.lock().unwrap().claim(window.label())
}

#[tauri::command]
pub fn reveal_in_finder(
    app: AppHandle,
    window: WebviewWindow,
    file_id: String,
) -> Result<(), String> {
    let path = if window.label() == "main" {
        app.state::<AppState>()
            .sessions
            .path_for_session(&file_id)
            .map_err(|_| "not allowed")?
    } else {
        reader::document(&window, &file_id)?
    };
    reveal_path(&path)
}

fn reveal_path(path: &Path) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let status = std::process::Command::new("open")
            .arg("-R")
            .arg(path)
            .status()
            .map_err(|err| err.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err("reveal failed".to_string())
        }
    }
    #[cfg(target_os = "windows")]
    {
        let status = std::process::Command::new("explorer")
            .arg(format!("/select,{path}", path = path.display()))
            .status()
            .map_err(|err| err.to_string())?;
        if status.success() {
            Ok(())
        } else {
            Err("reveal failed".to_string())
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = path;
        Err("reveal is not implemented on this platform".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::{begin_external, Duration, Instant, WindowBook};

    #[test]
    fn dock_reopen_ignores_auxiliary_windows_after_the_picker_closes() {
        assert!(super::should_reopen_main(true, 0));
        assert!(super::should_reopen_main(false, 0));
        assert!(super::should_reopen_main(false, 1));
        assert!(!super::should_reopen_main(true, 1));
        assert!(!super::should_reopen_main(true, 2));
    }

    #[test]
    fn repeated_external_events_are_limited_per_path() {
        let mut opens = Default::default();
        let start = Instant::now();
        assert!(begin_external(&mut opens, "a".into(), start));
        assert!(!begin_external(&mut opens, "a".into(), start));
        assert!(begin_external(&mut opens, "b".into(), start));
        opens.insert("a".into(), Some(start));
        assert!(!begin_external(&mut opens, "a".into(), start));
        let later = start + Duration::from_secs(2);
        assert!(begin_external(&mut opens, "a".into(), later));
        assert!(!begin_external(&mut opens, "b".into(), later));
    }

    #[test]
    fn fallback_notifies_only_the_failed_document_without_another_prompt() {
        let mut slot = super::HandshakeSlot {
            ready: true,
            file_id: Some("one".into()),
            external_failed: true,
            ..Default::default()
        };
        let delivery = serde_json::to_value(slot.deliver().unwrap()).unwrap();
        assert_eq!(delivery["fileId"], "one");
        assert_eq!(delivery["prompt"], false);
        assert_eq!(delivery["externalFailed"], true);
        assert!(slot.deliver().is_none());
    }

    #[test]
    fn ownership_requires_delivery_and_tracks_navigation_and_destruction() {
        let mut slots = std::collections::HashMap::new();
        let slot = super::HandshakeSlot {
            file_id: Some("a".into()),
            ..Default::default()
        };
        slots.insert("pv1".into(), slot);
        assert!(!super::owns_preview(&slots, "pv1", "a"));
        let slot = slots.get_mut("pv1").unwrap();
        slot.ready = true;
        slot.deliver().unwrap();
        assert!(super::owns_preview(&slots, "pv1", "a"));
        assert!(!super::owns_preview(&slots, "pv2", "a"));
        assert!(!super::owns_preview(&slots, "main", "a"));
        assert!(!super::owns_preview(&slots, "pv1", "fake"));
        slots.get_mut("pv1").unwrap().file_id = Some("b".into());
        assert!(!super::owns_preview(&slots, "pv1", "a"));
        assert!(super::owns_preview(&slots, "pv1", "b"));
        slots.remove("pv1");
        assert!(!super::owns_preview(&slots, "pv1", "b"));
    }

    #[test]
    fn failed_preview_window_is_registered_without_a_path() {
        let mut book = WindowBook::default();
        book.register("pe0", None);
        assert!(book.contains("pe0"));
        assert!(book.preview_label("anywhere").is_none());
        book.register("pv1", Some("key".to_string()));
        assert_eq!(book.preview_label("key"), Some("pv1"));
        book.forget("pe0");
        assert!(!book.contains("pe0"));
        assert!(book.contains("pv1"));
    }
}
