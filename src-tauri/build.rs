fn main() {
    println!("cargo:rerun-if-changed=resources");
    let mut bundled = Vec::new();
    // These files are embedded in the launcher; malformed manifests must never ship.
    for entry in std::fs::read_dir("resources").expect("Bundled resources") {
        let path = entry.expect("Resource entry").path();
        if path.extension().and_then(|s| s.to_str()) == Some("jar") {
            bundled.push(path.file_name().unwrap().to_string_lossy().into_owned());
        }
        if path.extension().and_then(|s| s.to_str()) == Some("json") {
            println!("cargo:rerun-if-changed={}", path.display());
            let bytes = std::fs::read(&path).expect("Read bundled JSON");
            serde_json::from_slice::<serde_json::Value>(&bytes)
                .unwrap_or_else(|e| panic!("Invalid bundled JSON {}: {e}", path.display()));
        }
    }
    bundled.sort();
    println!("cargo:rustc-env=UNBOX_BUNDLED_JARS={}", bundled.join("|"));
    tauri_build::build()
}
