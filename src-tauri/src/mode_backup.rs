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
    let dest = backups.join(format!("{stamp}-{from}-to-{to}-{}", uuid::Uuid::new_v4()));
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
