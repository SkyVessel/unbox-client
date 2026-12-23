use crate::{launcher::phase, Runtime};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};

fn properties_match(output: &str, major: u32, arch: &str) -> bool {
    let property = |key| {
        output
            .lines()
            .filter_map(|line| line.trim().split_once(" = "))
            .find_map(|(k, v)| (k == key).then_some(v))
    };
    let version = property("java.specification.version").unwrap_or("");
    let cpu = property("os.arch").unwrap_or("");
    version.strip_prefix("1.").unwrap_or(version).parse::<u32>() == Ok(major)
        && (cpu == arch || matches!((cpu, arch), ("amd64", "x86_64") | ("arm64", "aarch64")))
}

fn usable(path: &Path, major: u32) -> bool {
    crate::process::command(path)
        .args(["-XshowSettings:properties", "-version"])
        .output()
        .is_ok_and(|out| {
            out.status.success()
                && properties_match(
                    &String::from_utf8_lossy(&out.stderr),
                    major,
                    std::env::consts::ARCH,
                )
        })
}

fn executable() -> &'static str {
    if cfg!(windows) {
        "bin/java.exe"
    } else {
        "bin/java"
    }
}

fn candidates(major: u32) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    #[cfg(target_os = "macos")]
    if let Ok(out) = crate::process::command("/usr/libexec/java_home")
        .args(["-v", &major.to_string()])
        .output()
    {
        if out.status.success() {
            paths.push(
                PathBuf::from(String::from_utf8_lossy(&out.stdout).trim()).join(executable()),
            );
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = major;
    if let Some(home) = std::env::var_os("JAVA_HOME") {
        paths.push(PathBuf::from(home).join(executable()));
    }
    paths.push(PathBuf::from("java"));
    #[cfg(windows)]
    if let Some(root) = std::env::var_os("ProgramFiles") {
        for vendor in ["Eclipse Adoptium", "Java", "Microsoft", "Zulu"] {
            if let Ok(dirs) = fs::read_dir(Path::new(&root).join(vendor)) {
                paths.extend(
                    dirs.flatten()
                        .map(|d| d.path().join(executable()))
                        .filter(|p| p.is_file()),
                );
            }
        }
    }
    paths
}

fn find_java(root: &Path, depth: u8) -> Option<PathBuf> {
    if depth == 0 {
        return None;
    }
    let path = root.join(executable());
    if path.is_file() {
        return Some(path);
    }
    fs::read_dir(root)
        .ok()?
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .find_map(|e| find_java(&e.path(), depth - 1))
}

fn package(major: u32) -> Result<Value, String> {
    let read = |s: &str| serde_json::from_str::<Value>(s).map_err(|e| e.to_string());
    let platform = match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "mac-aarch64",
        ("windows", "x86_64") => "windows-x64",
        ("linux", "x86_64") => "linux-x64",
        _ => "",
    };
    let entry = match major {
        8 if platform == "mac-aarch64" => {
            read(include_str!("../resources/unpvp-apple-silicon.json"))?["java"].clone()
        }
        8 if std::env::consts::ARCH == "x86_64" => {
            let os = if cfg!(target_os = "macos") {
                "mac"
            } else {
                std::env::consts::OS
            };
            read(include_str!("../resources/unpvp-runtime.json"))?["java"][os].clone()
        }
        17 | 21 | 25 => {
            let data = match major {
                17 => include_str!("../resources/beta-java17.json"),
                21 => include_str!("../resources/beta-java21.json"),
                _ => include_str!("../resources/beta-java25.json"),
            };
            read(data)?[platform].clone()
        }
        _ => Value::Null,
    };
    if entry.is_null() {
        return Err(format!(
            "Install a native Java {major} runtime for this platform, then retry."
        ));
    }
    Ok(entry)
}

pub async fn resolve(
    rt: &Runtime,
    client: &reqwest::Client,
    major: u32,
) -> Result<PathBuf, String> {
    resolve_from(rt, client, major, candidates(major)).await
}

async fn resolve_from(
    rt: &Runtime,
    client: &reqwest::Client,
    major: u32,
    paths: Vec<PathBuf>,
) -> Result<PathBuf, String> {
    phase(rt, &format!("Checking Java {major}"), 2);
    if let Some(path) = paths.into_iter().find(|p| usable(p, major)) {
        return Ok(path);
    }
    let entry = package(major)?;
    let runtime = rt.root.join("runtime");
    // Preserve previously downloaded runtimes for both legacy launch paths.
    let shared = if major == 8 {
        runtime.join("unpvp")
    } else {
        runtime.join("beta-java")
    };
    let name = entry["directory"].as_str().unwrap_or("java8");
    if major == 8 {
        if let Some(p) = find_java(&runtime.join(name), 6).filter(|p| usable(p, major)) {
            return Ok(p);
        }
    }
    let home = shared.join(name);
    if let Some(p) = find_java(&home, 6).filter(|p| usable(p, major)) {
        return Ok(p);
    }
    phase(rt, &format!("Installing Java {major}"), 2);
    install(client, &shared, &home, &entry, major)
        .await
        .map_err(|e| format!("Could not install Java {major}: {e}"))
}

async fn install(
    client: &reqwest::Client,
    shared: &Path,
    home: &Path,
    entry: &Value,
    major: u32,
) -> Result<PathBuf, String> {
    let field = |k: &str| {
        entry[k]
            .as_str()
            .ok_or_else(|| format!("Missing runtime field {k}"))
    };
    fs::create_dir_all(shared).map_err(|e| e.to_string())?;
    let stage = tempfile::tempdir_in(shared).map_err(|e| e.to_string())?;
    let archive = shared.join(field("name")?);
    let checksum = field("sha256")?;
    if !fs::read(&archive).is_ok_and(|b| format!("{:x}", Sha256::digest(b)) == checksum) {
        let mut response = client
            .get(field("url")?)
            .timeout(Duration::from_secs(900))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        let mut download = tempfile::NamedTempFile::new_in(shared).map_err(|e| e.to_string())?;
        let mut hash = Sha256::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| e.to_string())? {
            hash.update(&chunk);
            download.write_all(&chunk).map_err(|e| e.to_string())?;
        }
        if format!("{:x}", hash.finalize()) != checksum {
            return Err("Java download checksum mismatch".into());
        }
        download.persist(&archive).map_err(|e| e.to_string())?;
    }
    let extracted = stage.path().join("extracted");
    fs::create_dir(&extracted).map_err(|e| e.to_string())?;
    if cfg!(windows) {
        crate::unpvp::unzip(&archive, &extracted, false)?;
    } else {
        let status = crate::process::async_command("tar")
            .arg("-xzf")
            .arg(&archive)
            .arg("-C")
            .arg(&extracted)
            .status()
            .await
            .map_err(|e| e.to_string())?;
        if !status.success() {
            return Err("Java runtime extraction failed".into());
        }
    }
    let java = find_java(&extracted, 6)
        .filter(|p| usable(p, major))
        .ok_or("Downloaded Java could not run on this machine")?;
    let relative = java.strip_prefix(&extracted).map_err(|e| e.to_string())?;
    if home.exists() {
        if let Some(p) = find_java(home, 6).filter(|p| usable(p, major)) {
            return Ok(p);
        }
        fs::rename(home, stage.path().join("broken")).map_err(|e| e.to_string())?;
    }
    fs::rename(&extracted, home).map_err(|e| e.to_string())?;
    Ok(home.join(relative))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn requires_exact_major_and_native_architecture() {
        let windows = "    java.specification.version = 1.8\r\n    os.arch = amd64\r\n";
        assert!(properties_match(windows, 8, "x86_64"));
        assert!(!properties_match(windows, 17, "x86_64"));
        assert!(!properties_match(windows, 8, "aarch64"));
        assert!(properties_match(
            "os.arch = aarch64\njava.specification.version = 25",
            25,
            "aarch64"
        ));
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    #[test]
    fn linux_packages_match_releases() {
        for major in [17, 21, 25] {
            let entry = package(major).unwrap();
            let name = entry["name"].as_str().unwrap();
            assert!(name.starts_with(&format!("OpenJDK{major}U-jre_x64_linux_hotspot_")));
            assert!(name.ends_with(".tar.gz"));
            assert_eq!(entry["directory"], format!("java{major}-linux-x64"));
            let tag = entry["release"].as_str().unwrap().replace('+', "%2B");
            assert_eq!(
                entry["url"],
                format!(
                "https://github.com/adoptium/temurin{major}-binaries/releases/download/{tag}/{name}"
            )
            );
            let hash = entry["sha256"].as_str().unwrap();
            assert!(hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()));
        }
        assert!(!properties_match(
            "os.arch = aarch64\njava.specification.version = 25",
            25,
            "x86_64"
        ));
    }

    #[tokio::test]
    #[ignore = "downloads the signed-release Java archive on an empty profile runtime"]
    async fn first_launch_downloads_then_reuses_java_offline() {
        verify_install(25).await;
    }

    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    #[tokio::test]
    #[ignore = "downloads the official Linux JRE archives"]
    async fn linux_legacy_install_and_repair() {
        for major in [17, 21] {
            verify_install(major).await;
        }
    }

    async fn verify_install(major: u32) {
        let tmp = tempfile::tempdir().unwrap();
        let rt = Runtime {
            root: tmp.path().into(),
            resources: PathBuf::new(),
            job: Default::default(),
            auth: Default::default(),
            social: Default::default(),
        };
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let java = resolve_from(&rt, &client, major, vec![]).await.unwrap();
        assert!(usable(&java, major));
        let offline = reqwest::Client::builder()
            .proxy(reqwest::Proxy::all("http://127.0.0.1:1").unwrap())
            .build()
            .unwrap();
        assert_eq!(
            resolve_from(&rt, &offline, major, vec![]).await.unwrap(),
            java
        );
        #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
        {
            let entry = package(major).unwrap();
            let archive = rt
                .root
                .join("runtime/beta-java")
                .join(entry["name"].as_str().unwrap());
            fs::remove_file(&java).unwrap();
            // A verified archive repairs a broken installation without the network.
            assert_eq!(
                resolve_from(&rt, &offline, major, vec![]).await.unwrap(),
                java
            );
            assert!(usable(&java, major));
            fs::remove_file(&java).unwrap();
            fs::write(&archive, b"truncated").unwrap();
            assert!(resolve_from(&rt, &offline, major, vec![]).await.is_err());
            assert!(!java.exists());
            assert_eq!(
                resolve_from(&rt, &client, major, vec![]).await.unwrap(),
                java
            );
            assert!(usable(&java, major));
        }
    }
}
