use crate::{catalog, game_dir, Runtime};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
};
use tauri::Manager;
use zip::write::SimpleFileOptions;

#[derive(Deserialize)]
struct Level {
    #[serde(rename = "Data")]
    data: WorldData,
}
#[derive(Deserialize)]
pub(crate) struct WorldData {
    #[serde(rename = "singleplayer_uuid")]
    pub(crate) owner: Option<fastnbt::IntArray>,
    #[serde(rename = "LevelName")]
    name: Option<String>,
    #[serde(rename = "WorldGenSettings")]
    generation: Option<Generation>,
    #[serde(rename = "RandomSeed")]
    legacy_seed: Option<i64>,
}
#[derive(Deserialize)]
struct Generation {
    seed: Option<i64>,
}

pub(crate) fn details(path: &Path) -> Option<WorldData> {
    let mut bytes = Vec::new();
    flate2::read::GzDecoder::new(fs::File::open(path).ok()?)
        .take(16 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() > 16 * 1024 * 1024 {
        return None;
    }
    fastnbt::from_bytes::<Level>(&bytes).ok().map(|l| l.data)
}
pub(crate) fn saves(rt: &Runtime, id: &str) -> Result<PathBuf, String> {
    let p = catalog::profile(rt, id)?;
    let root = game_dir(rt, &p)?.join("saves");
    if root.is_symlink() {
        let expected = rt
            .root
            .join("library/worlds")
            .canonicalize()
            .map_err(|e| e.to_string())?;
        if root.canonicalize().ok().as_ref() != Some(&expected) {
            return Err("Unsupported world library link".into());
        }
    }
    Ok(root)
}
#[tauri::command]
pub async fn profile_worlds(
    rt: tauri::State<'_, Runtime>,
    id: String,
) -> Result<Vec<Value>, String> {
    let root = saves(&rt, &id)?;
    tauri::async_runtime::spawn_blocking(move||{
        let mut rows=Vec::new();
        if !root.exists(){return Ok(rows)}
        for entry in fs::read_dir(root).map_err(|e|e.to_string())?{
            let entry=entry.map_err(|e|e.to_string())?;let path=entry.path();
            let file=path.join("level.dat");
            if path.is_symlink()||!path.is_dir()||file.is_symlink()||!file.is_file(){continue}
            let folder=entry.file_name().to_string_lossy().into_owned();
            if folder.starts_with('.') {continue}
            let data=details(&file);
            let seed=data.as_ref().and_then(|d|d.generation.as_ref().and_then(|g|g.seed).or(d.legacy_seed));
            rows.push(json!({"folder":folder,"name":data.and_then(|d|d.name).filter(|s|!s.is_empty()).unwrap_or(folder),"seed":seed.map(|n|n.to_string())}));
        }
        rows.sort_by_key(|w|w["name"].as_str().unwrap_or("").to_lowercase());Ok(rows)
    }).await.map_err(|e|e.to_string())?
}
fn walk(dir: &Path, visit: &mut impl FnMut(&Path, bool) -> io::Result<()>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let e = entry?;
        let ty = e.file_type()?;
        if e.file_name() == "session.lock" {
            continue;
        }
        if !ty.is_dir() && !ty.is_file() {
            return Err(io::Error::other("World contains a link or special file"));
        }
        visit(&e.path(), ty.is_dir())?;
        if ty.is_dir() {
            walk(&e.path(), visit)?
        }
    }
    Ok(())
}
fn export(root: &Path, world: &Path, dest: &Path, folder: &str, copy: bool) -> io::Result<String> {
    fs::create_dir_all(dest)?;
    if copy && root.canonicalize()? == dest.canonicalize()? {
        return Ok("Already available in that profile’s shared world library.".into());
    }
    if copy {
        let temp = dest.join(format!(".import-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&temp)?;
        let result = (|| {
            walk(world, &mut |path, is_dir| {
                let to = temp.join(path.strip_prefix(world).unwrap());
                if is_dir {
                    fs::create_dir(to)
                } else {
                    fs::copy(path, to).map(|_| ())
                }
            })?;
            let mut to = dest.join(folder);
            let mut n = 1;
            while to.exists() {
                n += 1;
                to = dest.join(format!("{folder} ({n})"))
            }
            fs::rename(&temp, &to)?;
            Ok(format!("World copied to {}.", to.display()))
        })();
        if result.is_err() {
            let _ = fs::remove_dir_all(temp);
        }
        return result;
    }
    let mut n = 1;
    let (to, file) = loop {
        let path = dest.join(if n == 1 {
            format!("{folder}.zip")
        } else {
            format!("{folder} ({n}).zip")
        });
        match fs::File::create_new(&path) {
            Ok(f) => break (path, f),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => n += 1,
            Err(e) => return Err(e),
        }
    };
    let result = (|| {
        let mut zip = zip::ZipWriter::new(file);
        let opts = SimpleFileOptions::default().large_file(true);
        walk(world, &mut |p, is_dir| {
            let name = p
                .strip_prefix(root)
                .unwrap()
                .to_string_lossy()
                .replace('\\', "/");
            if is_dir {
                zip.add_directory(name, opts)?
            } else {
                zip.start_file(name, opts)?;
                io::copy(&mut fs::File::open(p)?, &mut zip)?;
            }
            Ok(())
        })?;
        zip.finish()?.flush()?;
        Ok(format!("Saved to {}", to.display()))
    })();
    if result.is_err() {
        let _ = fs::remove_file(to);
    }
    result
}

#[tauri::command]
pub async fn export_profile_world(
    rt: tauri::State<'_, Runtime>,
    app: tauri::AppHandle,
    id: String,
    folder: String,
    target: Option<String>,
) -> Result<String, String> {
    if folder.is_empty() || folder.starts_with('.') || folder.contains(['/', '\\', ':']) {
        return Err("Invalid world folder".into());
    }
    if rt.job.lock().unwrap()["busy"] == true {
        return Err("Close Minecraft before exporting a world".into());
    }
    let root = saves(&rt, &id)?;
    let world = root.join(&folder);
    if world.is_symlink() || !world.join("level.dat").is_file() {
        return Err("World unavailable".into());
    }
    let dest = if let Some(ref other) = target {
        catalog::writable(&rt, other)?;
        saves(&rt, other)?
    } else {
        app.path().download_dir().map_err(|e| e.to_string())?
    };
    let jobs = rt.job.clone();
    let previous = {
        let mut job = jobs.lock().unwrap();
        if job["busy"] == true {
            return Err("Close Minecraft before exporting a world".into());
        }
        std::mem::replace(
            &mut *job,
            json!({"busy":true,"stage":"Exporting world","progress":0,"profileId":id}),
        )
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        export(&root, &world, &dest, &folder, target.is_some()).map_err(|e| e.to_string())
    })
    .await;
    *jobs.lock().unwrap() = previous;
    result.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_signed_seed_and_exports_world_without_overwriting() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let saves = root.join("saves");
        let w = saves.join("World");
        fs::create_dir_all(&w).unwrap();
        let nbt = fastnbt::to_bytes(
            &json!({"Data":{"LevelName":"雪原","WorldGenSettings":{"seed":-9007199254740995i64}}}),
        )
        .unwrap();
        let mut encoder = flate2::write::GzEncoder::new(
            fs::File::create(w.join("level.dat")).unwrap(),
            flate2::Compression::default(),
        );
        encoder.write_all(&nbt).unwrap();
        encoder.finish().unwrap();
        let info = details(&w.join("level.dat")).unwrap();
        assert_eq!(info.name.unwrap(), "雪原");
        assert_eq!(info.generation.unwrap().seed, Some(-9007199254740995));
        fs::write(w.join("session.lock"), b"busy").unwrap();
        let downloads = root.join("downloads");
        export(&saves, &w, &downloads, "World", false).unwrap();
        export(&saves, &w, &downloads, "World", false).unwrap();
        assert!(downloads.join("World (2).zip").is_file());
        let mut zip =
            zip::ZipArchive::new(fs::File::open(downloads.join("World.zip")).unwrap()).unwrap();
        assert!(zip.by_name("World/level.dat").is_ok());
        assert!(zip.by_name("World/session.lock").is_err());
        let other = root.join("other/saves");
        export(&saves, &w, &other, "World", true).unwrap();
        assert!(details(&other.join("World/level.dat")).is_some());
        assert!(!other.join("World/session.lock").exists());
        assert!(export(&saves, &w, &saves, "World", true)
            .unwrap()
            .starts_with("Already"));
        fs::remove_dir_all(root).unwrap();
    }
}
