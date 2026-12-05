use crate::{catalog, game_dir, launch_modes, profile_dir, Runtime};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::{Mutex, OnceLock},
};
const CHUNK: u64 = 24 * 1024;
const MAX: u64 = 512 * 1024 * 1024;
#[derive(Serialize, Deserialize, Clone)]
struct Entry {
    name: String,
    kind: String,
    size: u64,
    hash: String,
    managed: bool,
}
#[derive(Serialize, Deserialize, Clone)]
struct Manifest {
    name: String,
    version: String,
    loader: String,
    channel: String,
    pin: Option<String>,
    mode: String,
    #[serde(default, skip_serializing_if="std::collections::BTreeSet::is_empty")]
    removed_official: crate::official_mods::Removed,
    #[serde(default, skip_serializing_if="Option::is_none")]
    fabric_api: Option<String>,
    files: Vec<Entry>,
}
fn folder(kind: &str) -> Result<&'static str, String> {
    match kind {
        "Mods" => Ok("mods"),
        "Packs" => Ok("resourcepacks"),
        "Shaders" => Ok("shaderpacks"),
        _ => Err("Invalid party file type".into()),
    }
}
fn field<'a>(a: &'a Value, key: &str) -> Result<&'a str, String> {
    a[key].as_str().ok_or_else(|| format!("Missing {key}"))
}
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn regular(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.is_file())
}
fn valid_hash(s: &str) -> bool {
    s.len() == 128
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn profile(m: &Manifest, id: &str) -> Value {
    json!({"id":id,"name":m.name,"version":m.version,"loader":m.loader,"channel":m.channel,"loaderVersion":m.pin,"icon":"grass_block","partyGuest":true,"partyFabricApi":m.fabric_api,"launchMode":m.mode,"removedOfficialMods":m.removed_official})
}
fn validate(m: &Manifest) -> Result<(), String> {
    let p = profile(m, "");
    if m.name.is_empty()
        || m.name.len() > 192
        || m.removed_official.len()>512 || m.removed_official.iter().any(|s|s.len()>128 || !s.is_ascii())
        || m.fabric_api.as_deref().is_some_and(|id|m.loader!="fabric" || catalog::identifier(id).is_err())
        || m.files.len() > 512
        || !(crate::versions::profile_supported(&m.version, &m.loader, &m.channel)
            || crate::game_catalog::own_profile(&p))
        || !launch_modes::available(&p).contains(&m.mode.as_str())
    {
        return Err("Unsupported party profile".into());
    }
    let mut sum = 0;
    let mut names = HashSet::new();
    for e in &m.files {
        folder(&e.kind)?;
        catalog::filename(&json!({"filename":e.name}), &e.kind)?;
        if !valid_hash(&e.hash)
            || e.size == 0
            || e.size > MAX
            || !names.insert((&e.kind, e.name.to_lowercase()))
        {
            return Err("Invalid party file list".into());
        }
        sum += e.size;
        if sum > 4 * 1024 * 1024 * 1024 {
            return Err("Party profile exceeds 4 GiB".into());
        }
    }
    Ok(())
}
#[derive(Default)]
struct Offered {
    paths: HashMap<String, PathBuf>,
    hashes: HashMap<PathBuf, (u64, std::time::SystemTime, String)>,
}
static OFFER: OnceLock<Mutex<Offered>> = OnceLock::new();
fn offer(rt: &Runtime, id: &str) -> Result<Value, String> {
    let mut last = OFFER.get_or_init(Default::default).lock().unwrap();
    Ok(json!(scan_profile(rt, id, &mut last)?))
}
fn scan_profile(rt: &Runtime, id: &str, last: &mut Offered) -> Result<Manifest, String> {
    let p = catalog::profile(rt, id)?;
    let root = game_dir(rt, &p)?;
    let game = launch_modes::directory(&root, &p)?;
    let managed = crate::managed_mod_names(&game);
    let mut entries = vec![];
    let mut paths = HashMap::new();
    let mut hashes = HashMap::new();
    for kind in ["Mods", "Packs", "Shaders"] {
        let dir = if kind == "Mods" { &game } else { &root }.join(folder(kind)?);
        if !dir.exists() {
            continue;
        }
        if !dir
            .canonicalize()
            .map_err(err)?
            .starts_with(rt.root.canonicalize().map_err(err)?)
        {
            return Err("External profile directory cannot be shared".into());
        }
        for f in fs::read_dir(dir).map_err(err)? {
            let f = f.map_err(err)?;
            let path = f.path();
            let name = f.file_name().to_string_lossy().into_owned();
            if !regular(&path) || !name.ends_with(if kind == "Mods" { ".jar" } else { ".zip" }) {
                continue;
            }
            let meta = f.metadata().map_err(err)?;
            let stamp = meta.modified().map_err(err)?;
            if meta.len() > MAX || entries.len() >= 512 {
                return Err("Party file limit reached".into());
            }
            let hash = match last.hashes.get(&path) {
                Some((n, t, h)) if *n == meta.len() && *t == stamp => h.clone(),
                _ => catalog::hash(&path)?,
            };
            hashes.insert(path.clone(), (meta.len(), stamp, hash.clone()));
            let builtin = kind == "Mods" && managed.contains(&name);
            if !builtin {
                paths.insert(hash.clone(), path);
            }
            entries.push(Entry {
                name,
                kind: kind.into(),
                size: meta.len(),
                hash,
                managed: builtin,
            });
        }
    }
    entries.sort_by(|a, b| (&a.kind, &a.name).cmp(&(&b.kind, &b.name)));
    let m = Manifest {
        name: field(&p, "name")?.into(),
        version: field(&p, "version")?.into(),
        loader: field(&p, "loader")?.into(),
        channel: crate::versions::channel(&p).into(),
        pin: p["loaderVersion"].as_str().map(String::from),
        mode: launch_modes::selected(&p).into(),
        removed_official: crate::official_mods::removed(&game,&p)?,
        fabric_api: p["fabricApi"]["id"].as_str().map(str::to_owned),
        files: entries,
    };
    validate(&m)?;
    *last = Offered { paths, hashes };
    Ok(m)
}
fn cache(rt: &Runtime, hash: &str) -> Result<PathBuf, String> {
    if !valid_hash(hash) {
        return Err("Invalid file hash".into());
    }
    let dir = rt.root.join("party-cache");
    fs::create_dir_all(&dir).map_err(err)?;
    Ok(dir.join(hash))
}
fn legacy_id(scope: &str, owner: &str, m: &Manifest) -> String {
    let digest = Sha256::digest(
        serde_json::to_vec(&(scope, owner, m)).expect("serializable party manifest"),
    );
    uuid::Uuid::new_v3(&uuid::Uuid::NAMESPACE_OID, &digest).to_string()
}
struct GuestPaths {
    id: String,
    dest: PathBuf,
    source: PathBuf,
    previous: Option<Manifest>,
    older: Vec<PathBuf>,
}
fn guest_paths(rt: &Runtime, m: &Manifest, owner: &str, scope: &str) -> Result<GuestPaths, String> {
    let host = uuid::Uuid::parse_str(owner).map_err(err)?.to_string();
    let id = uuid::Uuid::new_v3(
        &uuid::Uuid::NAMESPACE_OID,
        &serde_json::to_vec(&("unbox-party-host-v1", scope, &host)).map_err(err)?,
    )
    .to_string();
    let dest = profile_dir(rt, &id)?;
    // Beta.4 included the full manifest in the UUID, and did not store the host.
    let mut previous = None;
    let mut source = dest.clone();
    let mut older = Vec::new();
    if !dest.exists() {
        let exact = legacy_id(scope, owner, m);
        let mut candidates = Vec::new();
        if let Ok(dirs) = fs::read_dir(dest.parent().unwrap()) {
            for entry in dirs.flatten() {
                if !entry.file_type().is_ok_and(|t| t.is_dir()) {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().into_owned();
                if uuid::Uuid::parse_str(&name).is_err() {
                    continue;
                }
                let path = entry.path();
                let Ok(bytes) = fs::read(path.join("profile.json")) else {
                    continue;
                };
                let Ok(p) = serde_json::from_slice::<Value>(&bytes) else {
                    continue;
                };
                if p["partyGuest"] != true || p["id"] != name || !p["partyHost"].is_null() {
                    continue;
                }
                let manifest = if name == exact {
                    m.clone()
                } else {
                    let Ok(mut old) = scan_profile(rt, &name, &mut Offered::default()) else {
                        continue;
                    };
                    if legacy_id(scope, owner, &old) != name {
                        old.files.retain(|e| !e.managed);
                        if legacy_id(scope, owner, &old) != name {
                            continue;
                        }
                    }
                    old
                };
                let modified = path
                    .join("profile.json")
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok());
                candidates.push((name == exact, modified, path, manifest));
            }
        }
        candidates.sort_by_key(|(exact, time, ..)| (*exact, *time));
        if let Some((_, _, path, manifest)) = candidates.pop() {
            source = path;
            previous = Some(manifest);
            older = candidates.into_iter().map(|(_, _, path, _)| path).collect();
        }
    }
    if source.exists() {
        if !source.symlink_metadata().is_ok_and(|m| m.is_dir()) {
            return Err("Invalid party folder".into());
        }
        let p: Value = serde_json::from_slice(&fs::read(source.join("profile.json")).map_err(err)?)
            .map_err(err)?;
        if p["partyGuest"] != true
            || p["id"].as_str() != source.file_name().and_then(|n| n.to_str())
            || (source == dest && (p["partyHost"] != host || p["partyAccount"] != scope))
        {
            return Err("Party profile directory conflict".into());
        }
    }
    Ok(GuestPaths {
        id,
        dest,
        source,
        previous,
        older,
    })
}
fn file_paths(root: &Path, m: &Manifest, id: &str) -> Result<Vec<PathBuf>, String> {
    let base = if m.version == "1.8.9" {
        root.join("unpvp-ui")
    } else {
        root.to_path_buf()
    };
    let active = launch_modes::directory(&base, &profile(m, id))?;
    m.files
        .iter()
        .map(|e| {
            let path = if e.kind == "Mods" { &active } else { &base }
                .join(folder(&e.kind)?)
                .join(&e.name);
            let mut ancestor = path.parent();
            while let Some(dir) = ancestor {
                if dir == root {
                    break;
                }
                if dir.symlink_metadata().is_ok_and(|v| !v.is_dir()) {
                    return Err("Invalid party content folder".into());
                }
                ancestor = dir.parent();
            }
            Ok(path)
        })
        .collect()
}
fn matches_file(path: &Path, e: &Entry) -> bool {
    regular(path)
        && path.metadata().is_ok_and(|m| m.len() == e.size)
        && catalog::hash(path).as_deref() == Ok(&e.hash)
}
const STAMPS: &str = "party-file-stamps.json";
fn read_stamps(root: &Path) -> Value {
    fs::read(root.join(STAMPS))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or(Value::Null)
}
fn stamp_key(root: &Path, file: &Path) -> String {
    file.strip_prefix(root)
        .expect("party path inside profile")
        .to_string_lossy()
        .into_owned()
}
fn installed_matches(root: &Path, file: &Path, e: &Entry, stamps: &Value) -> bool {
    if !regular(file) {
        return false;
    }
    let prior = &stamps[stamp_key(root, file)];
    if prior["hash"] == e.hash
        && prior["stamp"]["bytes"] == e.size
        && crate::unpvp::file_stamp(file).is_some_and(|current| prior["stamp"] == current)
    {
        return true;
    }
    matches_file(file, e)
}
fn needed(rt: &Runtime, m: &Manifest, owner: &str, scope: &str) -> Result<Value, String> {
    validate(m)?;
    let GuestPaths { id, source, .. } = guest_paths(rt, m, owner, scope)?;
    let paths = file_paths(&source, m, &id)?;
    let stamps = read_stamps(&source);
    Ok(json!(m
        .files
        .iter()
        .zip(paths)
        .filter(|(e, p)| !e.managed && !installed_matches(&source, p, e, &stamps))
        .map(|(e, _)| &e.hash)
        .collect::<HashSet<_>>()))
}
fn install(rt: &Runtime, m: Manifest, owner: &str, scope: &str) -> Result<Value, String> {
    validate(&m)?;
    let job = rt.job.lock().unwrap();
    if job["busy"] == true {
        return Err("Close Minecraft before joining".into());
    }
    let GuestPaths {
        id,
        dest,
        source,
        previous: legacy,
        older,
    } = guest_paths(rt, &m, owner, scope)?;
    fs::create_dir_all(dest.parent().unwrap()).map_err(err)?;
    let temp = tempfile::Builder::new()
        .prefix(".party-")
        .tempdir_in(dest.parent().unwrap())
        .map_err(err)?;
    let fresh = !source.exists();
    let working = if fresh {
        temp.path().join("profile")
    } else {
        source.clone()
    };
    let mut p = profile(&m, &id);
    p["partyHost"] = json!(uuid::Uuid::parse_str(owner).map_err(err)?.to_string());
    p["partyAccount"] = json!(scope);
    p["partyManifest"] = json!(&m);
    let paths = file_paths(&working, &m, &id)?;
    let previous = if legacy.is_some() {
        legacy
    } else if fresh {
        None
    } else {
        let old: Value =
            serde_json::from_slice(&fs::read(working.join("profile.json")).map_err(err)?)
                .map_err(err)?;
        old.get("partyManifest")
            .map(|v| serde_json::from_value::<Manifest>(v.clone()).map_err(err))
            .transpose()?
    };
    // Stage changed bytes before touching the working environment. Files omitted
    // from the previous Party manifest (e.g. saves and local settings) are personal.
    let mut changes = Vec::<(PathBuf, Option<PathBuf>)>::new();
    if let Some(before) = previous {
        validate(&before)?;
        let keep: HashSet<_> = paths.iter().collect();
        for (old, path) in before.files.iter().zip(file_paths(&working, &before, &id)?) {
            if !keep.contains(&path)
                && (!old.managed
                    || before.version != m.version
                    || before.loader != m.loader
                    || before.channel != m.channel)
                && regular(&path)
            {
                changes.push((path, None));
            }
        }
    }
    let retired: HashSet<_> = changes
        .iter()
        .filter_map(|(p, _)| p.canonicalize().ok())
        .collect();
    let stamps = read_stamps(&working);
    for (i, (e, to)) in m.files.iter().zip(paths.iter().cloned()).enumerate() {
        let existing = !e.managed && installed_matches(&working, &to, e, &stamps);
        // On case-insensitive volumes a case-only rename resolves to the file we
        // are about to retire. Stage its verified bytes under the new spelling.
        if e.managed || (existing && !to.canonicalize().is_ok_and(|p| retired.contains(&p))) {
            continue;
        }
        let staged = temp.path().join(format!("file-{i}"));
        let src = if existing {
            to.clone()
        } else {
            cache(rt, &e.hash)?
        };
        if !regular(&src) {
            return Err(format!("Missing party file: {}", e.name));
        }
        fs::copy(src, &staged).map_err(err)?;
        if !matches_file(&staged, e) {
            return Err(format!("File verification failed: {}", e.name));
        }
        changes.push((to, Some(staged)));
    }
    for (name, bytes) in [
        ("launch-mode.txt", m.mode.as_bytes().to_vec()),
        ("profile.json", serde_json::to_vec(&p).map_err(err)?),
    ] {
        let to = working.join(name);
        if fs::read(&to).ok().as_ref() == Some(&bytes) {
            continue;
        }
        let staged = temp.path().join(name);
        fs::write(&staged, bytes).map_err(err)?;
        changes.push((to, Some(staged)));
    }
    let mut rollback = Vec::new();
    let result = (|| -> Result<(), String> {
        for (i, (to, staged)) in changes.iter().enumerate() {
            fs::create_dir_all(to.parent().unwrap()).map_err(err)?;
            let backup = if to.symlink_metadata().is_ok() {
                if !regular(to) {
                    return Err("Unexpected party file type".into());
                }
                let bk = temp.path().join(format!("original-{i}"));
                fs::rename(to, &bk).map_err(err)?;
                Some(bk)
            } else {
                None
            };
            rollback.push((to, backup));
            if let Some(path) = staged {
                fs::rename(path, to).map_err(err)?
            }
        }
        if working != dest {
            fs::rename(&working, &dest).map_err(err)?
        }
        Ok(())
    })();
    if let Err(error) = result {
        for (to, backup) in rollback.into_iter().rev() {
            if regular(to) {
                fs::remove_file(to).map_err(err)?
            }
            if let Some(original) = backup {
                fs::rename(original, to).map_err(err)?
            }
        }
        return Err(error);
    }
    let mut verified = serde_json::Map::new();
    for (e, to) in m.files.iter().zip(paths).filter(|(e, _)| !e.managed) {
        let key = stamp_key(&working, &to);
        if let Some(stamp) = crate::unpvp::file_stamp(&dest.join(&key)) {
            verified.insert(key, json!({"hash":e.hash,"stamp":stamp}));
        }
    }
    let verified = Value::Object(verified);
    if verified != stamps {
        // A missing receipt only makes the next join rehash the local file.
        let _ = crate::atomic(&dest.join(STAMPS), &serde_json::to_vec(&verified).unwrap());
    }
    // Keep any local worlds from earlier, positively identified snapshots recoverable.
    for old in older {
        let backup = rt.root.join("party-archive").join(old.file_name().unwrap());
        if !backup.exists() {
            fs::create_dir_all(backup.parent().unwrap()).map_err(err)?;
            fs::rename(old, backup).map_err(err)?;
        }
    }
    Ok(json!({"id":id,"mode":m.mode}))
}
#[tauri::command]
pub async fn party(
    rt: tauri::State<'_, Runtime>,
    op: String,
    args: Value,
) -> Result<Value, String> {
    if matches!(op.as_str(), "host" | "join" | "poll" | "answer" | "leave") {
        return crate::social::collaboration_request(&rt, &format!("party/{op}"), args).await;
    }
    let scope = if matches!(op.as_str(), "needed" | "install") {
        crate::social::collaboration_scope(&rt).await?
    } else {
        String::new()
    };
    let rt = rt.inner().clone();
    tauri::async_runtime::spawn_blocking(move || match op.as_str() {
        "needed" => needed(
            &rt,
            &serde_json::from_value(args["manifest"].clone()).map_err(err)?,
            field(&args, "host")?,
            &scope,
        ),
        "validate" => {
            let m: Manifest = serde_json::from_value(args["manifest"].clone()).map_err(err)?;
            validate(&m)?;
            Ok(Value::Null)
        }
        "offer" => offer(&rt, field(&args, "id")?),
        "read" => {
            let h = field(&args, "hash")?;
            let path = OFFER
                .get_or_init(Default::default)
                .lock()
                .unwrap()
                .paths
                .get(h)
                .cloned()
                .ok_or("File is no longer offered")?;
            if !regular(&path) {
                return Err("Host file changed".into());
            }
            let mut f = fs::File::open(path).map_err(err)?;
            let at = args["offset"].as_u64().ok_or("Invalid offset")?;
            if at >= f.metadata().map_err(err)?.len() {
                return Err("Invalid read offset".into());
            }
            f.seek(SeekFrom::Start(at)).map_err(err)?;
            let mut bytes = vec![];
            f.take(CHUNK).read_to_end(&mut bytes).map_err(err)?;
            Ok(json!(STANDARD.encode(bytes)))
        }
        "offset" | "append" => {
            let h = field(&args, "hash")?;
            let path = cache(&rt, h)?;
            let size = args["size"]
                .as_u64()
                .filter(|n| *n > 0 && *n <= MAX)
                .ok_or("Invalid file size")?;
            let part = path.with_extension("part");
            if regular(&path) {
                if path.metadata().map_err(err)?.len() == size
                    && (op != "offset" || catalog::hash(&path)? == h)
                {
                    return Ok(json!(size));
                }
                fs::remove_file(&path).map_err(err)?
            }
            let mut f = fs::OpenOptions::new()
                .append(true)
                .create(true)
                .open(&part)
                .map_err(err)?;
            let mut at = f.metadata().map_err(err)?.len();
            if at > size {
                f.set_len(0).map_err(err)?;
                at = 0
            }
            if op == "append" {
                let encoded = field(&args, "data")?;
                if encoded.len() > 65536 || args["offset"].as_u64() != Some(at) {
                    return Err("Incorrect transfer offset".into());
                }
                let bytes = STANDARD.decode(encoded).map_err(err)?;
                if bytes.is_empty() || at + bytes.len() as u64 > size {
                    return Err("Invalid party data".into());
                }
                f.write_all(&bytes).map_err(err)?;
                at += bytes.len() as u64
            }
            drop(f);
            if at == size {
                if catalog::hash(&part)? != h {
                    fs::remove_file(part).map_err(err)?;
                    return Err("Party file checksum mismatch; retry Launch".into());
                }
                fs::rename(part, path).map_err(err)?
            }
            Ok(json!(at))
        }
        "install" => install(
            &rt,
            serde_json::from_value(args["manifest"].clone()).map_err(err)?,
            field(&args, "host")?,
            &scope,
        ),
        _ => Err("Unknown party action".into()),
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn party_installs_reviewed_content_outside_the_players_profile() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let rt = Runtime {
            root: root.clone(),
            resources: root.clone(),
            job: Default::default(),
            auth: Default::default(),
            social: Default::default(),
        };
        let id = uuid::Uuid::new_v4().to_string();
        let dir = profile_dir(&rt, &id).unwrap();
        crate::atomic(&dir.join("profile.json"),&serde_json::to_vec(&json!({"id":id,"name":"Source","version":"26.3","loader":"fabric","channel":"beta"})).unwrap()).unwrap();
        for (kind, name) in [
            ("mods", "public.jar"),
            ("resourcepacks", "terrain.zip"),
            ("shaderpacks", "sky.zip"),
        ] {
            crate::atomic(&dir.join(kind).join(name), name.as_bytes()).unwrap();
        }
        let m: Manifest = serde_json::from_value(offer(&rt, &id).unwrap()).unwrap();
        assert_eq!(m.files.len(), 3);
        assert!(!root.join("party-cache").exists());
        assert!(install(&rt, m.clone(), &id, "guest").is_err());
        for e in &m.files {
            fs::write(cache(&rt, &e.hash).unwrap(), e.name.as_bytes()).unwrap();
        }
        let dest = install(&rt, m.clone(), &id, "guest").unwrap();
        assert_ne!(dest["id"], id);
        let d = profile_dir(&rt, dest["id"].as_str().unwrap()).unwrap();
        assert!(d.join("shaderpacks/sky.zip").is_file());
        let mut bad = m.clone();
        bad.files[0].name = "../escape.jar".into();
        assert!(validate(&bad).is_err());
        fs::write(cache(&rt, &m.files[0].hash).unwrap(), b"corrupt").unwrap();
        assert!(needed(&rt, &m, &id, "guest")
            .unwrap()
            .as_array()
            .unwrap()
            .is_empty());
        assert_eq!(install(&rt, m.clone(), &id, "guest").unwrap(), dest);
        fs::create_dir_all(d.join("saves/personal")).unwrap();
        let mut changed = m.clone();
        changed.name = "Renamed host profile".into();
        changed.files.retain(|e| e.name != "terrain.zip");
        let mark = fs::metadata(d.join("mods/public.jar"))
            .unwrap()
            .modified()
            .unwrap();
        assert_eq!(install(&rt, changed.clone(), &id, "guest").unwrap(), dest);
        assert!(!d.join("resourcepacks/terrain.zip").exists());
        assert!(d.join("saves/personal").exists());
        assert_eq!(
            mark,
            fs::metadata(d.join("mods/public.jar"))
                .unwrap()
                .modified()
                .unwrap()
        );
        changed.files[0].hash = "1".repeat(128);
        assert!(install(&rt, changed, &id, "guest").is_err());
        assert!(d.join("mods/public.jar").is_file());
        assert_ne!(
            guest_paths(&rt, &m, &uuid::Uuid::new_v4().to_string(), "guest")
                .unwrap()
                .id,
            dest["id"]
        );
        assert_ne!(
            guest_paths(&rt, &m, &id, "other account").unwrap().id,
            dest["id"]
        );
        let prior_id = legacy_id("guest", &id, &m);
        let prior = profile_dir(&rt, &prior_id).unwrap();
        fs::rename(&d, &prior).unwrap();
        crate::atomic(
            &prior.join("profile.json"),
            &serde_json::to_vec(&profile(&m, &prior_id)).unwrap(),
        )
        .unwrap();
        fs::write(prior.join("resourcepacks/terrain.zip"), b"terrain.zip").unwrap();
        let mut incoming = m.clone();
        incoming.name = "Next session".into();
        assert_eq!(
            guest_paths(&rt, &incoming, &id, "guest").unwrap().source,
            prior
        );
        assert_eq!(install(&rt, incoming, &id, "guest").unwrap(), dest);
        assert!(d.join("saves/personal").exists());
        assert!(!prior.exists());
        fs::remove_dir_all(root).unwrap();
    }
}
