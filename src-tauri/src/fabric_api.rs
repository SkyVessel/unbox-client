//! Resolve the publisher's latest stable Fabric API for the exact game version.
//! A profile keeps its accepted release; members only receive the Modrinth version ID.
use crate::{atomic, catalog, launch_modes, profile_dir, Runtime};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::LazyLock,
    time::Duration,
};

const PROJECT: &str = "P7dR8mSH";
static SHIPPED: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../resources/fabric-api-releases.json")).unwrap()
});

fn http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .user_agent(concat!("UnboxCommunity/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(8))
        .timeout(Duration::from_secs(90))
        .build()
        .map_err(|e| e.to_string())
}
fn release(raw: &Value, mc: &str) -> Option<Value> {
    if raw["project_id"] != PROJECT
        || raw["version_type"] != "release"
        || !raw["loaders"].as_array()?.iter().any(|l| l == "fabric")
        || !raw["game_versions"].as_array()?.iter().any(|v| v == mc)
    {
        return None;
    }
    let files = raw["files"].as_array()?;
    let f = files
        .iter()
        .find(|f| f["primary"] == true)
        .or(files.first())?;
    let id = raw["id"].as_str()?;
    catalog::identifier(id).ok()?;
    let name = catalog::filename(f, "Mods").ok()?;
    let url = f["url"].as_str()?;
    if !url.starts_with(&format!(
        "https://cdn.modrinth.com/data/{PROJECT}/versions/"
    )) {
        return None;
    }
    for (algo, len) in [("sha1", 40), ("sha512", 128)] {
        let h = f["hashes"][algo].as_str()?;
        if h.len() != len || !h.bytes().all(|c| c.is_ascii_hexdigit()) {
            return None;
        }
    }
    Some(
        json!({"id":id,"version":raw["version_number"].as_str()?,"gameVersions":raw["game_versions"],
        "filename":name,"sha1":f["hashes"]["sha1"],"sha512":f["hashes"]["sha512"],"size":f["size"],"url":url}),
    )
}

async fn latest(rt: &Runtime, mc: &str) -> Result<Value, String> {
    let dir = rt.root.join("runtime/fabric-api/versions");
    if mc.is_empty()
        || mc.len() > 80
        || !mc
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
    {
        return Err("Invalid Minecraft version".into());
    }
    let cached = dir.join(format!("{mc}.json"));
    let saved = fs::read(&cached)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    if fs::metadata(&cached)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .is_some_and(|age| age < Duration::from_secs(3600))
    {
        if let Some(v) = &saved {
            return Ok(v.clone());
        }
    }
    let query = [
        ("loaders", json!(["fabric"]).to_string()),
        ("game_versions", json!([mc]).to_string()),
        ("include_changelog", "false".into()),
    ];
    let result = tokio::time::timeout(
        Duration::from_secs(8),
        catalog::get(&http()?, &format!("project/{PROJECT}/version"), &query),
    )
    .await;
    if let Ok(Ok(raw)) = result {
        let found = raw
            .as_array()
            .and_then(|a| {
                a.iter()
                    .filter_map(|r| Some((r["date_published"].as_str()?, release(r, mc)?)))
                    .max_by_key(|(t, _)| *t)
            })
            .map(|(_, v)| v);
        let pin = found.ok_or("No stable Fabric API release for this Minecraft version")?;
        atomic(&cached, &serde_json::to_vec(&pin).unwrap())?;
        return Ok(pin);
    }
    saved
        .or_else(|| SHIPPED.get(mc).cloned())
        .ok_or("Cannot check Fabric API releases while offline".into())
}
pub async fn initialize(rt: &Runtime, p: &mut Value) {
    if p["loader"] == "fabric" && SHIPPED.get(p["version"].as_str().unwrap_or("")).is_some() {
        if let Ok(v) = latest(rt, p["version"].as_str().unwrap()).await {
            p["fabricApi"] = v;
        }
    }
}
pub async fn exact(rt: &Runtime, mc: &str, id: &str) -> Result<Value, String> {
    catalog::identifier(id)?;
    let pin = &SHIPPED[mc];
    if pin["id"] == id {
        return Ok(pin.clone());
    }
    let path = rt
        .root
        .join("runtime/fabric-api/releases")
        .join(format!("{id}.json"));
    let raw = match fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
    {
        Some(raw) => raw,
        None => catalog::get(&http()?, &format!("version/{id}"), &[]).await?,
    };
    let pin = release(&raw, mc)
        .filter(|v| v["id"] == id)
        .ok_or("Shared Fabric API release is incompatible")?;
    if !path.is_file() {
        atomic(&path, &serde_json::to_vec(&raw).unwrap())?
    }
    Ok(pin)
}

pub fn override_pack(entries: &mut [Value], p: &Value) {
    let pin = &p["fabricApi"];
    if p["loader"] != "fabric"
        || !pin["gameVersions"]
            .as_array()
            .is_some_and(|a| a.contains(&p["version"]))
    {
        return;
    }
    for e in entries.iter_mut().filter(|e| e["slug"] == "fabric-api") {
        e["metadataSha1"] = e["sha1"].clone();
        for k in ["id", "version", "filename", "sha1", "sha512", "size", "url"] {
            e[k] = pin[k].clone();
        }
    }
}
fn version_order(s: &str) -> Option<Vec<u32>> {
    s.split(['+', '-'])
        .next()?
        .split('.')
        .map(str::parse)
        .collect::<Result<Vec<_>, _>>()
        .ok()
}
fn newer(next: &Value, old: &str) -> bool {
    version_order(next["version"].as_str().unwrap_or(""))
        .zip(version_order(old))
        .is_some_and(|(a, b)| a > b)
}
fn api_jars(mods: &Path) -> Result<Vec<(PathBuf, String)>, String> {
    if !mods.is_dir() {
        return Ok(vec![]);
    }
    let mut found = vec![];
    for e in fs::read_dir(mods).map_err(|e| e.to_string())? {
        let e = e.map_err(|e| e.to_string())?;
        let p = e.path();
        if !e.file_type().map_err(|e| e.to_string())?.is_file()
            || !p
                .file_name()
                .and_then(|n| n.to_str())
                .is_some_and(|n| n.ends_with(".jar") || n.ends_with(".jar.disabled"))
        {
            continue;
        }
        let Ok(f) = fs::File::open(&p) else { continue };
        let Ok(mut zip) = zip::ZipArchive::new(f) else {
            continue;
        };
        let Ok(file) = zip.by_name("fabric.mod.json") else {
            continue;
        };
        if let Ok(m) = crate::content::fabric_metadata(file) {
            if matches!(m["id"].as_str(), Some("fabric-api" | "fabric")) {
                if let Some(version) = m["version"].as_str() {
                    found.push((p, version.into()))
                }
            }
        }
    }
    Ok(found)
}
fn old_pin(p: &Value) -> Result<Option<Value>, String> {
    Ok(catalog::bundled(p)?
        .into_iter()
        .find(|e| e["slug"] == "fabric-api"))
}

// Replace only the previous Fabric API. Verify the new file first and keep the
// original in the profile's backup folder, including on Windows rename failures.
fn replace(
    mods: &Path,
    old: &Path,
    old_hash: &str,
    pin: &Value,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    use sha2::{Digest, Sha512};
    if format!("{:x}", Sha512::digest(bytes)) != pin["sha512"].as_str().unwrap_or("") {
        return Err("Fabric API checksum mismatch".into());
    }
    if catalog::hash(old)? != old_hash {
        return Err("Fabric API changed. Check for updates again.".into());
    }
    let disabled = old
        .file_name()
        .unwrap()
        .to_string_lossy()
        .ends_with(".disabled");
    let name = catalog::filename(pin, "Mods")?;
    let dest = mods.join(format!("{name}{}", if disabled { ".disabled" } else { "" }));
    if dest != old && dest.exists() && catalog::hash(&dest)? != pin["sha512"].as_str().unwrap_or("")
    {
        return Err("Another file already uses the new Fabric API filename.".into());
    }
    let backup = mods
        .parent()
        .unwrap()
        .join("unbox-backups/fabric-api")
        .join(old_hash)
        .join(old.file_name().unwrap());
    atomic(&backup, &fs::read(old).map_err(|e| e.to_string())?)?;
    atomic(&dest, bytes)?;
    if old != dest {
        fs::remove_file(old).map_err(|e| e.to_string())?;
    }
    Ok(dest)
}
async fn artifact(rt: &Runtime, pin: &Value) -> Result<Vec<u8>, String> {
    let path = rt.root.join("runtime/fabric-api").join(format!(
        "{}.jar",
        pin["sha512"].as_str().ok_or("Missing API hash")?
    ));
    crate::launcher::download(
        &http()?,
        pin["url"].as_str().ok_or("Missing API URL")?,
        &path,
        pin["sha1"].as_str(),
    )
    .await?;
    fs::read(path).map_err(|e| e.to_string())
}

pub async fn prepare(
    rt: &Runtime,
    game: &Path,
    p: &Value,
    excluded: &crate::official_mods::Removed,
) -> Result<(), String> {
    if p["loader"] != "fabric"
        || p["fabricApi"].is_null()
        || launch_modes::selected(p) == launch_modes::OWN
        || excluded.contains("fabric-api")
    {
        return Ok(());
    }
    let pin = &p["fabricApi"];
    let mods = game.join("mods");
    // Normally there is nothing to migrate. Both receipt types are needed for
    // older Fabric client packs and the isolated FPS directory.
    for manifest in ["unbox-performance-lock.json", "unbox-beta-mods.json"] {
        let Ok(data) = fs::read(game.join(manifest)) else {
            continue;
        };
        let entries: Vec<Value> = serde_json::from_slice(&data).map_err(|e| e.to_string())?;
        for e in entries
            .iter()
            .filter(|e| e["slug"] == "fabric-api" && e["sha512"] != pin["sha512"])
        {
            for suffix in ["", ".disabled"] {
                let old = mods.join(format!("{}{suffix}", catalog::filename(e, "Mods")?));
                if old.is_file() {
                    replace(
                        &mods,
                        &old,
                        e["sha512"].as_str().ok_or("Missing old API hash")?,
                        pin,
                        &artifact(rt, pin).await?,
                    )?;
                }
            }
        }
    }
    Ok(())
}

async fn host_may_update(rt: &Runtime, id: &str) -> Result<bool, String> {
    let saved: Value = fs::read(rt.root.join("state.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(Value::Null);
    let scope = crate::social::collaboration_scope_for(&saved["account"]);
    let links: Value = fs::read(rt.root.join(format!("collaboration-{scope}.json")))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or(Value::Null);
    if let Some(remote) = links[id]["id"].as_str() {
        let record =
            crate::social::collaboration_request(rt, "profiles/get", json!({"id":remote})).await?;
        return Ok(record["owner"].is_string()
            && record["owner"] == rt.social.lock().await.view["self"]["id"]);
    }
    Ok(true)
}

#[tauri::command]
pub async fn fabric_api_update(
    rt: tauri::State<'_, Runtime>,
    id: String,
    mode: String,
    accept: Option<String>,
) -> Result<Value, String> {
    update(&rt, &id, &mode, accept.as_deref()).await
}

async fn update(rt: &Runtime, id: &str, mode: &str, accept: Option<&str>) -> Result<Value, String> {
    let p = catalog::profile(rt, id)?;
    if p["loader"] != "fabric"
        || p["sharedHost"].is_string()
        || p["partyGuest"] == true
        || launch_modes::selected(&p) != mode
    {
        return Ok(Value::Null);
    }
    let root = profile_dir(&rt, &id)?;
    let game = launch_modes::directory(&root, &p)?;
    if crate::official_mods::removed(&game, &p)?.contains("fabric-api") {
        return Ok(Value::Null);
    }
    let own = mode == launch_modes::OWN;
    let mods = game.join("mods");
    let mut previous = None;
    let old = if own {
        let mut jars = api_jars(&mods)?;
        if jars.len() != 1 {
            return Ok(Value::Null);
        }
        let (path, version) = jars.pop().unwrap();
        previous = Some(path);
        version
    } else {
        let Some(pin) = old_pin(&p)? else {
            return Ok(Value::Null);
        };
        pin["version"].as_str().unwrap_or("").to_owned()
    };
    let next = latest(&rt, p["version"].as_str().unwrap_or("")).await?;
    if !newer(&next, &old) {
        return Ok(Value::Null);
    }
    let allowed = host_may_update(&rt, &id).await?;
    let Some(wanted) = accept else {
        return Ok(
            json!({"current":old,"latest":next["version"],"id":next["id"],"hostOnly":!allowed}),
        );
    };
    if !allowed {
        return Err("Only the shared profile owner can update Fabric API".into());
    }
    if next["id"] != wanted {
        return Err("A newer release is available. Check again before updating.".into());
    }
    let file = if let Some(path) = previous {
        let sha = catalog::hash(&path)?;
        let known = catalog::get(
            &http()?,
            &format!("version_file/{sha}"),
            &[("algorithm", "sha512".into())],
        )
        .await?;
        if known["project_id"] != PROJECT {
            return Err(
                "This Fabric API file is customized. Replace it manually to preserve your changes."
                    .into(),
            );
        }
        Some((path, sha, artifact(&rt, &next).await?))
    } else {
        None
    };
    let job = rt.job.lock().unwrap();
    if job["busy"] == true {
        return Err("Close Minecraft before updating Fabric API".into());
    }
    if catalog::profile(&rt, &id)? != p {
        return Err("Profile changed. Check for updates again.".into());
    }
    if let Some((path, sha, bytes)) = file {
        let dest = replace(&mods, &path, &sha, &next, &bytes)?;
        let mut index = catalog::index(&mods);
        let old_key = path.file_name().unwrap().to_string_lossy();
        let mut e = index
            .as_object_mut()
            .and_then(|o| o.remove(old_key.as_ref()))
            .unwrap_or(json!({}));
        e["projectId"] = json!(PROJECT);
        e["versionId"] = next["id"].clone();
        e["sha512"] = next["sha512"].clone();
        e["title"] = json!("Fabric API");
        index[dest.file_name().unwrap().to_string_lossy().as_ref()] = e;
        atomic(
            &mods.join(".unbox-modrinth.json"),
            &serde_json::to_vec(&index).unwrap(),
        )?;
    } else {
        let path = root.join("profile.json");
        let mut stored: Value =
            serde_json::from_slice(&fs::read(&path).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
        stored["fabricApi"] = next;
        atomic(&path, &serde_json::to_vec_pretty(&stored).unwrap())?;
    }
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sha2::{Digest, Sha512};
    #[tokio::test]
    async fn old_profiles_keep_the_pack_until_accepted_new_profiles_start_current_and_own_is_empty()
    {
        let tmp = tempfile::tempdir().unwrap();
        let rt = Runtime {
            root: tmp.path().into(),
            resources: PathBuf::from(env!("CARGO_MANIFEST_DIR")),
            job: Default::default(),
            auth: Default::default(),
            social: Default::default(),
        };
        let pin = SHIPPED["26.3"].clone();
        let id = uuid::Uuid::new_v4().to_string();
        let dir = profile_dir(&rt, &id).unwrap();
        atomic(
            &rt.root.join("runtime/fabric-api/versions/26.3.json"),
            &serde_json::to_vec(&pin).unwrap(),
        )
        .unwrap();
        let mut p = json!({"id":id,"version":"26.3","loader":"fabric","channel":"beta"});
        atomic(&dir.join("profile.json"), &serde_json::to_vec(&p).unwrap()).unwrap();
        let offer = update(&rt, &id, "client", None).await.unwrap();
        assert_eq!(offer["current"], "0.163.0+26.3");
        assert_eq!(offer["latest"], pin["version"]);
        assert!(catalog::profile(&rt, &id).unwrap()["fabricApi"].is_null());
        assert!(update(&rt, &id, "client", Some("stale")).await.is_err());
        update(&rt, &id, "client", pin["id"].as_str())
            .await
            .unwrap();
        assert!(update(&rt, &id, "client", None).await.unwrap().is_null());
        assert_eq!(
            old_pin(&catalog::profile(&rt, &id).unwrap())
                .unwrap()
                .unwrap()["sha512"],
            pin["sha512"]
        );
        atomic(&dir.join("launch-mode.txt"), b"own").unwrap();
        assert!(update(&rt, &id, "own", None).await.unwrap().is_null());
        assert!(catalog::bundled(&catalog::profile(&rt, &id).unwrap())
            .unwrap()
            .is_empty());
        initialize(&rt, &mut p).await;
        assert_eq!(p["fabricApi"]["id"], pin["id"]);
        assert!(!dir.join("mods").exists());
    }
    #[test]
    fn replacement_preserves_user_changes_and_a_disabled_jar() {
        let tmp = tempfile::tempdir().unwrap();
        let mods = tmp.path().join("mods");
        let path = mods.join("fabric-api-old.jar.disabled");
        atomic(&path, b"old").unwrap();
        let old = catalog::hash(&path).unwrap();
        let pin = json!({"filename":"fabric-api-stable.jar","sha512":format!("{:x}",Sha512::digest(b"stable"))});
        assert!(replace(&mods, &path, &old, &pin, b"corrupt").is_err());
        assert!(replace(&mods, &path, "other hash", &pin, b"stable").is_err());
        let new = replace(&mods, &path, &old, &pin, b"stable").unwrap();
        assert!(!path.exists());
        assert_eq!(new, mods.join("fabric-api-stable.jar.disabled"));
        assert_eq!(
            fs::read(
                tmp.path()
                    .join("unbox-backups/fabric-api")
                    .join(old)
                    .join("fabric-api-old.jar.disabled")
            )
            .unwrap(),
            b"old"
        );
    }
    #[test]
    fn upstream_filter_requires_a_stable_fabric_api_for_exact_minecraft() {
        let pin = &SHIPPED["1.16.5"];
        let raw = json!({"project_id":PROJECT,"version_type":"release","loaders":["fabric"],"game_versions":["1.16.5"],"id":pin["id"],"version_number":pin["version"],
            "files":[{"primary":false,"url":pin["url"],"filename":pin["filename"],"hashes":{"sha1":pin["sha1"],"sha512":pin["sha512"]},"size":pin["size"]}]});
        assert!(release(&raw, "1.16.5").is_some());
        assert!(release(&raw, "1.20.1").is_none());
        for (key, value) in [
            ("version_type", json!("beta")),
            ("project_id", json!("other")),
            ("loaders", json!(["neoforge"])),
        ] {
            let mut wrong = raw.clone();
            wrong[key] = value;
            assert!(release(&wrong, "1.16.5").is_none());
        }
    }
}
