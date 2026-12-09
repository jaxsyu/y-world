//! Release builds: running Dock tiles ignore the system squircle mask; quit/pinned tiles
//! read the app bundle icon, which does not preserve transparent corners in `icon.icns`.
//! We set the runtime Dock image and persist the same PNG onto the `.app` via NSWorkspace.

use std::path::PathBuf;

use objc2::rc::Retained;
use objc2::{AllocAnyThread, MainThreadMarker};
use objc2_app_kit::{NSApplication, NSImage, NSWorkspace, NSWorkspaceIconCreationOptions};
use objc2_foundation::{NSData, NSString};

const ICON: &[u8] = include_bytes!("../icons/dock-icon.png");

fn load_dock_image() -> Option<Retained<NSImage>> {
    let data = NSData::with_bytes(ICON);
    NSImage::initWithData(NSImage::alloc(), &data)
}

fn bundle_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let macos_dir = exe.parent()?;
    let contents = macos_dir.parent()?;
    let app = contents.parent()?;
    if app.extension().is_some_and(|e| e == "app") {
        Some(app.to_path_buf())
    } else {
        None
    }
}

fn persist_on_bundle_file(image: &NSImage) {
    let Some(bundle) = bundle_path() else {
        return;
    };
    let Some(path_str) = bundle.to_str() else {
        return;
    };
    let workspace = NSWorkspace::sharedWorkspace();
    let ns_path = NSString::from_str(path_str);
    let ok = workspace.setIcon_forFile_options(Some(image), &ns_path, NSWorkspaceIconCreationOptions(0));
    if !ok {
        log::warn!("NSWorkspace.setIcon for app bundle failed (Dock may show a square tile when quit)");
    }
}

pub fn apply() {
    // SAFETY: Tauri invokes on the main thread.
    let mtm = unsafe { MainThreadMarker::new_unchecked() };
    let Some(image) = load_dock_image() else {
        return;
    };

    let app = NSApplication::sharedApplication(mtm);
    unsafe { app.setApplicationIconImage(Some(&image)) };

    persist_on_bundle_file(&image);
}