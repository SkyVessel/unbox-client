//! Immutable content-addressed world blocks. Publish the manifest only after every file is durable.
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
pub const BLOCK: usize = 1024 * 1024;
pub type Result<T> = std::result::Result<T, String>;
pub fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
pub fn valid_hash(h: &str) -> bool {
    h.len() == 64
        && h.bytes()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Entry {
    pub path: String,
    pub size: u64,
    pub blocks: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Manifest {
    pub format: u8,
    pub environment: String,
    pub parent: Option<String>,
    pub files: Vec<Entry>,
    pub deleted: Vec<String>,
}
pub fn portable(path: &str) -> bool {
    !path.is_empty()
        && path.len() < 1024
        && path.split('/').all(|p| {
            let stem = p.split('.').next().unwrap_or("").to_ascii_uppercase();
            !p.is_empty()
                && p != "."
                && p != ".."
                && !p.ends_with(['.', ' '])
                && !p
                    .chars()
                    .any(|c| c.is_control() || "\\:*?\"<>|".contains(c))
                && !matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
                && !((stem.starts_with("COM") || stem.starts_with("LPT"))
                    && stem.len() == 4
                    && stem.as_bytes()[3].is_ascii_digit())
        })
}
fn sync_dir(p: &Path) -> Result<()> {
    #[cfg(unix)]
    fs::File::open(p).and_then(|f| f.sync_all()).map_err(err)?;
    #[cfg(not(unix))]
    let _ = p;
    Ok(())
}
pub fn durable(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path.parent().ok_or("Missing directory")?;
    fs::create_dir_all(parent).map_err(err)?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(err)?;
    tmp.write_all(bytes)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(err)?;
    tmp.persist(path).map_err(err)?;
    sync_dir(parent)
}
pub fn checked(cache: &Path, h: &str) -> Result<Vec<u8>> {
    if !valid_hash(h) {
        return Err("Invalid world block digest".into());
    }
    let b = fs::read(cache.join(h)).map_err(err)?;
    if digest(&b) != h {
        return Err(format!("World block {h} failed verification"));
    }
    Ok(b)
}
pub fn put(cache: &Path, b: &[u8]) -> Result<String> {
    let h = digest(b);
    let path = cache.join(&h);
    if checked(cache, &h).is_err() {
        durable(&path, b)?
    }
    Ok(h)
}
impl Manifest {
    pub fn validate(&self, environment: &str) -> Result<()> {
        let mut paths = BTreeSet::new();
        if self.format != 1 || self.environment != environment {
            return Err("Shared world environment changed".into());
        }
        for f in &self.files {
            if !portable(&f.path)
                || !paths.insert(f.path.to_lowercase())
                || f.size.div_ceil(BLOCK as u64) != f.blocks.len() as u64
                || !f.blocks.iter().all(|s| valid_hash(s))
            {
                return Err("Invalid world file manifest".into());
            }
        }
        if !self
            .files
            .iter()
            .any(|e| e.path == "level.dat" && e.size > 0)
        {
            return Err("World metadata missing".into());
        }
        Ok(())
    }
    pub fn blocks(&self) -> BTreeSet<&str> {
        self.files
            .iter()
            .flat_map(|f| f.blocks.iter().map(String::as_str))
            .collect()
    }
}
fn scan(root: &Path, dir: &Path, cache: &Path, out: &mut Vec<Entry>) -> Result<()> {
    for f in fs::read_dir(dir).map_err(err)? {
        let f = f.map_err(err)?;
        let ty = f.file_type().map_err(err)?;
        let path = f.path();
        if f.file_name() == "session.lock" {
            continue;
        }
        if ty.is_dir() {
            scan(root, &path, cache, out)?;
            continue;
        }
        if !ty.is_file() {
            return Err("World contains a link or special file".into());
        }
        let relative = path
            .strip_prefix(root)
            .map_err(err)?
            .to_str()
            .ok_or("Unsupported world filename")?
            .replace(std::path::MAIN_SEPARATOR, "/");
        if !portable(&relative) {
            return Err(format!("Unsupported world path {relative}"));
        }
        let mut file = fs::File::open(&path).map_err(err)?;
        let mut blocks = Vec::new();
        let mut size = 0;
        loop {
            let mut b = Vec::with_capacity(BLOCK);
            (&mut file)
                .take(BLOCK as u64)
                .read_to_end(&mut b)
                .map_err(err)?;
            if b.is_empty() {
                break;
            }
            size += b.len() as u64;
            blocks.push(put(cache, &b)?);
        }
        out.push(Entry {
            path: relative,
            size,
            blocks,
        });
    }
    Ok(())
}
pub fn capture(
    root: &Path,
    cache: &Path,
    environment: &str,
    parent: Option<String>,
    previous: Option<&Manifest>,
) -> Result<(Manifest, String)> {
    if root.is_symlink()
        || !root.is_dir()
        || crate::profile_worlds::details(&root.join("level.dat")).is_none()
    {
        return Err("World has invalid level.dat".into());
    }
    let mut files = vec![];
    scan(root, root, cache, &mut files)?;
    files.sort_by(|a, b| a.path.cmp(&b.path));
    let now: BTreeSet<_> = files.iter().map(|e| e.path.as_str()).collect();
    let deleted = previous
        .into_iter()
        .flat_map(|m| m.files.iter())
        .filter(|e| !now.contains(e.path.as_str()))
        .map(|e| e.path.clone())
        .collect();
    let m = Manifest {
        format: 1,
        environment: environment.into(),
        parent,
        files,
        deleted,
    };
    m.validate(environment)?;
    let h = put(cache, &serde_json::to_vec(&m).map_err(err)?)?;
    Ok((m, h))
}
pub fn restore(cache: &Path, m: &Manifest, environment: &str, dest: &Path) -> Result<PathBuf> {
    m.validate(environment)?;
    let parent = dest.parent().ok_or("World path missing")?;
    fs::create_dir_all(parent).map_err(err)?;
    if dest.exists() {
        return Err("World destination already exists".into());
    }
    let stage = tempfile::Builder::new()
        .prefix(".unbox-restore-")
        .tempdir_in(parent)
        .map_err(err)?;
    for f in &m.files {
        let path = stage.path().join(&f.path);
        fs::create_dir_all(path.parent().unwrap()).map_err(err)?;
        let mut file = fs::File::create_new(path).map_err(err)?;
        let mut remaining = f.size;
        for h in &f.blocks {
            let bytes = checked(cache, h)?;
            let n = remaining.min(BLOCK as u64);
            if bytes.len() as u64 != n {
                return Err("World file length mismatch".into());
            }
            file.write_all(&bytes).map_err(err)?;
            remaining -= n;
        }
        file.sync_all().map_err(err)?;
    }
    if crate::profile_worlds::details(&stage.path().join("level.dat")).is_none() {
        return Err("Restored world metadata is invalid".into());
    }
    fs::rename(stage.path(), dest).map_err(err)?;
    sync_dir(parent)?;
    Ok(dest.into())
}
// Java's NIO session.lock uses POSIX record locks on Unix, and LockFileEx on Windows.
// Hold the same lock for the entire capture of a stopped game.
pub fn closed_world(root: &Path) -> Result<fs::File> {
    if root.is_symlink() || !root.is_dir() {
        return Err("World folder unavailable".into());
    }
    let path = root.join("session.lock");
    if path.is_symlink() {
        return Err("Unexpected session lock link".into());
    }
    let f = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
        .map_err(err)?;
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        let mut lock: libc::flock = unsafe { std::mem::zeroed() };
        lock.l_type = libc::F_WRLCK;
        lock.l_whence = libc::SEEK_SET as _;
        if unsafe { libc::fcntl(f.as_raw_fd(), libc::F_SETLK, &lock) } < 0 {
            return Err(format!(
                "Close the world before sharing ({})",
                std::io::Error::last_os_error()
            ));
        }
    }
    #[cfg(windows)]
    f.try_lock()
        .map_err(|_| "Close the world before sharing".to_string())?;
    Ok(f)
}

#[cfg(test)]
mod recovery_tests {
    use super::*;

    fn world(folder: &Path) {
        fs::create_dir_all(folder.join("region")).unwrap();
        let metadata =
            fastnbt::to_bytes(&serde_json::json!({"Data":{"LevelName":"Handoff"}})).unwrap();
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        encoder.write_all(&metadata).unwrap();
        fs::write(folder.join("level.dat"), encoder.finish().unwrap()).unwrap();
    }

    #[test]
    fn damaged_cache_preserves_the_last_good_world_and_retries_from_the_journal() {
        let tmp = tempfile::tempdir().unwrap();
        let source = tmp.path().join("host");
        let blocks = tmp.path().join("blocks");
        let first = tmp.path().join("first-restore");
        let second = tmp.path().join("second-restore");
        let journal = tmp.path().join("pending.json");
        world(&source);
        let old = vec![43; BLOCK];
        fs::write(source.join("region/r.0.mca"), &old).unwrap();
        fs::write(source.join("no-longer-used.dat"), b"old data").unwrap();
        let (m1, _) = capture(&source, &blocks, "env", None, None).unwrap();
        restore(&blocks, &m1, "env", &first).unwrap();
        fs::remove_file(source.join("no-longer-used.dat")).unwrap();
        let mut updated = old.clone();
        updated.extend_from_slice(b"new inventory");
        fs::write(source.join("region/r.0.mca"), &updated).unwrap();
        let (m2, digest2) =
            capture(&source, &blocks, "env", Some("rev1".into()), Some(&m1)).unwrap();
        assert_eq!(m2.deleted, ["no-longer-used.dat"]);
        let region = m2
            .files
            .iter()
            .find(|f| f.path == "region/r.0.mca")
            .unwrap();
        assert_eq!(region.blocks[0], digest(&old));
        let damaged = region.blocks[1].clone();
        durable(&journal, digest2.as_bytes()).unwrap();
        drop(m2);
        let digest2 = fs::read_to_string(&journal).unwrap();
        let pending: Manifest =
            serde_json::from_slice(&checked(&blocks, &digest2).unwrap()).unwrap();
        fs::write(blocks.join(&damaged), b"bad inventory").unwrap();
        assert!(restore(&blocks, &pending, "env", &second).is_err());
        assert!(!second.exists());
        assert!(journal.is_file());
        assert_eq!(fs::read(first.join("region/r.0.mca")).unwrap(), old);
        assert!(first.join("no-longer-used.dat").is_file());
        assert_eq!(put(&blocks, b"new inventory").unwrap(), damaged);
        restore(&blocks, &pending, "env", &second).unwrap();
        assert_eq!(fs::read(second.join("region/r.0.mca")).unwrap(), updated);
        assert!(!second.join("no-longer-used.dat").exists());
        assert!(restore(&blocks, &pending, "env", &first).is_err());
        assert_eq!(fs::read(first.join("region/r.0.mca")).unwrap(), old);
    }
}

/// Opt-in real-game fixture driver: use closed test worlds and disposable cache/restore directories.
#[test]
#[ignore = "requires a separately started and stopped Minecraft world fixture"]
fn real_world_snapshot_fixture() {
    let root = PathBuf::from(std::env::var_os("UNBOX_WORLD_QA_ROOT").expect("QA root"));
    let phase = std::env::var("UNBOX_WORLD_QA_PHASE").unwrap();
    let profile = root.join(&phase);
    let cache = profile.join("blocks");
    let environment = digest(b"real Java 26.3 fixture");
    match std::env::var("UNBOX_WORLD_QA_OPERATION").unwrap().as_str() {
        "capture" => {
            let source = profile.join("world");
            let _lock = closed_world(&source).unwrap();
            let parent = fs::read_to_string(profile.join("parent")).ok();
            let previous = fs::read(profile.join("previous.json"))
                .ok()
                .map(|b| serde_json::from_slice::<Manifest>(&b).unwrap());
            let (m, h) = capture(&source, &cache, &environment, parent, previous.as_ref()).unwrap();
            durable(
                &profile.join("outgoing.json"),
                &serde_json::to_vec(&m).unwrap(),
            )
            .unwrap();
            durable(&profile.join("digest"), h.as_bytes()).unwrap();
        }
        "restore" => {
            let digest = fs::read_to_string(profile.join("digest")).unwrap();
            let m: Manifest = serde_json::from_slice(&checked(&cache, &digest).unwrap()).unwrap();
            restore(&cache, &m, &environment, &profile.join("world")).unwrap();
        }
        _ => panic!("choose capture or restore"),
    }
}
