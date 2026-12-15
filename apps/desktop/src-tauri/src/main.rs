// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    yworld_desktop_lib::perf::process_start();
    yworld_desktop_lib::run()
}
