// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    yworld_desktop_lib::perf::process_start();
    if std::env::var("YWORLD_PREVIEW_SPIKE").ok().as_deref() == Some("1") {
        yworld_desktop_lib::run_preview_spike();
    } else {
        yworld_desktop_lib::run();
    }
}
