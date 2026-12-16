//! Preview-mode spike. Runs only when `YWORLD_PREVIEW_SPIKE=1`.
//! Logs phase names and counts. Never logs document bodies or paths.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::commands::{self, AppState};
use crate::perf;

const SHOW_TIMEOUT: Duration = Duration::from_secs(3);

static ERROR_WINDOWS: AtomicU64 = AtomicU64::new(0);
static QUEUED_OPENS: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Handshake {
    Wait,
    Deliver(PreviewDelivery),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PreviewDelivery {
    pub file_id: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Default)]
pub struct HandshakeSlot {
    file_id: Option<String>,
    error: Option<String>,
    ready: bool,
    delivered: bool,
}

impl HandshakeSlot {
    pub fn set_payload(&mut self, file_id: Option<String>, error: Option<String>) -> Handshake {
        self.file_id = file_id;
        self.error = error;
        self.deliver_if_ready()
    }

    pub fn set_ready(&mut self) -> Handshake {
        self.ready = true;
        self.deliver_if_ready()
    }

    fn deliver_if_ready(&mut self) -> Handshake {
        if !self.ready || self.delivered {
            return Handshake::Wait;
        }
        if self.file_id.is_none() && self.error.is_none() {
            return Handshake::Wait;
        }
        self.delivered = true;
        Handshake::Deliver(PreviewDelivery {
            file_id: self.file_id.clone(),
            error: self.error.clone(),
        })
    }
}

struct AssetGrant {
    window_label: String,
    bytes: Vec<u8>,
}

struct SpikeInner {
    slots: HashMap<String, HandshakeSlot>,
    /// file id -> window label. Labels are internal ids, not paths.
    windows: HashMap<String, String>,
    visible: HashMap<String, bool>,
    handoff_file_id: Option<String>,
    ready_seen: bool,
    asset_url: Option<String>,
    custom_url: Option<String>,
    grants: HashMap<String, AssetGrant>,
    argv: Vec<PathBuf>,
}

impl SpikeInner {
    fn new(argv: Vec<PathBuf>) -> Self {
        Self {
            slots: HashMap::new(),
            windows: HashMap::new(),
            visible: HashMap::new(),
            handoff_file_id: None,
            ready_seen: false,
            asset_url: None,
            custom_url: None,
            grants: HashMap::new(),
            argv,
        }
    }
}

pub struct SpikeState {
    inner: Mutex<SpikeInner>,
}

fn spike_log(line: &str) {
    if line.chars().any(|c| c == '/' || c == '\\') {
        return;
    }
    let row = format!("ms={} {line}", perf::elapsed_ms());
    eprintln!("yworld_spike {row}");
    let path = std::env::var_os("YWORLD_SPIKE_LOG").or_else(|| {
        if option_env!("YWORLD_OPEN_PROBE") == Some("1") {
            Some(std::ffi::OsString::from("/tmp/yworld-open-probe/gate.log"))
        } else {
            None
        }
    });
    let Some(path) = path else {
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

fn flag(name: &str) -> bool {
    std::env::var(name).ok().as_deref() == Some("1")
}

fn state(app: &AppHandle) -> Arc<SpikeState> {
    app.state::<Arc<SpikeState>>().inner().clone()
}

pub fn run(context: tauri::Context<tauri::Wry>) {
    spike_log("spike_enter");
    let argv = commands::collect_launch_file_paths()
        .into_iter()
        .map(PathBuf::from)
        .collect::<Vec<_>>();
    let spike = Arc::new(SpikeState {
        inner: Mutex::new(SpikeInner::new(argv)),
    });
    let protocol_state = spike.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("ywasset", move |ctx, request| {
            protocol_state.handle_asset(ctx.webview_label(), request.uri().path())
        })
        .setup({
            let spike = spike.clone();
            move |app| {
                spike_log("setup_start");
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                    spike_log("main_autostart_hidden");
                }
                let app_state = commands::init_state(app.handle());
                app.manage(app_state);
                app.manage(spike);
                spike_log("setup_end");
                Ok(())
            }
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
            commands::perf_record,
            preview_ready,
            preview_show,
            open_in_editor,
            editor_ready,
            take_editor_handoff,
            spike_mode,
            spike_asset_urls,
            spike_report,
        ])
        .build(context)
        .expect("error while running tauri application")
        .run(move |app, event| match event {
            tauri::RunEvent::Ready => on_ready(app),
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Opened { urls } => on_opened(app, &urls),
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows,
                ..
            } => {
                spike_log(&format!(
                    "reopen has_visible={}",
                    u8::from(has_visible_windows)
                ));
                if !has_visible_windows {
                    let _ = create_main(app, "reopen");
                }
            }
            tauri::RunEvent::ExitRequested { .. } => spike_log("exit_requested"),
            tauri::RunEvent::Exit => spike_log("exit"),
            tauri::RunEvent::Resumed => {
                #[cfg(all(target_os = "macos", not(debug_assertions)))]
                crate::macos_dock_icon::apply();
            }
            _ => {}
        });
}

impl SpikeState {
    fn handle_asset(&self, window_label: &str, path: &str) -> tauri::http::Response<Vec<u8>> {
        let token = path.trim_start_matches('/');
        let inner = self.inner.lock().unwrap();
        let allowed = inner
            .grants
            .get(token)
            .filter(|grant| grant.window_label == window_label && !grant.bytes.is_empty());
        match allowed {
            Some(grant) => tauri::http::Response::builder()
                .status(200)
                .header(tauri::http::header::CONTENT_TYPE, "text/plain")
                .header(tauri::http::header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                .body(grant.bytes.clone())
                .unwrap_or_else(|_| denied_asset()),
            None => denied_asset(),
        }
    }
}

fn denied_asset() -> tauri::http::Response<Vec<u8>> {
    tauri::http::Response::builder()
        .status(403)
        .header(tauri::http::header::CONTENT_TYPE, "text/plain")
        .header(tauri::http::header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(b"denied".to_vec())
        .expect("asset response")
}

fn on_ready(app: &AppHandle) {
    let spike = state(app);
    let mut inner = spike.inner.lock().unwrap();
    inner.ready_seen = true;
    let argv = std::mem::take(&mut inner.argv);
    let asset_mode = flag("YWORLD_SPIKE_ASSET");
    drop(inner);
    let queued = std::mem::take(&mut *QUEUED_OPENS.lock().unwrap());
    spike_log(&format!(
        "ready argv_files={} queued_files={}",
        argv.len(),
        queued.len()
    ));
    #[cfg(all(target_os = "macos", not(debug_assertions)))]
    crate::macos_dock_icon::apply();
    if asset_mode {
        prepare_asset(app);
        return;
    }
    for path in argv.into_iter().chain(queued) {
        accept_path(app, path);
    }
    let open_windows = state(app).inner.lock().unwrap().windows.len();
    if open_windows == 0 {
        spike_log("no_window_at_ready");
    }
}

#[cfg(target_os = "macos")]
fn on_opened(app: &AppHandle, urls: &[tauri::Url]) {
    let file_urls = urls.iter().filter(|url| url.scheme() == "file").count();
    let ready = app
        .try_state::<Arc<SpikeState>>()
        .map(|spike| spike.inner.lock().unwrap().ready_seen)
        .unwrap_or(false);
    spike_log(&format!(
        "opened urls={} file_urls={} before_ready={}",
        urls.len(),
        file_urls,
        u8::from(!ready)
    ));
    for url in urls {
        let Ok(path) = url.to_file_path() else {
            continue;
        };
        if ready {
            accept_path(app, path);
        } else {
            QUEUED_OPENS.lock().unwrap().push(path);
            spike_log("opened_queued");
        }
    }
}

fn accept_path(app: &AppHandle, path: PathBuf) {
    if !path.is_file() {
        spike_log("open_skip_missing");
        return;
    }
    let sessions = app.state::<AppState>();
    if let Some(file_id) = sessions.sessions.find_id_for_path(&path) {
        let label = state(app)
            .inner
            .lock()
            .unwrap()
            .windows
            .get(&file_id)
            .cloned();
        if let Some(label) = label {
            if focus_window(app, &label) {
                spike_log("preview_focus");
                return;
            }
        }
    }
    match sessions.sessions.open_path(path) {
        Ok(dto) => {
            let label = format!("pv{}", dto.file_id.replace('-', ""));
            let spike = state(app);
            let mut inner = spike.inner.lock().unwrap();
            let slot = inner.slots.entry(label.clone()).or_default();
            let _ = slot.set_payload(Some(dto.file_id.clone()), None);
            inner.windows.insert(dto.file_id, label.clone());
            drop(inner);
            if build_preview(app, &label).is_err() {
                spike_log("preview_window_failed");
            }
        }
        Err(_) => {
            let n = ERROR_WINDOWS.fetch_add(1, Ordering::Relaxed);
            let label = format!("pe{n}");
            let spike = state(app);
            let mut inner = spike.inner.lock().unwrap();
            let slot = inner.slots.entry(label.clone()).or_default();
            let _ = slot.set_payload(None, Some("无法打开文件".to_string()));
            drop(inner);
            if build_preview(app, &label).is_err() {
                spike_log("preview_window_failed");
            }
        }
    }
}

fn build_preview(app: &AppHandle, label: &str) -> Result<(), ()> {
    WebviewWindowBuilder::new(app, label, WebviewUrl::App("preview.html".into()))
        .title("Yworld")
        .inner_size(960.0, 720.0)
        .visible(false)
        .build()
        .map_err(|_| ())?;
    arm_show_timeout(app.clone(), label.to_string());
    spike_log("preview_window_created");
    Ok(())
}

fn focus_window(app: &AppHandle, label: &str) -> bool {
    let Some(window) = app.get_webview_window(label) else {
        return false;
    };
    let _ = window.show();
    let _ = window.set_focus();
    state(app)
        .inner
        .lock()
        .unwrap()
        .visible
        .insert(label.to_string(), true);
    true
}

fn show_window(app: &AppHandle, label: &str, reason: &str) {
    if !matches!(reason, "first_frame" | "error" | "timeout") {
        return;
    }
    let spike = state(app);
    let mut inner = spike.inner.lock().unwrap();
    if inner.visible.get(label).copied().unwrap_or(false) {
        return;
    }
    inner.visible.insert(label.to_string(), true);
    drop(inner);
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.show();
        spike_log(&format!("preview_shown reason={reason}"));
    }
}

fn arm_show_timeout(app: AppHandle, label: String) {
    std::thread::spawn(move || {
        std::thread::sleep(SHOW_TIMEOUT);
        show_window(&app, &label, "timeout");
    });
}

fn create_main(app: &AppHandle, reason: &str) -> Result<(), ()> {
    if !matches!(reason, "reopen" | "handoff") {
        return Err(());
    }
    if app.get_webview_window("main").is_some() {
        if focus_window(app, "main") {
            spike_log(&format!("main_focus reason={reason}"));
        }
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
    WebviewWindowBuilder::from_config(app, &config)
        .map_err(|_| ())?
        .initialization_script("globalThis.__YWORLD_SPIKE__=1")
        .build()
        .map_err(|_| ())?;
    spike_log(&format!("main_window_created reason={reason}"));
    Ok(())
}

fn prepare_asset(app: &AppHandle) {
    let token = uuid::Uuid::new_v4().simple().to_string();
    let path = std::env::temp_dir().join(format!("yworld-spike-{token}"));
    if std::fs::write(&path, b"yworld-spike-asset").is_err() {
        spike_log("asset_prepare_failed");
        return;
    }
    if app.asset_protocol_scope().allow_file(&path).is_err() {
        spike_log("asset_allow_failed");
        return;
    }
    if build_preview(app, "pa").is_err() || build_preview(app, "pb").is_err() {
        spike_log("asset_window_failed");
        return;
    }
    let Some(window) = app.get_webview_window("pa") else {
        spike_log("asset_window_failed");
        return;
    };
    let asset_url = match window.convert_file_src(&path, None) {
        Ok(url) => url,
        Err(_) => {
            spike_log("asset_url_failed");
            return;
        }
    };
    let custom_url = format!("ywasset://localhost/{token}");
    let spike = state(app);
    let mut inner = spike.inner.lock().unwrap();
    inner.asset_url = Some(asset_url);
    inner.custom_url = Some(custom_url);
    inner.grants.insert(
        token,
        AssetGrant {
            window_label: "pa".to_string(),
            bytes: b"yworld-spike-asset".to_vec(),
        },
    );
    spike_log("asset_ready");
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SpikeModeDto {
    handoff: bool,
    asset: bool,
}

#[tauri::command]
fn spike_mode() -> SpikeModeDto {
    SpikeModeDto {
        handoff: flag("YWORLD_SPIKE_HANDOFF") || flag("YWORLD_SPIKE_HANDOFF_FAIL"),
        asset: flag("YWORLD_SPIKE_ASSET"),
    }
}

#[tauri::command]
fn preview_ready(app: AppHandle, window: WebviewWindow) -> Option<PreviewDelivery> {
    let spike = state(&app);
    let mut inner = spike.inner.lock().unwrap();
    let slot = inner.slots.get_mut(window.label())?;
    match slot.set_ready() {
        Handshake::Deliver(delivery) => Some(delivery),
        Handshake::Wait => None,
    }
}

#[tauri::command]
fn preview_show(app: AppHandle, window: WebviewWindow, reason: String) {
    show_window(&app, window.label(), &reason);
}

#[tauri::command]
fn open_in_editor(app: AppHandle, file_id: String) -> Result<(), String> {
    if flag("YWORLD_SPIKE_HANDOFF_FAIL") {
        spike_log("handoff_rejected");
        return Err("handoff failed".into());
    }
    let sessions = app.state::<AppState>();
    if sessions.sessions.path_for_session(&file_id).is_err() {
        spike_log("handoff_missing");
        return Err("file not found in session".into());
    }
    state(&app).inner.lock().unwrap().handoff_file_id = Some(file_id);
    create_main(&app, "handoff").map_err(|_| "main window".to_string())?;
    spike_log("handoff_requested");
    Ok(())
}

#[tauri::command]
fn take_editor_handoff(app: AppHandle) -> Option<String> {
    state(&app).inner.lock().unwrap().handoff_file_id.take()
}

#[tauri::command]
fn editor_ready() {
    spike_log("handoff_confirmed");
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AssetUrlsDto {
    asset_url: String,
    custom_url: String,
}

#[tauri::command]
fn spike_asset_urls(app: AppHandle) -> AssetUrlsDto {
    let spike = state(&app);
    let inner = spike.inner.lock().unwrap();
    AssetUrlsDto {
        asset_url: inner.asset_url.clone().unwrap_or_default(),
        custom_url: inner.custom_url.clone().unwrap_or_default(),
    }
}

#[tauri::command]
fn spike_report(window: WebviewWindow, kind: String, ok: bool, code: String) {
    if !valid_token(&kind) || !valid_token(&code) {
        spike_log("report_rejected");
        return;
    }
    let label = window.label();
    if !valid_token(label) {
        spike_log("report_rejected");
        return;
    }
    spike_log(&format!(
        "report window={label} kind={kind} ok={} code={code}",
        u8::from(ok)
    ));
}

fn valid_token(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 48
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
}

#[cfg(test)]
mod tests {
    use super::{Handshake, HandshakeSlot};

    #[test]
    fn payload_waits_until_ready() {
        let mut slot = HandshakeSlot::default();
        assert_eq!(slot.set_payload(Some("file".into()), None), Handshake::Wait);
        match slot.set_ready() {
            Handshake::Deliver(delivery) => {
                assert_eq!(delivery.file_id.as_deref(), Some("file"));
                assert!(delivery.error.is_none());
            }
            Handshake::Wait => panic!("expected delivery"),
        }
        assert_eq!(slot.set_ready(), Handshake::Wait);
    }

    #[test]
    fn ready_waits_until_payload() {
        let mut slot = HandshakeSlot::default();
        assert_eq!(slot.set_ready(), Handshake::Wait);
        match slot.set_payload(None, Some("无法打开文件".into())) {
            Handshake::Deliver(delivery) => {
                assert!(delivery.file_id.is_none());
                assert_eq!(delivery.error.as_deref(), Some("无法打开文件"));
            }
            Handshake::Wait => panic!("expected delivery"),
        }
    }
}
