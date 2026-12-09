fn main() {
    println!("cargo:rerun-if-changed=icons/dock-icon.png");
    println!("cargo:rerun-if-changed=icons/icon.icns");
    tauri_build::build()
}
