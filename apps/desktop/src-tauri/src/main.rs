// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    yworld_desktop_lib::perf::process_start();
    let probe = option_env!("YWORLD_OPEN_PROBE") == Some("1")
        || std::env::var("YWORLD_PREVIEW_SPIKE").ok().as_deref() == Some("1");
    if probe {
        yworld_desktop_lib::run_preview_spike();
    } else {
        yworld_desktop_lib::run();
    }
}
