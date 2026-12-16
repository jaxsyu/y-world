//! Startup timings. Recording is off unless `YWORLD_PERF=1`.
//! Lines contain phase names and milliseconds only.

use std::io::Write;
use std::sync::OnceLock;
use std::time::Instant;

static START: OnceLock<Instant> = OnceLock::new();

pub fn process_start() {
    let _ = START.set(Instant::now());
}

pub fn enabled() -> bool {
    std::env::var("YWORLD_PERF").ok().as_deref() == Some("1")
}

pub fn elapsed_ms() -> u128 {
    START.get().map(|start| start.elapsed().as_millis()).unwrap_or(0)
}

pub fn record(phase: &str) {
    if !enabled() || !valid_phase(phase) {
        return;
    }
    write_line(&format!("origin=rust phase={phase} ms={}", elapsed_ms()));
}

pub fn record_frontend(phase: &str, nav_ms: u64) {
    if !enabled() || !valid_phase(phase) {
        return;
    }
    write_line(&format!(
        "origin=frontend phase={phase} nav_ms={nav_ms} rust_ms={}",
        elapsed_ms()
    ));
}

fn valid_phase(phase: &str) -> bool {
    !phase.is_empty()
        && phase.len() <= 40
        && phase
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn write_line(line: &str) {
    let Some(path) = std::env::var_os("YWORLD_PERF_LOG") else {
        eprintln!("yworld_perf {line}");
        return;
    };
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        let _ = writeln!(file, "{line}");
    }
}
