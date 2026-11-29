//! One bounded PNG representation for the launcher and the in-game panel.
use crate::{catalog, content, Runtime};
use base64::{engine::general_purpose::STANDARD, Engine};
use futures_util::{stream, StreamExt};
use image::{ImageFormat, ImageReader, Limits};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::{Cursor, Read},
    path::{Path, PathBuf},
    time::Duration,
};
pub const MAX: usize = 4 * 1024 * 1024;
pub fn png(input: &[u8]) -> Option<Vec<u8>> {
    if input.len() > MAX {
        return None;
    }
    let mut reader = ImageReader::new(Cursor::new(input))
        .with_guessed_format()
        .ok()?;
    let mut limits = Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let img = reader.decode().ok()?;
    if reader_format_is_small_png(input, img.width(), img.height()) {
        return Some(input.to_vec());
    }
    let mut out = Cursor::new(Vec::new());
    img.thumbnail(512, 512)
        .write_to(&mut out, ImageFormat::Png)
        .ok()?;
    Some(out.into_inner())
}
fn reader_format_is_small_png(bytes: &[u8], w: u32, h: u32) -> bool {
    bytes.starts_with(b"\x89PNG\r\n\x1a\n") && w <= 512 && h <= 512 && bytes.len() <= 1024 * 1024
}
fn url_cache(rt: &Runtime, url: &str) -> PathBuf {
    rt.root
        .join("catalog-artwork")
        .join(format!("{:x}.png", Sha256::digest(url.as_bytes())))
}
pub fn cached(rt: &Runtime, url: &str) -> Option<Vec<u8>> {
    read_cached(&url_cache(rt, url))
}
fn read_cached(path: &Path) -> Option<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(MAX as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    (!bytes.is_empty() && bytes.len() <= MAX).then_some(bytes)
}
fn save_cached(path: &Path, bytes: &[u8]) -> Option<()> {
    let parent = path.parent()?;
    fs::create_dir_all(parent).ok()?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).ok()?;
    std::io::Write::write_all(&mut tmp, bytes).ok()?;
    tmp.persist(path).ok()?;
    Some(())
}
pub async fn cache_project(rt: &Runtime, client: &reqwest::Client, url: &str) -> Option<Vec<u8>> {
    let url = catalog::art_url(url)?;
    if let Some(b) = cached(rt, url.as_str()) {
        return Some(b);
    }
    let mut res = client
        .get(url.clone())
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?;
    if res.content_length().is_some_and(|n| n > MAX as u64) {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    let png = png(&bytes)?;
    let path = url_cache(rt, url.as_str());
    save_cached(&path, &png);
    Some(png)
}

// Resolve the exact installed file, including jars added before the launcher kept
// artwork or imported directly from Modrinth. Never guess a project from its name.
struct Missing {
    key: String,
    hash: String,
    url: Option<String>,
}

async fn resolve(rt: &Runtime, items: Vec<Missing>) -> HashMap<String, Vec<u8>> {
    let mut ready = HashMap::new();
    let mut known = Vec::new();
    let mut unknown = Vec::new();
    let files = rt.root.join("catalog-artwork/files");
    for item in items {
        let path = files.join(format!("{}.png", item.hash));
        if let Some(bytes) = read_cached(&path) {
            ready.insert(item.key, bytes);
        } else if let Some(url) = item.url.clone() {
            known.push((item, url));
        } else {
            let miss = files.join(format!("{}.missing", item.hash));
            if !miss
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|age| age < Duration::from_secs(86400))
            {
                unknown.push(item);
            }
        }
    }
    if known.is_empty() && unknown.is_empty() {
        return ready;
    }
    let Ok(client) = catalog::client() else {
        return ready;
    };
    let known_images = async {
        let mut results = HashMap::new();
        let work = stream::iter(known)
            .map(|(item, url)| {
                let c = &client;
                let files = &files;
                async move {
                    let png = cache_project(rt, c, &url).await?;
                    save_cached(&files.join(format!("{}.png", item.hash)), &png);
                    Some((item.key, png))
                }
            })
            .buffer_unordered(6);
        tokio::pin!(work);
        let _ = tokio::time::timeout(Duration::from_secs(5), async {
            while let Some(row) = work.next().await {
                if let Some((key, png)) = row {
                    results.insert(key, png);
                }
            }
        })
        .await;
        results
    };
    let lookup = async {
        let hashes = unknown.iter().map(|i| i.hash.clone()).collect::<Vec<_>>();
        let found = catalog::identify_hashes(&hashes).await.ok()?;
        let mut projects = Vec::new();
        for item in unknown {
            let version = &found[&item.hash];
            if version.is_null() {
                save_cached(&files.join(format!("{}.missing", item.hash)), b"");
            } else if version["files"]
                .as_array()
                .is_some_and(|rows| rows.iter().any(|r| r["hashes"]["sha512"] == item.hash))
            {
                if let Some(id) = version["project_id"].as_str() {
                    projects.push((item, id.to_owned()));
                }
            }
        }
        let ids = projects
            .iter()
            .map(|(_, id)| id.clone())
            .collect::<std::collections::BTreeSet<_>>();
        let urls = catalog::project_art(&client, ids.into_iter().collect())
            .await
            .ok()?;
        let jobs = stream::iter(projects)
            .map(|(item, id)| {
                let c = &client;
                let files = &files;
                let urls = &urls;
                async move {
                    let png = cache_project(rt, c, urls.get(&id)?).await?;
                    save_cached(&files.join(format!("{}.png", item.hash)), &png);
                    Some((item.key, png))
                }
            })
            .buffer_unordered(6);
        Some(
            jobs.filter_map(|r| async { r })
                .collect::<HashMap<_, _>>()
                .await,
        )
    };
    let (known, discovered) = tokio::join!(
        known_images,
        tokio::time::timeout(Duration::from_secs(5), lookup)
    );
    ready.extend(known);
    if let Ok(Some(images)) = discovered {
        ready.extend(images);
    }
    ready
}

pub async fn fill_list(rt: &Runtime, dir: &Path, rows: &mut Value) {
    let Some(rows) = rows.as_array_mut() else {
        return;
    };
    let mut pending = Vec::new();
    for row in rows.iter() {
        if row["embeddedIcon"].is_string()
            || row["icon"].as_str().is_some_and(|s| s.starts_with("data:"))
        {
            continue;
        }
        let Some(name) = row["name"].as_str() else {
            continue;
        };
        let path = dir.join(name);
        if !row["modId"].is_string() || !path.symlink_metadata().is_ok_and(|m| m.is_file()) {
            continue;
        }
        if let Ok(hash) = catalog::hash(&path) {
            pending.push(Missing {
                key: name.to_owned(),
                hash,
                url: row["icon"]
                    .as_str()
                    .and_then(catalog::art_url)
                    .map(|url| url.to_string()),
            });
        }
    }
    let mut images = resolve(rt, pending).await;
    for row in rows {
        if let Some(bytes) = row["name"].as_str().and_then(|name| images.remove(name)) {
            row["embeddedIcon"] = icon_uri(&bytes);
        }
    }
}
pub async fn for_game(rt: &Runtime, game: &Path) -> Option<tempfile::TempDir> {
    let out = tempfile::tempdir().ok()?;
    let dir = game.join("mods");
    let index = catalog::index(&dir);
    let mut pending = Vec::new();
    for e in fs::read_dir(&dir).ok()?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if !(name.ends_with(".jar") || name.ends_with(".jar.disabled"))
            || !e.file_type().is_ok_and(|t| t.is_file())
        {
            continue;
        }
        let Ok(m) = content::metadata(&e.path(), "Mods") else {
            continue;
        };
        let Some(id) = m["modId"].as_str().filter(|s| {
            !s.is_empty()
                && s.len() <= 128
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        }) else {
            continue;
        };
        let dest = out.path().join(format!("{id}.png"));
        if let Some(bytes) = m["icon"]
            .as_str()
            .and_then(|s| s.strip_prefix("data:image/png;base64,"))
            .and_then(|s| STANDARD.decode(s).ok())
        {
            let _ = fs::write(dest, bytes);
            continue;
        }
        let entry = &index[name.trim_end_matches(".disabled")];
        if let Ok(hash) = catalog::hash(&e.path()) {
            let url = entry["icon"]
                .as_str()
                .filter(|_| entry["sha512"] == hash)
                .map(str::to_owned);
            pending.push(Missing {
                key: id.to_owned(),
                hash,
                url,
            });
        }
    }
    for (id, png) in resolve(rt, pending).await {
        let _ = fs::write(out.path().join(format!("{id}.png")), png);
    }
    Some(out)
}
pub fn icon_uri(bytes: &[u8]) -> Value {
    Value::String(format!("data:image/png;base64,{}", STANDARD.encode(bytes)))
}
