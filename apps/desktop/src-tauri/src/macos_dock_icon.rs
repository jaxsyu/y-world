//! The running tile uses the masked PNG. Finder and the idle Dock use the
//! multi-resolution bundle icon, with a narrow workaround for Ventura.

use std::path::Path;
use std::sync::Once;

fn missing(path: &Path) -> bool {
    // A broken symlink or an inspection error must not authorize a write.
    matches!(path.symlink_metadata(), Err(e) if e.kind() == std::io::ErrorKind::NotFound)
}

fn ventura_target(exe: &Path) -> Option<&Path> {
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    let bundle = contents.parent()?;
    if !macos.ends_with("MacOS")
        || !contents.ends_with("Contents")
        || bundle.extension()? != "app"
        || !contents.join("Info.plist").is_file()
        || !missing(&contents.join("_CodeSignature"))
        // NSWorkspace stores the Finder custom icon in this resource fork.
        // Preserve both our old workaround and user-supplied custom icons.
        || !missing(&bundle.join("Icon\r"))
    {
        return None;
    }
    let meta = bundle.symlink_metadata().ok()?;
    (meta.is_dir() && !meta.permissions().readonly()).then_some(bundle)
}

fn initialize<T>(
    once: &Once,
    ventura: bool,
    set_running: impl FnOnce() -> Option<T>,
    persist: impl FnOnce(T),
) {
    once.call_once(|| {
        if let Some(image) = set_running().filter(|_| ventura) {
            persist(image);
        }
    });
}

#[cfg(not(debug_assertions))]
pub fn apply() {
    use objc2::{available, AllocAnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage, NSWorkspace, NSWorkspaceIconCreationOptions};
    use objc2_foundation::{NSData, NSFileManager, NSString};

    static ONCE: Once = Once::new();
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let ventura = available!(macos = 13.0) && !available!(macos = 14.0);
    initialize(
        &ONCE,
        ventura,
        || {
            let data = NSData::with_bytes(include_bytes!("../icons/dock-icon.png"));
            let icon = NSImage::initWithData(NSImage::alloc(), &data)?;
            let app = NSApplication::sharedApplication(mtm);
            unsafe { app.setApplicationIconImage(Some(&icon)) };
            Some(icon)
        },
        |image| {
            let Ok(exe) = std::env::current_exe() else {
                return;
            };
            let Some(path) = ventura_target(&exe).and_then(Path::to_str) else {
                return;
            };
            let path = NSString::from_str(path);
            if NSFileManager::defaultManager().isWritableFileAtPath(&path)
                && !NSWorkspace::sharedWorkspace().setIcon_forFile_options(
                    Some(&image),
                    &path,
                    NSWorkspaceIconCreationOptions(0),
                )
            {
                log::warn!("Could not set Ventura's idle Dock icon");
            }
        },
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::{symlink, PermissionsExt};

    #[test]
    fn ready_and_resume_share_one_attempt_even_if_image_load_fails() {
        for (ventura, loaded, expected) in [(false, true, 0), (true, true, 1), (true, false, 0)] {
            let once = Once::new();
            let (mut loads, mut writes) = (0, 0);
            for _ in 0..3 {
                initialize(
                    &once,
                    ventura,
                    || {
                        loads += 1;
                        loaded.then_some(())
                    },
                    |_| writes += 1,
                );
            }
            assert_eq!((loads, writes), (1, expected));
        }
    }

    #[test]
    fn only_an_unmodified_writable_ventura_bundle_is_eligible() {
        let tmp = tempfile::tempdir().unwrap();
        let app = tmp.path().join("Demo.app");
        let contents = app.join("Contents");
        let exe = contents.join("MacOS/Demo");
        fs::create_dir_all(exe.parent().unwrap()).unwrap();
        fs::write(&exe, []).unwrap();
        assert_eq!(ventura_target(&exe), None);
        fs::write(contents.join("Info.plist"), []).unwrap();
        assert_eq!(ventura_target(&exe), Some(app.as_path()));
        assert_eq!(ventura_target(&contents.join("Helpers/Demo")), None);

        fs::set_permissions(&app, fs::Permissions::from_mode(0o555)).unwrap();
        assert_eq!(ventura_target(&exe), None);
        fs::set_permissions(&app, fs::Permissions::from_mode(0o755)).unwrap();

        let signature = contents.join("_CodeSignature");
        fs::create_dir(&signature).unwrap();
        assert_eq!(ventura_target(&exe), None);
        fs::remove_dir(signature).unwrap();

        let icon = app.join("Icon\r");
        fs::write(&icon, []).unwrap();
        assert_eq!(ventura_target(&exe), None);
        fs::remove_file(&icon).unwrap();
        symlink("missing", icon).unwrap();
        assert_eq!(ventura_target(&exe), None);
    }
}
