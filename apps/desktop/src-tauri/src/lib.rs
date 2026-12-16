mod commands;
mod file_service;
#[cfg(all(target_os = "macos", any(not(debug_assertions), test)))]
mod macos_dock_icon;
mod open_route;
pub mod perf;
mod preferences;
mod preview_asset;
mod preview_spike;
mod recents;
mod recovery;
mod shell;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use tauri::webview::PageLoadEvent;
use tauri::{DragDropEvent, Emitter, Manager, RunEvent, WebviewEvent, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    run_app(false);
}

pub fn run_preview_spike() {
    run_app(true);
}

fn run_app(spike: bool) {
    let context = tauri::generate_context!();
    if spike {
        preview_spike::run(context);
        return;
    }
    shell::prime_launch_paths(
        commands::collect_launch_file_paths()
            .into_iter()
            .map(PathBuf::from)
            .collect(),
    );
    let assets = Arc::new(Mutex::new(preview_asset::AssetGate::default()));
    let protocol_assets = assets.clone();
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("ywasset", move |ctx, request| {
            let decision = protocol_assets
                .lock()
                .unwrap()
                .decide(ctx.webview_label(), request.uri().path());
            let line = format!(
                "asset label={} token_ok={} status={}",
                ctx.webview_label(),
                u8::from(decision.token_ok),
                decision.status
            );
            if !line.chars().any(|c| c == '/' || c == '\\') {
                eprintln!("yworld_preview {line}");
                if let Some(path) = std::env::var_os("YWORLD_PREVIEW_LOG") {
                    if let Ok(mut file) = std::fs::OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(path)
                    {
                        use std::io::Write;
                        let _ = writeln!(file, "{line}");
                    }
                }
            }
            preview_asset::response(&decision)
        });
    if perf::enabled() {
        builder = builder.on_page_load(|_webview, payload| match payload.event() {
            PageLoadEvent::Started => perf::record("webview_started"),
            PageLoadEvent::Finished => perf::record("webview_finished"),
        });
    }
    builder
        .setup(move |app| {
            perf::record("setup_start");
            let state = commands::init_state(app.handle());
            app.manage(state);
            shell::install(app.handle(), assets);
            perf::record("setup_end");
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
            commands::list_recents,
            commands::forget_recent,
            commands::find_open_session,
            commands::adopt_disk_baseline,
            commands::blank_docx_template,
            commands::take_pending_open_paths,
            commands::close_file_session,
            commands::exit_app,
            commands::write_asset_relative,
            commands::resolve_markdown_asset,
            commands::pick_save_path,
            commands::write_bytes_to_path,
            commands::perf_record,
            shell::reader::preview_navigate,
            shell::reader::preview_refresh,
            shell::reader::preview_list_apps,
            shell::reader::preview_open_with,
            shell::reader::preview_choose_app,
            shell::reader::preview_external,
            shell::reader::preview_image,
            shell::reader::preview_prompt,
            #[cfg(target_os = "macos")]
            shell::macos::system_defaults,
            #[cfg(target_os = "macos")]
            shell::macos::sync_dock_tabs,
            #[cfg(target_os = "macos")]
            shell::macos::take_dock_actions,
            shell::reader::get_open_preferences,
            shell::preview_ready,
            shell::preview_show,
            shell::preview_signal,
            shell::set_open_preference,
            shell::open_in_editor,
            shell::editor_painted,
            shell::editor_handoff_failed,
            shell::take_editor_handoff,
            shell::reveal_in_finder,
        ])
        .build(context)
        .expect("error while running tauri application")
        .run(|app, event| match event {
            RunEvent::Ready => {
                perf::record("ready");
                #[cfg(all(target_os = "macos", not(debug_assertions)))]
                macos_dock_icon::apply();
                #[cfg(target_os = "macos")]
                shell::macos::start(app);
                #[cfg(not(target_os = "macos"))]
                shell::on_ready(app);
            }
            #[cfg(target_os = "macos")]
            RunEvent::Opened { urls } => {
                let paths = urls
                    .iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .collect::<Vec<_>>();
                shell::on_opened(app, paths);
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen {
                has_visible_windows,
                ..
            } => shell::on_reopen(app, has_visible_windows),
            RunEvent::ExitRequested { code, api, .. } => {
                let window_count = app.webview_windows().len();
                shell::note_exit(code.is_some(), window_count);
                if shell::should_keep_running(code.is_some(), window_count) {
                    api.prevent_exit();
                    if window_count > 0 {
                        let _ = app.emit("app-quit-requested", ());
                    }
                }
            }
            RunEvent::WindowEvent { label, event, .. } => match event {
                WindowEvent::Destroyed => {
                    shell::forget_window(app, &label);
                    shell::note_windows_maybe_empty(app);
                }
                WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. })
                    if label.starts_with("pv") || label.starts_with("pe") =>
                {
                    shell::on_preview_drop(app, &label, paths);
                }
                _ => {}
            },
            RunEvent::WebviewEvent {
                label,
                event: WebviewEvent::DragDrop(DragDropEvent::Drop { paths, .. }),
                ..
            } => {
                if label.starts_with("pv") || label.starts_with("pe") {
                    shell::on_preview_drop(app, &label, paths);
                }
            }
            RunEvent::Resumed => {
                #[cfg(all(target_os = "macos", not(debug_assertions)))]
                macos_dock_icon::apply();
            }
            _ => {}
        });
}
