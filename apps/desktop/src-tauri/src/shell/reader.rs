//! Reader-only IPC. Window ownership and paths are always resolved in Rust.
pub(super) mod external_apps;
pub(super) mod refresh;
use refresh::{RefreshAction, RefreshResult};

use super::{
    focus_editor, focus_existing_preview, is_preview_label, path_key, shell, HandshakeSlot,
};
use crate::commands::AppState;
use crate::file_service::{resolve_markdown_asset, DocumentFormat, ResolvedMarkdownAsset};
use crate::open_route::{OpenMode, TypePreference};
use crate::preferences;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Url, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

const DENIED: &str = "not allowed";
type Result<T> = std::result::Result<T, &'static str>;

pub(super) fn owns(slot: &HandshakeSlot, id: &str) -> bool {
    slot.ready && slot.delivered && slot.file_id.as_deref() == Some(id)
}

pub(super) fn document(window: &WebviewWindow, id: &str) -> Result<PathBuf> {
    let app = window.app_handle();
    if !is_preview_label(window.label()) || !super::preview_owns_file(app, window.label(), id) {
        return Err(DENIED);
    }
    let state = app.state::<AppState>();
    if !matches!(state.sessions.is_read_only(id), Ok(true)) {
        return Err(DENIED);
    }
    state.sessions.path_for_session(id).map_err(|_| DENIED)
}

// Bound the single-buffer PDF spike. Do not hold either shell or session
// locks over disk I/O. Recheck delivery, target and handoff before replying.
const PDF_LIMIT: u64 = 64 * 1024 * 1024;

pub(crate) fn read_preview_bytes(
    window: &WebviewWindow,
    id: &str,
) -> Result<tauri::ipc::InvokeResponseBody> {
    let current = || external_apps::current(window, id);
    let path = current()?;
    let state = window.state::<AppState>();
    let meta = state.sessions.peek_meta(id).map_err(|_| DENIED)?;
    read_checked(&path, &meta, current)
}

fn read_checked(
    path: &Path,
    meta: &crate::file_service::OpenedFileDto,
    current: impl FnOnce() -> Result<PathBuf>,
) -> Result<tauri::ipc::InvokeResponseBody> {
    use sha2::{Digest, Sha256};
    use std::io::Read;
    use tauri::ipc::{InvokeResponseBody, IpcResponse};

    if DocumentFormat::from_path(path) != meta.format || !allowed(path) {
        return Err(DENIED);
    }
    let pdf = meta.format == DocumentFormat::Pdf;
    if pdf && meta.size_bytes > PDF_LIMIT {
        return Err("pdf-too-large");
    }
    let file = std::fs::File::open(path).map_err(|_| DENIED)?;
    let info = file.metadata().map_err(|_| DENIED)?;
    if !info.is_file() || (pdf && info.len() != meta.size_bytes) {
        return Err(DENIED);
    }
    let mut bytes = Vec::new();
    file.take(if pdf { meta.size_bytes + 1 } else { u64::MAX })
        .read_to_end(&mut bytes)
        .map_err(|_| DENIED)?;
    if pdf
        && (bytes.len() as u64 != meta.size_bytes
            || format!("{:x}", Sha256::digest(&bytes)) != meta.fingerprint.sha256)
    {
        return Err(DENIED);
    }
    if current()? != path {
        return Err(DENIED);
    }
    if pdf {
        Ok(InvokeResponseBody::Raw(bytes))
    } else {
        bytes.body().map_err(|_| DENIED)
    }
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Action {
    Follow,
    Back,
    Forward,
}

#[derive(Default, Clone)]
struct Visit {
    path: PathBuf,
    fragment: String,
}

#[derive(Default)]
pub(super) struct History {
    back: Vec<Visit>,
    forward: Vec<Visit>,
    fragment: String,
}

impl History {
    fn target(&self, action: Action, current: &Path, href: Option<&str>) -> Result<Visit> {
        let mut visit = match (action, href) {
            (Action::Back, None) => self.back.last().cloned().ok_or(DENIED)?,
            (Action::Forward, None) => self.forward.last().cloned().ok_or(DENIED)?,
            (Action::Follow, Some(href)) if href.len() <= 8192 => {
                let (raw, fragment) = href.split_once('#').unwrap_or((href, ""));
                let raw = raw.split('?').next().ok_or(DENIED)?;
                let path = decode_path(raw)?;
                if path.starts_with('/')
                    || path.contains([':', '\\'])
                    || path.chars().any(char::is_control)
                    || !allowed(Path::new(&path))
                {
                    return Err(DENIED);
                }
                Visit {
                    path: current.parent().ok_or(DENIED)?.join(path),
                    fragment: fragment.to_string(),
                }
            }
            _ => return Err(DENIED),
        };
        visit.path = visit.path.canonicalize().map_err(|_| DENIED)?;
        if !visit.path.is_file() || !allowed(&visit.path) {
            return Err(DENIED);
        }
        Ok(visit)
    }

    fn commit(&mut self, action: Action, previous: PathBuf, fragment: String) {
        let old = Visit {
            path: previous,
            fragment: std::mem::replace(&mut self.fragment, fragment),
        };
        match action {
            Action::Follow => {
                self.forward.clear();
                self.back.push(old);
            }
            Action::Back => {
                self.back.pop();
                self.forward.push(old);
            }
            Action::Forward => {
                self.forward.pop();
                self.back.push(old);
            }
        }
    }
}

fn allowed(path: &Path) -> bool {
    matches!(
        DocumentFormat::from_path(path),
        DocumentFormat::Markdown | DocumentFormat::Pdf
    )
}

#[tauri::command]
pub async fn preview_refresh(
    window: WebviewWindow,
    file_id: String,
    action: RefreshAction,
    revision: Option<String>,
) -> Result<RefreshResult> {
    tauri::async_runtime::spawn_blocking(move || {
        refresh::run(&window, &file_id, action, revision.as_deref())
    })
    .await
    .map_err(|_| "unavailable")?
}

#[tauri::command]
pub async fn preview_list_apps(
    window: WebviewWindow,
    file_id: String,
) -> Result<Vec<external_apps::AppInfo>> {
    tauri::async_runtime::spawn_blocking(move || external_apps::list(&window, &file_id))
        .await
        .map_err(|_| "list failed")?
}

#[tauri::command]
pub async fn preview_open_with(
    window: WebviewWindow,
    file_id: String,
    app_id: String,
) -> Result<()> {
    tauri::async_runtime::spawn_blocking(move || {
        external_apps::open_with(&window, &file_id, &app_id)
    })
    .await
    .map_err(|_| "open failed")?
}

#[tauri::command]
pub async fn preview_choose_app(window: WebviewWindow, file_id: String) -> Result<bool> {
    tauri::async_runtime::spawn_blocking(move || external_apps::choose(&window, &file_id))
        .await
        .map_err(|_| "selection failed")?
}

fn decode_path(raw: &str) -> Result<String> {
    let mut bytes = raw.bytes();
    let mut out = Vec::new();
    while let Some(ch) = bytes.next() {
        if ch == b'%' {
            let mut hex = || (bytes.next()? as char).to_digit(16);
            out.push((hex().ok_or(DENIED)? * 16 + hex().ok_or(DENIED)?) as u8);
        } else {
            out.push(ch);
        }
    }
    String::from_utf8(out).map_err(|_| DENIED)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Navigation {
    file_id: String,
    fragment: String,
    can_back: bool,
    can_forward: bool,
    focused: bool,
}

#[tauri::command]
pub fn preview_navigate(
    window: WebviewWindow,
    file_id: String,
    action: Action,
    href: Option<String>,
) -> Result<Navigation> {
    let current = document(&window, &file_id)?;
    let app = window.app_handle();
    let label = window.label();
    let state = shell(app);
    let sessions = app.state::<AppState>();
    let mut inner = state.inner.lock().unwrap();
    let slot = inner
        .slots
        .get(label)
        .filter(|s| owns(s, &file_id))
        .ok_or(DENIED)?;
    if inner.handoffs.iter().any(|wait| wait.label == label) {
        return Err(DENIED);
    }
    let visit = slot.history.target(action, &current, href.as_deref())?;
    let key = path_key(&visit.path);
    let in_editor = sessions
        .sessions
        .find_id_for_path(&visit.path)
        .is_some_and(|id| matches!(sessions.sessions.is_read_only(&id), Ok(false)));
    let other = inner
        .book
        .preview_label(&key)
        .is_some_and(|owner| owner != label);
    if in_editor || other {
        let result = Navigation {
            file_id,
            fragment: String::new(),
            can_back: !slot.history.back.is_empty(),
            can_forward: !slot.history.forward.is_empty(),
            focused: true,
        };
        drop(inner);
        if in_editor {
            focus_editor(app, &visit.path);
        } else {
            focus_existing_preview(app, &visit.path);
        }
        return Ok(result);
    }
    let next = sessions
        .sessions
        .open_preview(visit.path)
        .map_err(|_| DENIED)?;
    if !matches!(sessions.sessions.is_read_only(&next.file_id), Ok(true)) {
        return Err(DENIED);
    }
    let slot = inner.slots.get_mut(label).ok_or(DENIED)?;
    slot.refresh = refresh::Watch::default();
    slot.history.commit(action, current, visit.fragment.clone());
    slot.file_id = Some(next.file_id.clone());
    slot.prompt = false;
    slot.claimed = false;
    let result = Navigation {
        file_id: next.file_id,
        fragment: visit.fragment,
        can_back: !slot.history.back.is_empty(),
        can_forward: !slot.history.forward.is_empty(),
        focused: false,
    };
    inner.book.forget(label);
    inner.book.register(label, Some(key));
    state.assets.lock().unwrap().revoke_window(label);
    if result.file_id != file_id && matches!(sessions.sessions.is_read_only(&file_id), Ok(true)) {
        let _ = sessions.sessions.close_session(&file_id);
    }
    drop(inner);
    if let Ok(path) = sessions.sessions.path_for_session(&result.file_id) {
        let _ = sessions.recents.add(&path);
    }
    Ok(result)
}

fn external(href: &str) -> Result<Url> {
    let lower = href.to_ascii_lowercase();
    if href.len() > 8192
        || href.contains('\\')
        || href.chars().any(|c| c.is_control() || c.is_whitespace())
        || !(lower.starts_with("https://")
            || lower.starts_with("http://")
            || lower.starts_with("mailto:"))
    {
        return Err(DENIED);
    }
    let url = Url::parse(href).map_err(|_| DENIED)?;
    if !url.username().is_empty() || url.password().is_some() {
        return Err(DENIED);
    }
    match url.scheme() {
        "http" | "https" if url.has_host() => Ok(url),
        "mailto"
            if !url.path().is_empty()
                && !url.has_host()
                && !lower.contains("%0a")
                && !lower.contains("%0d") =>
        {
            Ok(url)
        }
        _ => Err(DENIED),
    }
}

#[tauri::command]
pub fn preview_external(window: WebviewWindow, file_id: String, href: String) -> Result<()> {
    document(&window, &file_id)?;
    window
        .app_handle()
        .opener()
        .open_url(external(&href)?.as_str(), None::<&str>)
        .map_err(|_| "open failed")
}

fn image_type(bytes: &[u8]) -> Result<&'static str> {
    match bytes {
        [137, 80, 78, 71, 13, 10, 26, 10, ..] => Ok("image/png"),
        [255, 216, 255, ..] => Ok("image/jpeg"),
        _ if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") => Ok("image/gif"),
        _ if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") => Ok("image/webp"),
        _ if bytes.get(4..12) == Some(b"ftypavif") => Ok("image/avif"),
        _ if bytes.starts_with(b"BM") && bytes.len() >= 54 => Ok("image/bmp"),
        _ => Err(DENIED),
    }
}

#[tauri::command]
pub fn preview_image(
    window: WebviewWindow,
    file_id: String,
    src: String,
    revision: Option<String>,
) -> Result<String> {
    let doc = document(&window, &file_id)?;
    if DocumentFormat::from_path(&doc) != DocumentFormat::Markdown || src.len() > 8192 {
        return Err(DENIED);
    }
    let ResolvedMarkdownAsset::Local(path) = resolve_markdown_asset(&doc, &src) else {
        return Err(DENIED);
    };
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    if !matches!(
        ext.as_str(),
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "avif" | "bmp"
    ) || path.metadata().map_err(|_| DENIED)?.len() > 32 * 1024 * 1024
    {
        return Err(DENIED);
    }
    let bytes = std::fs::read(path).map_err(|_| DENIED)?;
    let mime = image_type(&bytes)?;
    let state = shell(window.app_handle());
    let inner = state.inner.lock().unwrap();
    let label = window.label();
    if !inner
        .slots
        .get(label)
        .is_some_and(|s| owns(s, &file_id) && s.refresh.accepts_image(revision.as_deref()))
    {
        return Err(DENIED);
    }
    let token = state.assets.lock().unwrap().mint_image(label, bytes, mime);
    #[cfg(target_os = "windows")]
    let base = "http://ywasset.localhost";
    #[cfg(not(target_os = "windows"))]
    let base = "ywasset://localhost";
    Ok(format!("{base}/{token}"))
}

#[derive(Serialize)]
#[serde(tag = "mode", rename_all = "lowercase")]
enum ModeInfo {
    Preview,
    Edit,
    External { name: String },
}

impl From<&Option<TypePreference>> for ModeInfo {
    fn from(pref: &Option<TypePreference>) -> Self {
        match pref.as_ref().map(|p| &p.mode) {
            Some(OpenMode::Edit) => Self::Edit,
            Some(OpenMode::External(app)) if cfg!(target_os = "macos") => Self::External {
                name: app.name.clone(),
            },
            _ => Self::Preview,
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Modes {
    markdown: ModeInfo,
    pdf: ModeInfo,
    can_choose_app: bool,
}

#[tauri::command]
pub fn get_open_preferences(app: AppHandle) -> Modes {
    let state = shell(&app);
    let inner = state.inner.lock().unwrap();
    Modes {
        markdown: (&inner.prefs.markdown).into(),
        pdf: (&inner.prefs.pdf).into(),
        can_choose_app: cfg!(target_os = "macos"),
    }
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum Choice {
    Preview,
    Edit,
    Later,
    External,
}

// A null response means the picker was cancelled. False means this question
// has expired (for example, Settings changed while the panel was open).
#[tauri::command]
pub async fn preview_prompt(
    window: WebviewWindow,
    file_id: String,
    choice: Option<Choice>,
) -> Result<Option<bool>> {
    tauri::async_runtime::spawn_blocking(move || prompt(&window, &file_id, choice))
        .await
        .map_err(|_| "selection failed")?
}

fn prompt(window: &WebviewWindow, file_id: &str, choice: Option<Choice>) -> Result<Option<bool>> {
    let doc = document(window, file_id)?;
    let format = DocumentFormat::from_path(&doc);
    let state = shell(window.app_handle());
    let label = window.label();
    let mode = match choice {
        None => None,
        Some(Choice::Preview | Choice::Later) => Some(OpenMode::Preview),
        Some(Choice::Edit) => Some(OpenMode::Edit),
        Some(Choice::External) => {
            let path = external_apps::current(window, file_id)?;
            let claimed = || {
                state
                    .inner
                    .lock()
                    .unwrap()
                    .slots
                    .get(label)
                    .is_some_and(|slot| owns(slot, file_id) && slot.claimed)
            };
            if !claimed() {
                return Ok(Some(false));
            }
            let Some(selected) = external_apps::pick_saved(window)? else {
                return Ok(None);
            };
            if !claimed() {
                return Ok(Some(false));
            }
            external_apps::open_saved(&path, &selected, |real| {
                real == path
                    && external_apps::current(window, file_id).as_deref() == Ok(real)
                    && claimed()
            })?;
            Some(OpenMode::External(selected))
        }
    };
    let mut inner = state.inner.lock().unwrap();
    let super::ShellInner {
        prefs,
        prefs_path,
        slots,
        ..
    } = &mut *inner;
    let slot = slots
        .get_mut(label)
        .filter(|s| owns(s, file_id))
        .ok_or(DENIED)?;
    answer(prefs_path, prefs, slot, format, mode).map(Some)
}

fn answer(
    path: &Path,
    prefs: &mut preferences::OpenPreferences,
    slot: &mut HandshakeSlot,
    format: DocumentFormat,
    choice: Option<OpenMode>,
) -> Result<bool> {
    let mut next = prefs.clone();
    if choice.is_none() {
        if !slot.prompt || next.for_format(format).is_some_and(|p| p.prompted) {
            return Ok(false);
        }
    } else if !slot.claimed {
        return Ok(false);
    }
    let claiming = choice.is_none();
    let mode = choice.unwrap_or(OpenMode::Preview);
    if !next.set(
        format,
        TypePreference {
            mode,
            prompted: true,
        },
    ) {
        return Err(DENIED);
    }
    preferences::save(path, &next).map_err(|_| "save failed")?;
    *prefs = next;
    slot.prompt = false;
    slot.claimed = claiming;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn preview_pdf_is_binary_and_rechecks_owner_target_and_opened_bytes() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = crate::file_service::FileSessionStore::new(dir.path().join("backups"));
        let path = dir.path().join("sample.pdf");
        fs::write(&path, b"%PDF-a").unwrap();
        let mut meta = sessions.open_preview(path.clone()).unwrap();
        let current = || Ok(path.clone());
        assert!(matches!(read_checked(&path, &meta, current),
            Ok(tauri::ipc::InvokeResponseBody::Raw(data)) if data == b"%PDF-a"));
        assert!(read_checked(&path, &meta, || Err(DENIED)).is_err());
        assert!(read_checked(&path, &meta, || Ok(path.with_extension("md"))).is_err());
        fs::write(&path, b"%PDF-b").unwrap();
        assert!(read_checked(&path, &meta, current).is_err());
        fs::write(&path, b"%PDF-longer").unwrap();
        assert!(read_checked(&path, &meta, current).is_err());
        fs::remove_file(&path).unwrap();
        assert!(read_checked(&path, &meta, current).is_err());
        meta.size_bytes = PDF_LIMIT + 1;
        assert!(matches!(
            read_checked(&path, &meta, current),
            Err("pdf-too-large")
        ));
    }

    #[test]
    fn preview_markdown_retains_json_and_rejects_disguised_formats() {
        let dir = tempfile::tempdir().unwrap();
        let sessions = crate::file_service::FileSessionStore::new(dir.path().join("backups"));
        let path = dir.path().join("sample.md");
        fs::write(&path, b"A").unwrap();
        let meta = sessions.open_preview(path.clone()).unwrap();
        assert!(matches!(read_checked(&path, &meta, || Ok(path.clone())),
            Ok(tauri::ipc::InvokeResponseBody::Json(data)) if data == "[65]"));
        let other = path.with_extension("pdf");
        fs::write(&other, b"A").unwrap();
        assert!(read_checked(&other, &meta, || Ok(other.clone())).is_err());
    }

    #[test]
    fn history_only_commits_successful_visits_and_clears_forward_branch() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().canonicalize().unwrap();
        let a = root.join("a.md");
        let b = root.join("文 档.MARKDOWN");
        let c = root.join("c.pdf");
        for path in [&a, &b, &c] {
            fs::write(path, b"").unwrap();
        }
        let mut h = History::default();
        assert!(h.target(Action::Back, &a, None).is_err());
        let visit = h
            .target(Action::Follow, &a, Some("./文%20档.MARKDOWN#top"))
            .unwrap();
        assert_eq!(visit.path, b);
        h.commit(Action::Follow, a.clone(), visit.fragment);
        assert_eq!(h.target(Action::Back, &b, None).unwrap().path, a);
        h.commit(Action::Back, b, "".into());
        assert_eq!(h.target(Action::Forward, &a, None).unwrap().fragment, "top");
        assert!(h.target(Action::Forward, &a, Some("c.pdf")).is_err());
        assert!(h.target(Action::Follow, &a, Some("missing.md")).is_err());
        assert_eq!(h.target(Action::Follow, &a, Some("c.pdf")).unwrap().path, c);
        h.commit(Action::Follow, a, String::new());
        assert!(h.target(Action::Forward, &c, None).is_err());
    }

    #[test]
    fn editor_lookup_matches_the_resolved_file_not_a_same_named_copy() {
        use crate::file_service::FileSessionStore;
        let dir = tempfile::tempdir().unwrap();
        let samples = dir.path().join("samples");
        fs::create_dir(&samples).unwrap();
        let target = samples.join("sample-gfm.md");
        let copy = dir.path().join("sample-gfm.md");
        fs::write(&target, b"# Sample").unwrap();
        fs::copy(&target, &copy).unwrap();
        let sessions = FileSessionStore::new(dir.path().join("backups"));
        sessions.open_path(copy).unwrap();
        let visit = History::default()
            .target(
                Action::Follow,
                &samples.join("preview-next.markdown"),
                Some("./sample-gfm.md"),
            )
            .unwrap();
        assert_eq!(sessions.find_id_for_path(&visit.path), None);
        let opened = sessions.open_path(target).unwrap();
        assert_eq!(
            sessions.find_id_for_path(&visit.path),
            Some(opened.file_id.clone())
        );
        assert!(!sessions.is_read_only(&opened.file_id).unwrap());
    }

    #[test]
    fn reject_non_document_and_disguised_targets() {
        let dir = tempfile::tempdir().unwrap();
        let doc = dir.path().join("note.md");
        let h = History::default();
        for file in ["x.exe", "x.sh", "x.app", "x.docx", "x.png"] {
            fs::write(dir.path().join(file), b"").unwrap();
            assert!(h.target(Action::Follow, &doc, Some(file)).is_err());
        }
        fs::create_dir(dir.path().join("folder.md")).unwrap();
        for path in [
            "file:///a.md",
            "%2Fa.md",
            "//host/a.pdf",
            "C:%5Ctmp%5Ca.md",
            "https://x/y.md",
            "folder.md",
            "bad%00.md",
            "bad%FF.md",
            "bad%.md",
        ] {
            assert!(h.target(Action::Follow, &doc, Some(path)).is_err());
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.path().join("x.sh"), dir.path().join("fake.md"))
                .unwrap();
            assert!(h.target(Action::Follow, &doc, Some("fake.md")).is_err());
        }
    }

    #[test]
    fn external_urls_are_explicit_and_never_paths() {
        for href in [
            "https://example.org",
            "HTTP://example.org",
            "mailto:x@example.org",
        ] {
            assert!(external(href).is_ok());
        }
        for href in [
            "mailto:x%0Afoo",
            "file:///tmp/a.md",
            "../a.pdf",
            "//x",
            "javascript:x",
            "data:text/html,test",
            "tel:1",
            "https://user@example.org",
            "http:\\x",
        ] {
            assert!(external(href).is_err());
        }
    }

    #[test]
    fn only_delivered_current_session_can_authorize_an_image() {
        let mut slot = HandshakeSlot {
            file_id: Some("id".into()),
            ..Default::default()
        };
        assert!(!owns(&slot, "id"));
        slot.ready = true;
        slot.deliver().unwrap();
        assert!(owns(&slot, "id"));
        assert!(!owns(&slot, "other"));
        assert!(image_type(b"<script>unsafe</script>").is_err());
        assert_eq!(image_type(super::super::PROBE_PNG), Ok("image/png"));
    }

    fn pending() -> HandshakeSlot {
        HandshakeSlot {
            prompt: true,
            ..Default::default()
        }
    }

    #[test]
    fn questions_are_exclusive_persistent_and_limited_to_system_opens() {
        let dir = tempfile::tempdir().unwrap();
        let path = preferences::preferences_path(dir.path());
        let mut prefs = preferences::OpenPreferences::default();
        let mut md = pending();
        let mut pdf = pending();
        let m = DocumentFormat::Markdown;
        let p = DocumentFormat::Pdf;
        assert_eq!(
            answer(&path, &mut prefs, &mut HandshakeSlot::default(), m, None),
            Ok(false)
        );
        assert_eq!(
            answer(&path, &mut prefs, &mut md, m, Some(OpenMode::Edit)),
            Ok(false)
        );
        assert_eq!(answer(&path, &mut prefs, &mut md, m, None), Ok(true));
        assert_eq!(
            answer(&path, &mut prefs, &mut pending(), m, None),
            Ok(false)
        );
        assert_eq!(answer(&path, &mut prefs, &mut pdf, p, None), Ok(true));
        assert_eq!(
            answer(&path, &mut prefs, &mut md, m, Some(OpenMode::Edit)),
            Ok(true)
        );
        assert_eq!(
            answer(&path, &mut prefs, &mut pdf, p, Some(OpenMode::Preview)),
            Ok(true)
        );
        let mut loaded = preferences::load(&path);
        assert_eq!(loaded.markdown.as_ref().unwrap().mode, OpenMode::Edit);
        assert_eq!(loaded.pdf.as_ref().unwrap().mode, OpenMode::Preview);
        assert_eq!(
            answer(&path, &mut loaded, &mut pending(), p, None),
            Ok(false)
        );
        assert_eq!(
            answer(&path, &mut loaded, &mut md, m, Some(OpenMode::Preview)),
            Ok(false)
        );
    }

    #[test]
    fn external_prompt_keeps_the_other_format_and_rejects_stale_answers() {
        let dir = tempfile::tempdir().unwrap();
        let path = preferences::preferences_path(dir.path());
        let mut prefs = preferences::OpenPreferences::default();
        let mut md = pending();
        let format = DocumentFormat::Markdown;
        let external = OpenMode::External(crate::open_route::SavedApp {
            bundle: "org.example.viewer".into(),
            installation: "b".repeat(64),
            name: "阅读器".into(),
        });
        assert_eq!(answer(&path, &mut prefs, &mut md, format, None), Ok(true));
        // Cancelling the panel leaves the existing claim and preview choice intact.
        assert!(md.claimed);
        assert_eq!(
            preferences::load(&path).markdown.unwrap().mode,
            OpenMode::Preview
        );
        assert!(answer(
            dir.path(),
            &mut prefs,
            &mut md,
            format,
            Some(external.clone())
        )
        .is_err());
        assert!(md.claimed);
        assert_eq!(preferences::load(&path), prefs);
        assert_eq!(
            answer(&path, &mut prefs, &mut md, format, Some(external.clone())),
            Ok(true)
        );
        let mut restarted = preferences::load(&path);
        assert_eq!(restarted.markdown.as_ref().unwrap().mode, external);
        assert!(restarted.pdf.is_none());
        assert_eq!(
            answer(&path, &mut restarted, &mut pending(), format, None),
            Ok(false)
        );
        assert_eq!(
            answer(&path, &mut restarted, &mut md, format, Some(OpenMode::Edit)),
            Ok(false)
        );
        assert_eq!(preferences::load(&path), prefs);
        #[cfg(target_os = "macos")]
        assert_eq!(
            serde_json::to_value(ModeInfo::from(&prefs.markdown)).unwrap(),
            serde_json::json!({"mode":"external","name":"阅读器"})
        );
    }

    #[test]
    fn failed_preferences_save_keeps_previous_state_and_allows_retry() {
        let dir = tempfile::tempdir().unwrap();
        let mut prefs = preferences::OpenPreferences::default();
        let mut slot = pending();
        assert!(answer(
            dir.path(),
            &mut prefs,
            &mut slot,
            DocumentFormat::Markdown,
            None
        )
        .is_err());
        assert!(slot.prompt && !slot.claimed);
        assert_eq!(prefs.markdown, None);
    }
}
