fn main() {
    // These files are embedded in the launcher; malformed manifests must never ship.
    for entry in std::fs::read_dir("resources").expect("Bundled resources") {
        let path = entry.expect("Resource entry").path();
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            println!("cargo:rerun-if-changed={}", path.display());
            let bytes = std::fs::read(&path).expect("Read bundled JSON");
            serde_json::from_slice::<serde_json::Value>(&bytes)
                .unwrap_or_else(|e| panic!("Invalid bundled JSON {}: {e}", path.display()));
        }
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/window_blur.m");
        cc::Build::new().file("src/window_blur.m").compile("window_blur");
        println!("cargo:rustc-link-lib=framework=CoreGraphics");
    }
    tauri_build::build()
}
