//! Native application selection for preview actions and system opens.
//! Neither file paths nor application paths are accepted from the WebView.
use super::{allowed, document, shell, Result, DENIED};
use crate::file_service::DocumentFormat;
use crate::open_route::SavedApp;
use crate::shell::{owns_preview, ShellInner};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::{Manager, WebviewWindow};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    id: String,
    name: String,
    is_default: bool,
}

struct Application {
    bundle: String,
    name: String,
    path: PathBuf,
    is_default: bool,
}

impl Application {
    // Recompute against LaunchServices for each open. An ID from another
    // document, a moved installation or a changed default cannot be replayed.
    fn id(&self, file_id: &str) -> String {
        let mut hash = Sha256::new();
        hash.update(file_id);
        hash.update([0, self.is_default as u8]);
        hash.update(&self.bundle);
        hash.update([0]);
        hash.update(self.path.as_os_str().as_encoded_bytes());
        format!("{:x}", hash.finalize())
    }

    fn saved(&self) -> SavedApp {
        SavedApp {
            bundle: self.bundle.clone(),
            installation: format!(
                "{:x}",
                Sha256::digest(self.path.as_os_str().as_encoded_bytes())
            ),
            name: self.name.clone(),
        }
    }

    fn public(self, file_id: &str) -> AppInfo {
        AppInfo {
            id: self.id(file_id),
            name: self.name,
            is_default: self.is_default,
        }
    }
}

fn checked_path(path: &Path) -> Result<PathBuf> {
    let real = path.canonicalize().map_err(|_| DENIED)?;
    if !allowed(path)
        || !real.is_file()
        || DocumentFormat::from_path(path) != DocumentFormat::from_path(&real)
    {
        return Err(DENIED);
    }
    Ok(real)
}

pub(super) fn verify_owner(
    inner: &ShellInner,
    label: &str,
    file_id: &str,
    real: &Path,
) -> Result<()> {
    if !owns_preview(&inner.slots, label, file_id)
        || inner.handoffs.iter().any(|wait| wait.label == label)
        || inner.book.preview_label(real.to_str().ok_or(DENIED)?) != Some(label)
    {
        return Err(DENIED);
    }
    Ok(())
}

pub(super) fn current(window: &WebviewWindow, file_id: &str) -> Result<PathBuf> {
    let real = checked_path(&document(window, file_id)?)?;
    let state = shell(window.app_handle());
    verify_owner(&state.inner.lock().unwrap(), window.label(), file_id, &real)?;
    Ok(real)
}

pub(super) fn list(window: &WebviewWindow, file_id: &str) -> Result<Vec<AppInfo>> {
    let path = current(window, file_id)?;
    let apps = platform::installed(&path)?;
    Ok(apps.into_iter().map(|app| app.public(file_id)).collect())
}

fn resolve(apps: Vec<Application>, file_id: &str, id: &str) -> Result<Application> {
    apps.into_iter()
        .find(|app| app.id(file_id) == id)
        .ok_or("app unavailable")
}

fn launch(
    expected: &Path,
    active: Result<PathBuf>,
    app: &Application,
    open: impl FnOnce(&Path, &str) -> Result<()>,
) -> Result<()> {
    if active? != expected {
        return Err(DENIED);
    }
    open(expected, app.path.to_str().ok_or(DENIED)?)
}

fn open_path(path: &Path, application: &str) -> Result<()> {
    tauri_plugin_opener::open_path(path, Some(application)).map_err(|_| "open failed")
}

// Unlike the short-lived menu ID, the stored choice identifies a particular
// installation across documents. A renamed display label is harmless.
fn resolve_saved(choice: &SavedApp) -> Result<Application> {
    if choice.bundle.is_empty()
        || choice.bundle.len() > 255
        || choice
            .bundle
            .to_ascii_lowercase()
            .starts_with("app.yworld.")
        || choice.installation.len() != 64
        || !choice.installation.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(DENIED);
    }
    platform::by_bundle(&choice.bundle)
        .into_iter()
        .find(|app| app.bundle == choice.bundle && app.saved().installation == choice.installation)
        .ok_or("app unavailable")
}

pub(in crate::shell) fn pick_saved(window: &WebviewWindow) -> Result<Option<SavedApp>> {
    let Some(app) = platform::pick(window)? else {
        return Ok(None);
    };
    let choice = app.saved();
    resolve_saved(&choice)?;
    Ok(Some(choice))
}

pub(in crate::shell) fn open_saved(
    path: &Path,
    choice: &SavedApp,
    still_current: impl FnOnce(&Path) -> bool,
) -> Result<()> {
    let app = resolve_saved(choice)?;
    let real = checked_path(path)?;
    if !still_current(&real) {
        return Err(DENIED);
    }
    open_path(&real, app.path.to_str().ok_or(DENIED)?)
}

pub(super) fn open_with(window: &WebviewWindow, file_id: &str, app_id: &str) -> Result<()> {
    let path = current(window, file_id)?;
    let app = resolve(platform::installed(&path)?, file_id, app_id)?;
    launch(&path, current(window, file_id), &app, open_path)
}

pub(super) fn choose(window: &WebviewWindow, file_id: &str) -> Result<bool> {
    let path = current(window, file_id)?;
    // Never hold the shell or session mutex while a native panel is open.
    let Some(app) = platform::pick(window)? else {
        return Ok(false);
    };
    launch(&path, current(window, file_id), &app, open_path)?;
    Ok(true)
}

#[cfg(target_os = "macos")]
mod platform {
    use super::*;
    use objc2::rc::autoreleasepool;
    use objc2_app_kit::NSWorkspace;
    use objc2_foundation::{NSBundle, NSFileManager, NSString, NSURL};
    use tauri_plugin_dialog::DialogExt;

    fn application(url: &NSURL, is_default: bool) -> Option<Application> {
        let path = url.to_file_path()?.canonicalize().ok()?;
        if path.extension()? != "app" || !path.is_dir() {
            return None;
        }
        let bundle = NSBundle::bundleWithURL(url)?;
        let id = bundle.bundleIdentifier()?.to_string();
        let executable = bundle
            .executableURL()?
            .to_file_path()?
            .canonicalize()
            .ok()?;
        if id.is_empty()
            || id.to_ascii_lowercase().starts_with("app.yworld.")
            || NSBundle::mainBundle()
                .bundleIdentifier()
                .is_some_and(|own| own.to_string() == id)
            || executable.file_name()? == "yworld-desktop"
            || !executable.starts_with(path.join("Contents/MacOS"))
            || !executable.is_file()
            || !NSFileManager::defaultManager().isExecutableFileAtPath(&*bundle.executablePath()?)
        {
            return None;
        }
        let display = NSFileManager::defaultManager()
            .displayNameAtPath(&bundle.bundlePath())
            .to_string();
        let name = display.strip_suffix(".app").unwrap_or(&display).to_string();
        Some(Application {
            path,
            name,
            bundle: id,
            is_default,
        })
    }

    pub(super) fn by_bundle(bundle: &str) -> Vec<Application> {
        autoreleasepool(|_| {
            NSWorkspace::sharedWorkspace()
                .URLsForApplicationsWithBundleIdentifier(&NSString::from_str(bundle))
                .iter()
                .filter_map(|url| application(&url, false))
                .collect()
        })
    }

    pub(super) fn installed(path: &Path) -> Result<Vec<Application>> {
        autoreleasepool(|_| {
            let url = NSURL::from_file_path(path).ok_or(DENIED)?;
            let ws = NSWorkspace::sharedWorkspace();
            let mut apps = Vec::new();
            if let Some(app) = ws
                .URLForApplicationToOpenURL(&url)
                .and_then(|url| application(&url, true))
            {
                apps.push(app);
            }
            for url in ws.URLsForApplicationsToOpenURL(&url).iter() {
                if let Some(app) = application(&url, false) {
                    if !apps.iter().any(|existing| existing.bundle == app.bundle) {
                        apps.push(app);
                    }
                }
            }
            apps.sort_by(|a, b| {
                b.is_default
                    .cmp(&a.is_default)
                    .then_with(|| a.name.cmp(&b.name))
            });
            Ok(apps)
        })
    }

    pub(super) fn pick(window: &WebviewWindow) -> Result<Option<Application>> {
        let choice = window
            .dialog()
            .file()
            .set_parent(window)
            .set_title("选择其他应用")
            .set_directory("/Applications")
            .set_can_create_directories(false)
            .add_filter("应用程序", &["app"])
            .blocking_pick_file();
        selected(
            choice
                .map(|file| file.into_path())
                .transpose()
                .map_err(|_| DENIED)?,
        )
    }

    fn selected(choice: Option<PathBuf>) -> Result<Option<Application>> {
        let Some(path) = choice else { return Ok(None) };
        autoreleasepool(|_| {
            let url = NSURL::from_directory_path(&path).ok_or(DENIED)?;
            application(&url, false).map(Some).ok_or("invalid app")
        })
    }

    #[test]
    fn picker_cancel_and_non_app_are_not_launchable() {
        assert!(selected(None).unwrap().is_none());
        let directory = tempfile::tempdir().unwrap();
        let fake = directory.path().join("无效 应用.app");
        std::fs::create_dir(&fake).unwrap();
        assert!(selected(Some(fake)).is_err());
        assert!(selected(Some(directory.path().into())).is_err());
    }

    #[test]
    #[ignore = "checks installed macOS applications without launching them"]
    fn system_catalog_roundtrip_picker() {
        for app in ["TextEdit", "Preview"] {
            let path = PathBuf::from(format!("/System/Applications/{app}.app"));
            let picked = selected(Some(path.clone())).unwrap().unwrap();
            assert_eq!(picked.path, path.canonicalize().unwrap());
            assert!(!picked.is_default);
            let mut saved = picked.saved();
            let serialized = serde_json::to_string(&saved).unwrap();
            assert!(!serialized.contains("/System/"));
            saved.name = "Another locale".into();
            assert_eq!(resolve_saved(&saved).unwrap().path, picked.path);
            saved.installation = "0".repeat(64);
            assert!(resolve_saved(&saved).is_err());
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod platform {
    use super::*;
    pub(super) fn by_bundle(_: &str) -> Vec<Application> {
        Vec::new()
    }
    pub(super) fn installed(_: &Path) -> Result<Vec<Application>> {
        Ok(Vec::new())
    }
    pub(super) fn pick(_: &WebviewWindow) -> Result<Option<Application>> {
        Err(DENIED)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shell::HandshakeSlot;
    use std::fs;

    fn example() -> Application {
        Application {
            path: "/Applications/测试 App.app".into(),
            name: "测试 App".into(),
            bundle: "org.example.reader".into(),
            is_default: true,
        }
    }

    #[test]
    fn invalid_and_recursive_preferences_never_reach_the_opener() {
        let mut choice = example().saved();
        for bundle in ["app.yworld.desktop", "APP.YWORLD.preview2e", ""] {
            choice.bundle = bundle.into();
            assert!(open_saved(Path::new("/tmp/test.md"), &choice, |_| panic!(
                "invalid app"
            ))
            .is_err());
        }
        choice.bundle = "org.example.reader".into();
        choice.installation = "/Applications/Test.app".into();
        assert!(resolve_saved(&choice).is_err());
    }

    #[test]
    fn ids_require_the_same_document_bundle_installation_and_default_status() {
        let info = example().public("one");
        let serialized = serde_json::to_value(&info).unwrap();
        assert_eq!(serialized.as_object().unwrap().len(), 3);
        assert_eq!(serialized["name"], "测试 App");
        assert_eq!(serialized["isDefault"], true);
        assert_eq!(info.id.len(), 64);
        assert!(info.id.chars().all(|c| c.is_ascii_hexdigit()));
        assert!(resolve(vec![example()], "one", &info.id).is_ok());
        assert!(resolve(vec![], "one", &info.id).is_err());
        assert!(resolve(vec![example()], "other", &info.id).is_err());
        for id in [
            "",
            "default",
            "org.example.reader",
            "/Applications/测试 App.app",
        ] {
            assert!(resolve(vec![example()], "one", id).is_err());
        }
        for app in [
            Application {
                path: "/other.app".into(),
                ..example()
            },
            Application {
                bundle: "org.example.other".into(),
                ..example()
            },
            Application {
                is_default: false,
                ..example()
            },
        ] {
            assert!(resolve(vec![app], "one", &info.id).is_err());
        }
    }

    #[test]
    fn delivery_path_and_window_must_still_match_after_the_picker() {
        let mut inner = ShellInner::default();
        let path = Path::new("/tmp/中文 空格.md");
        inner
            .book
            .register("pv1", Some(path.to_str().unwrap().into()));
        let slot = HandshakeSlot {
            file_id: Some("one".into()),
            ready: true,
            ..Default::default()
        };
        inner.slots.insert("pv1".into(), slot);
        assert!(verify_owner(&inner, "pv1", "one", path).is_err());
        inner.slots.get_mut("pv1").unwrap().delivered = true;
        assert!(verify_owner(&inner, "pv1", "one", path).is_ok());
        for label in ["main", "pv2", "pe1"] {
            assert!(verify_owner(&inner, label, "one", path).is_err());
        }
        assert!(verify_owner(&inner, "pv1", "other", path).is_err());
        assert!(verify_owner(&inner, "pv1", "one", Path::new("/tmp/other.md")).is_err());
        inner.slots.get_mut("pv1").unwrap().file_id = Some("new".into());
        assert!(verify_owner(&inner, "pv1", "one", path).is_err());
        inner.book.forget("pv1");
        assert!(verify_owner(&inner, "pv1", "new", path).is_err());
    }

    #[test]
    fn missing_unsupported_and_redirected_documents_are_rejected() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["sample.md", "空 格.markdown", "sample.PDF"] {
            let path = dir.path().join(name);
            assert!(checked_path(&path).is_err());
            fs::write(&path, b"").unwrap();
            assert_eq!(checked_path(&path).unwrap(), path.canonicalize().unwrap());
        }
        let script = dir.path().join("file.sh");
        fs::write(&script, b"").unwrap();
        assert!(checked_path(&script).is_err());
        let folder = dir.path().join("folder.pdf");
        fs::create_dir(&folder).unwrap();
        assert!(checked_path(&folder).is_err());
        #[cfg(unix)]
        {
            let link = dir.path().join("link.md");
            std::os::unix::fs::symlink(script, &link).unwrap();
            assert!(checked_path(&link).is_err());
        }
    }

    #[test]
    fn launch_keeps_arguments_separate_and_propagates_failure() {
        let path = Path::new("/tmp/中文 空格 & sample.md");
        for stale in [Err(DENIED), Ok(PathBuf::from("/tmp/other.pdf"))] {
            assert!(launch(path, stale, &example(), |_, _| panic!("stale launch")).is_err());
        }
        for expected in [Ok(()), Err("open failed")] {
            let result = launch(path, Ok(path.into()), &example(), |doc, app| {
                assert_eq!(doc, path);
                assert_eq!(app, "/Applications/测试 App.app");
                expected
            });
            assert_eq!(result, expected);
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "needs access to macOS LaunchServices outside the sandbox"]
    fn system_catalog_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        for suffix in ["md", "markdown", "pdf"] {
            let path = dir.path().join(format!("中文 空格.{suffix}"));
            fs::write(&path, b"").unwrap();
            let apps = platform::installed(&path).unwrap();
            assert!(!apps.is_empty());
            assert!(apps.iter().filter(|a| a.is_default).count() <= 1);
            assert!(apps
                .iter()
                .all(|a| !a.name.is_empty() && !a.bundle.starts_with("app.yworld.")));
            let id = apps[0].id("file");
            assert!(resolve(platform::installed(&path).unwrap(), "file", &id).is_ok());
            eprintln!("catalog {suffix} compatible={} roundtrip=ok", apps.len());
        }
    }
}
