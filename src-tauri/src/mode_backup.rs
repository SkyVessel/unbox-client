//! Protect shared worlds before committing a new launch mode.
use crate::world_library::copy_tree;
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

pub enum Protection {
    Empty,
    Confirm,
    Saved(PathBuf),
}

pub fn protect(
    data: &Path,
    profile: &Path,
    from: &str,
    to: &str,
    confirmed: Option<&str>,
) -> Result<Protection, String> {
    if from == to {
        return Ok(Protection::Empty);
    }
    if confirmed.is_some_and(|s| s != from) {
        return Err("Launch mode changed. Review the switch again.".into());
    }
    let saves = profile.join("saves");
    let link = match fs::symlink_metadata(&saves) {
        Ok(meta) => meta.is_symlink(),
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Protection::Empty),
        Err(e) => return Err(e.to_string()),
    };
    let source = saves.canonicalize().map_err(|e| e.to_string())?;
    if link
        && source
            != data
                .join("library/worlds")
                .canonicalize()
                .map_err(|e| e.to_string())?
    {
        return Err("Cannot back up an external saves link. Mode unchanged.".into());
    }
    let mut entries = fs::read_dir(&source).map_err(|e| e.to_string())?;
    if entries
        .next()
        .transpose()
        .map_err(|e| e.to_string())?
        .is_none()
    {
        return Ok(Protection::Empty);
    }
    if confirmed.is_none() {
        return Ok(Protection::Confirm);
    }

    let backups = data.join("library/mode-backups");
    fs::create_dir_all(&backups).map_err(|e| e.to_string())?;
    if backups
        .canonicalize()
        .map_err(|e| e.to_string())?
        .starts_with(&source)
    {
        return Err("Invalid backup directory".into());
    }
    let stage = tempfile::tempdir_in(&backups).map_err(|e| e.to_string())?;
    copy_tree(&source, stage.path(), false)?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let dest = backups.join(format!(
        "{}_{stamp}-{from}-to-{to}_{}",
        scope(profile, link),
        uuid::Uuid::new_v4()
    ));
    fs::rename(stage.path(), &dest).map_err(|e| e.to_string())?;
    Ok(Protection::Saved(dest))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_write_before_approval_and_distinct_snapshots() {
        let dir = tempfile::tempdir().unwrap();
        let data = dir.path();
        let p = data.join("profile");
        let switch = |approval| protect(data, &p, "client", "fps", approval);
        assert!(matches!(switch(None), Ok(Protection::Empty)));
        fs::create_dir_all(p.join("saves/world/region")).unwrap();
        let file = p.join("saves/world/region/a.mca");
        fs::write(&file, b"original").unwrap();
        assert!(matches!(switch(None), Ok(Protection::Confirm)));
        assert!(switch(Some("own")).is_err());
        assert!(!data.join("library").exists());
        let Ok(Protection::Saved(a)) = switch(Some("client")) else {
            panic!()
        };
        fs::write(file, b"updated").unwrap();
        let Ok(Protection::Saved(b)) = switch(Some("client")) else {
            panic!()
        };
        assert_ne!(a, b);
        assert_eq!(fs::read(a.join("world/region/a.mca")).unwrap(), b"original");
        assert_eq!(fs::read(b.join("world/region/a.mca")).unwrap(), b"updated");
    }
    #[cfg(unix)]
    #[test]
    fn shared_worlds_are_copied_and_nested_links_abort() {
        use std::os::unix::fs::symlink;
        let t = tempfile::tempdir().unwrap();
        let data = t.path();
        let worlds = data.join("library/worlds");
        fs::create_dir_all(worlds.join("world")).unwrap();
        symlink(&worlds, data.join("saves")).unwrap();
        fs::write(worlds.join("world/level.dat"), b"ok").unwrap();
        let switch = || protect(data, data, "fps", "own", Some("fps"));
        assert!(matches!(switch(), Ok(Protection::Saved(_))));
        symlink(data, worlds.join("world/escape")).unwrap();
        assert!(switch().is_err());
        assert_eq!(
            fs::read_dir(data.join("library/mode-backups"))
                .unwrap()
                .count(),
            1
        );
    }
}
fn scope(profile: &Path, shared: bool) -> String {
    if shared {
        return "shared".into();
    }
    format!(
        "profile-{}",
        profile.file_name().unwrap_or_default().to_string_lossy()
    )
}

#[cfg(target_os = "linux")]
mod recovery {
    use super::*;
    use serde_json::{json, Value};
    use std::{ffi::CString, os::unix::ffi::OsStrExt};

    fn exchange(a: &Path, b: &Path) -> Result<(), String> {
        let a = CString::new(a.as_os_str().as_bytes()).map_err(|e| e.to_string())?;
        let b = CString::new(b.as_os_str().as_bytes()).map_err(|e| e.to_string())?;
        // Both directory entries exist. One atomic swap leaves the old saves
        // at the recovery path even if the launcher exits immediately.
        if unsafe {
            libc::renameat2(
                libc::AT_FDCWD,
                a.as_ptr(),
                libc::AT_FDCWD,
                b.as_ptr(),
                libc::RENAME_EXCHANGE,
            )
        } != 0
        {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(())
    }

    pub(super) fn run(data: &Path, profile: &Path, restore: Option<&str>) -> Result<Value, String> {
        let saves = profile.join("saves");
        if !saves.try_exists().map_err(|e| e.to_string())? && restore.is_none() {
            return Ok(Value::Null);
        }
        let shared = saves.is_symlink();
        let live = saves
            .canonicalize()
            .map_err(|_| "No accessible save folder for this profile")?;
        let expected = if shared {
            data.join("library/worlds")
        } else {
            saves
        };
        if live != expected || !live.is_dir() {
            return Err("Unexpected save location".into());
        }
        let prefix = format!("{}_", scope(profile, shared));
        let root = data.join("library/mode-backups");
        let mut items = Vec::new();
        if root.try_exists().map_err(|e| e.to_string())? {
            if root.canonicalize().map_err(|e| e.to_string())? != root {
                return Err("Unexpected backup location".into());
            }
            for entry in fs::read_dir(&root).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if !entry.file_type().map_err(|e| e.to_string())?.is_dir() {
                    continue;
                }
                let Some((stamp, rest)) =
                    name.strip_prefix(&prefix).and_then(|s| s.split_once('-'))
                else {
                    continue;
                };
                let Ok(time) = stamp.parse::<u64>() else {
                    continue;
                };
                let Some((label, uuid)) = rest.split_once('_') else {
                    continue;
                };
                if uuid::Uuid::parse_str(uuid).is_err() {
                    continue;
                }
                items.push(json!({"name":name,"time":time,"label":label}));
            }
        }
        items.sort_by_key(|v| std::cmp::Reverse(v["time"].as_u64()));
        if let Some(name) = restore {
            if !items.iter().any(|i| i["name"] == name) {
                return Err("Snapshot not found for this profile".into());
            }
            let source = root.join(name);
            if fs::read_dir(&source)
                .map_err(|e| e.to_string())?
                .next()
                .is_none()
            {
                return Err("Empty snapshot".into());
            }
            let stage = tempfile::tempdir_in(&root).map_err(|e| e.to_string())?;
            copy_tree(&source, stage.path(), false)?;
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_err(|e| e.to_string())?
                .as_secs();
            let undo = root.join(format!(
                "{prefix}{stamp}-before-restore_{}",
                uuid::Uuid::new_v4()
            ));
            fs::rename(stage.path(), &undo).map_err(|e| e.to_string())?;
            exchange(&live, &undo)?;
            return Ok(json!({"undo":undo}));
        }
        Ok(json!({"items":items,"shared":shared}))
    }
}

#[tauri::command(async)]
pub fn world_snapshots(
    rt: tauri::State<crate::Runtime>,
    id: String,
    restore: Option<String>,
) -> Result<serde_json::Value, String> {
    #[cfg(target_os = "linux")]
    {
        let job = rt.job.lock().unwrap();
        if job["busy"] == true {
            return Err("Close Minecraft first".into());
        }
        let profile = crate::profile_dir(&rt, &id)?;
        let _ = crate::catalog::profile(&rt, &id)?;
        recovery::run(&rt.root, &profile, restore.as_deref())
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (rt, id, restore);
        Ok(serde_json::Value::Null)
    }
}

#[test]
#[cfg(target_os = "linux")]
fn recovery_is_scoped_and_reversible() {
    let tmp = tempfile::tempdir().unwrap();
    let data = tmp.path().canonicalize().unwrap();
    let a = data.join("a");
    let b = data.join("b");
    fs::create_dir_all(a.join("saves/world")).unwrap();
    fs::create_dir_all(b.join("saves")).unwrap();
    let f = a.join("saves/world/level.dat");
    fs::write(&f, b"first").unwrap();
    let Protection::Saved(path) = protect(&data, &a, "client", "own", Some("client")).unwrap()
    else {
        panic!()
    };
    let name = path.file_name().unwrap().to_str();
    fs::write(&f, b"second").unwrap();
    assert!(recovery::run(&data, &b, name).is_err());
    assert!(recovery::run(&data, &a, Some("../other")).is_err());
    let result = recovery::run(&data, &a, name).unwrap();
    assert_eq!(fs::read(&f).unwrap(), b"first");
    let undo = Path::new(result["undo"].as_str().unwrap());
    recovery::run(&data, &a, undo.file_name().unwrap().to_str()).unwrap();
    assert_eq!(fs::read(&f).unwrap(), b"second");
    std::os::unix::fs::symlink(&a, path.join("escape")).unwrap();
    assert!(recovery::run(&data, &a, name).is_err());
    assert_eq!(fs::read(&f).unwrap(), b"second");
}
