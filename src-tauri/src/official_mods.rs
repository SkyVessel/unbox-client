//! The shipped pack is the default. A profile records only the projects it opts out of.
use crate::{atomic, catalog, launch_modes, Runtime};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::{
    collections::BTreeSet,
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::LazyLock,
};

pub type Removed = BTreeSet<String>;
static INDEX: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../resources/official-mod-index.json"))
        .expect("official mod index")
});

// Publisher artwork for the pinned pack. Real Modrinth project IDs come from the
// pack (or its CDN file URL). Local ports use only explicitly matched upstreams.
static PROJECT_ICONS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../resources/official-project-icons.json"))
        .expect("official project icons")
});
static FEATURES: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../resources/official-feature-index.json"))
        .expect("official feature index")
});

fn feature_catalog(p: &Value) -> Option<&'static serde_json::Map<String, Value>> {
    if launch_modes::selected(p) != launch_modes::CLIENT || crate::unpvp::clean_test(p) {
        return None;
    }
    let jar = crate::versions::profile_resource(p)
        .ok()?
        .strip_prefix("resources/")?;
    let index = FEATURES["engines"][jar].as_u64()? as usize;
    FEATURES["catalogs"][index].as_object()
}

// Official downloads with an Unbox settings card use a single launcher row.
fn module_for_file(e: &Value) -> &str {
    match info(e)["id"].as_str().unwrap_or("") {
        "inventoryprofilesnext" => "inventory",
        "itemphysiclite" => "items",
        "wick" => "dynamiclight",
        "easyshulkerboxes" => "shulker",
        "visualizerbookshelf" | "chiseledbookshelfvisualizer" | "chiseled-bookshelf-visualizer" => {
            "bookshelf"
        }
        "resourcify" => "resources",
        "spatial-gui" | "spatial_gui" => "spatial",
        "effortlessbuilding" => "building",
        "colourscroller" => "variants",
        "status-effect-bars" | "status_effect_bars" => "effectbars",
        "lookbehind" => "freelook",
        id => id,
    }
}

pub fn feature_argument(p: &Value, excluded: &Removed) -> Result<Option<String>, String> {
    let Some(catalog) = feature_catalog(p) else {
        return Ok(None);
    };
    if excluded.is_empty() {
        return Ok(None);
    }
    let mut ids: BTreeSet<String> = catalog
        .keys()
        .filter(|id| excluded.contains(&format!("builtin:{id}")))
        .cloned()
        .collect();
    for e in pack(p)?.iter().filter(|e| !keep(e, excluded)) {
        let id = module_for_file(e);
        if !id.is_empty() {
            ids.insert(id.to_owned());
        }
    }
    Ok((!ids.is_empty()).then(|| {
        format!(
            "-Dunbox.removedFeatures={}",
            ids.into_iter().collect::<Vec<_>>().join(",")
        )
    }))
}

fn state_file(game: &Path, p: &Value) -> PathBuf {
    let environment = json!([
        p["version"],
        p["loader"],
        crate::versions::channel(p),
        launch_modes::selected(p)
    ]);
    game.join(format!(
        "unbox-official-{:x}.json",
        Sha1::digest(environment.to_string())
    ))
}
pub fn removed(game: &Path, p: &Value) -> Result<Removed, String> {
    if (p["partyGuest"] == true || p["sharedWorldId"].is_string()) && p["removedOfficialMods"].is_array() {
        return serde_json::from_value(p["removedOfficialMods"].clone())
            .map_err(|_| "Invalid Party mod selection".into());
    }
    match fs::read(state_file(game, p)) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| "Cannot read this profile’s official mod selection".into()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Removed::new()),
        Err(e) => Err(e.to_string()),
    }
}
pub fn key(e: &Value) -> &str {
    e["slug"].as_str().or(e["name"].as_str()).unwrap_or("")
}
pub fn keep(e: &Value, excluded: &Removed) -> bool {
    !excluded.contains(key(e))
}
pub(crate) fn filename(e: &Value) -> &str {
    e["filename"].as_str().or(e["path"].as_str()).unwrap_or("")
}
fn info(e: &Value) -> &'static Value {
    &INDEX[e["metadataSha1"].as_str().or(e["sha1"].as_str()).unwrap_or("")]
}
fn title(e: &Value) -> &str {
    info(e)["title"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| key(e))
}

fn pack(p: &Value) -> Result<Vec<Value>, String> {
    if p["version"].is_null()
        || p["loader"].is_null()
        || launch_modes::selected(p) == launch_modes::OWN
    {
        return Ok(vec![]);
    }
    let mut entries = if p["version"] == "1.8.9" && p["loader"] == "forge" {
        let mut entries=crate::unpvp::performance_entries()?;
        if crate::unpvp::clean_test(p){entries.retain(|e|e["slug"]!="unbox-capes")}
        entries
    } else {
        catalog::bundled(p)?
    };
    let mut names = BTreeSet::new();
    entries.retain(|e| names.insert(filename(e).to_owned()));
    Ok(entries)
}
fn reason(p: &Value, item: &Value, entries: &[Value], excluded: &Removed) -> Option<String> {
    let slug = key(item);
    let id = info(item)["id"].as_str().unwrap_or(slug);
    if launch_modes::selected(p) == launch_modes::CLIENT
        && ((p["loader"] == "fabric" && slug == "fabric-api")
            || (p["version"] == "1.16.5" && slug == "modmenu")
            || (p["loader"] == "neoforge" && slug == "e4mc"))
    {
        return Some("Required by Unbox Client".into());
    }
    let required: Vec<_> = entries
        .iter()
        .filter(|e| {
            key(e) != slug
                && keep(e, excluded)
                && (info(e)["requires"].as_array().is_some_and(|deps| {
                    deps.iter()
                        .any(|dep| dep == id || (slug == "fabric-api" && dep == "fabric"))
                }) || e["dependencies"].as_array().is_some_and(|deps| {
                    item["projectId"].is_string()
                        && deps.iter().any(|dep| {
                            dep["type"] == "required" && dep["projectId"] == item["projectId"]
                        })
                }) || (p["version"] == "1.8.9"
                    && ((slug == "renderlib-1.8.9-port"
                        && matches!(key(e), "nothirium-1.8.9-port" | "entityculling-1.8.9-port"))
                        || (slug == "configurationsbackport" && key(e) == "renderlib-1.8.9-port"))))
        })
        .map(title)
        .collect();
    if required.is_empty() {
        None
    } else {
        Some(format!("Required by {}", required.join(", ")))
    }
}
fn verify(path: &Path, e: &Value) -> Result<bool, String> {
    match fs::symlink_metadata(path) {
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(false),
        Ok(m) if m.is_file() && !m.file_type().is_symlink() => {
            let data = fs::read(path).map_err(|err| err.to_string())?;
            if Some(format!("{:x}", Sha1::digest(data)).as_str()) != e["sha1"].as_str() {
                return Err(format!(
                    "{} differs from the official copy. Your file was preserved.",
                    path.display()
                ));
            }
            Ok(true)
        }
        Ok(_) => Err(format!("Expected a regular file at {}", path.display())),
        Err(err) => Err(err.to_string()),
    }
}
// Park the verified file outside mods. Retrying either direction is safe after interruption.
fn move_file(game: &Path, e: &Value, restore: bool) -> Result<(), String> {
    for sub in ["mods", "unbox-removed-official"] {
        let folder = game.join(sub);
        if fs::symlink_metadata(&folder).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("Linked mod directories cannot be modified".into());
        }
    }
    for suffix in ["", ".disabled"] {
        let name = format!("{}{suffix}", filename(e));
        let active = game.join("mods").join(&name);
        let parked = game.join("unbox-removed-official").join(format!(
            "{}-{name}",
            e["sha1"].as_str().ok_or("Missing official checksum")?
        ));
        let (from, to) = if restore {
            (&parked, &active)
        } else {
            (&active, &parked)
        };
        if !verify(from, e)? {
            continue;
        }
        if !verify(to, e)? {
            fs::create_dir_all(to.parent().unwrap()).map_err(|err| err.to_string())?;
            fs::rename(from, to).map_err(|err| err.to_string())?;
        } else {
            fs::remove_file(from).map_err(|err| err.to_string())?;
        }
    }
    Ok(())
}
pub fn prepare(game: &Path, p: &Value) -> Result<Removed, String> {
    let excluded = removed(game, p)?;
    if !excluded.is_empty() {
        let entries = pack(p)?;
        for e in &entries {
            if !keep(e, &excluded) {
                if let Some(why) = reason(p, e, &entries, &excluded) {
                    return Err(format!(
                        "{}: {why}. Reset official mods before launch.",
                        title(e)
                    ));
                }
                move_file(game, e, false)?;
            }
        }
    }
    Ok(excluded)
}
pub fn list(rt: &Runtime, p: &Value, files: &mut Vec<Value>) -> Result<(), String> {
    let entries = pack(p)?;
    if entries.is_empty() && feature_catalog(p).is_none() {
        return Ok(());
    }
    let game = launch_modes::directory(&crate::game_dir(rt, p)?, p)?;
    let excluded = removed(&game, p)?;
    if let Some(catalog) = feature_catalog(p) {
        let represented: BTreeSet<_> = entries.iter().map(module_for_file).collect();
        for (id, title) in catalog {
            let key = format!("builtin:{id}");
            if !excluded.contains(&key) && !represented.contains(id.as_str()) {
                files.push(json!({"name": key, "title":title, "modId":id, "officialKey":key, "managed":true, "size":0}));
            }
        }
    }
    if !entries.is_empty() && p["version"] != "1.8.9" {
        let (name, label) = if launch_modes::selected(p) == launch_modes::CLIENT {
            ("unbox-client.jar", "Unbox Client")
        } else if p["version"] != "1.16.5" {
            ("unbox-friend-worlds.jar", "Unbox Friend Worlds")
        } else {
            ("unbox-legacy-window.jar", "Unbox Window Compatibility")
        };
        if (name != "unbox-legacy-window.jar" || cfg!(target_os = "macos"))
            && !files.iter().any(|r| r["name"] == name)
        {
            files.push(json!({"name":name,"title":label,"managed":true,"size":0,"requiredBy":"Required by Unbox Client"}));
        }
        if let Some(row) = files.iter_mut().find(|r| r["name"] == name) {
            row["managed"] = json!(true);
        }
    }
    for e in &entries {
        let name = filename(e);
        let row = files.iter().position(|r| {
            r["name"] == name
                || r["name"].as_str().and_then(|n| n.strip_suffix(".disabled")) == Some(name)
        });
        if !keep(e, &excluded) {
            if let Some(i) = row {
                files.remove(i);
            }
            continue;
        }
        let i = row.unwrap_or_else(|| {
            files
                .push(json!({"name":name,"title":title(e),"modId":info(e)["id"],"size":e["size"]}));
            files.len() - 1
        });
        let r = &mut files[i];
        r["managed"] = json!(true);
        if !r["title"].is_string() {
            r["title"] = json!(title(e))
        }
        r["officialKey"] = json!(key(e));
        r["requiredBy"] = json!(reason(p, e, &entries, &excluded));
        if !r["projectId"].is_string() {
            let project = e["projectId"].as_str().or_else(|| {
                e["url"]
                    .as_str()?
                    .strip_prefix("https://cdn.modrinth.com/data/")?
                    .split('/')
                    .next()
            });
            r["projectId"] = json!(project);
        }
        if !r["icon"].is_string() {
            let url = r["projectId"].as_str().and_then(|id| PROJECT_ICONS[id].as_str())
                .or_else(|| PROJECT_ICONS[key(e)].as_str());
            if let Some(url) = url {
                r["icon"] = json!(url);
                if !r["embeddedIcon"].is_string() {
                    if let Some(png) = crate::mod_art::cached(rt, url) {
                        r["embeddedIcon"] = crate::mod_art::icon_uri(&png);
                    }
                }
            }
        }
    }
    Ok(())
}
fn edit(
    rt: &Runtime,
    id: &str,
    mode: &str,
    action: &str,
    slug: Option<&str>,
) -> Result<(), String> {
    let job = rt.job.lock().unwrap();
    if job["busy"] == true && job["profileId"] == id {
        return Err("Close this profile’s game before editing official mods".into());
    }
    let p = catalog::writable(rt, id)?;
    if p["partyGuest"] == true || mode != launch_modes::selected(&p) {
        return Err("Select a writable profile and try again".into());
    }
    let entries = pack(&p)?;
    if entries.is_empty() && feature_catalog(&p).is_none() {
        return Err("No official pack in this mode".into());
    }
    let game = launch_modes::directory(&crate::game_dir(rt, &p)?, &p)?;
    let mut excluded = removed(&game, &p)?;
    match (action, slug) {
        ("remove", Some(slug)) if slug.starts_with("builtin:") => {
            let id = &slug["builtin:".len()..];
            if !feature_catalog(&p).is_some_and(|c| c.contains_key(id))
                || entries.iter().any(|e| module_for_file(e) == id)
            {
                return Err("Unknown built-in mod".into());
            }
            excluded.insert(slug.to_owned());
        }
        ("remove", Some(slug)) => {
            let e = entries
                .iter()
                .find(|e| key(e) == slug)
                .ok_or("Unknown official mod")?;
            if let Some(reason) = reason(&p, e, &entries, &excluded) {
                return Err(reason);
            }
            // Move before committing. A failed state write leaves the pack enabled and repairable.
            move_file(&game, e, false)?;
            excluded.insert(slug.to_owned());
        }
        ("reset", None) => {
            for e in &entries {
                if !keep(e, &excluded) {
                    for suffix in ["", ".disabled"] {
                        verify(
                            &game.join("mods").join(format!("{}{suffix}", filename(e))),
                            e,
                        )?;
                    }
                }
            }
            for e in &entries {
                if !keep(e, &excluded) {
                    move_file(&game, e, true)?;
                }
            }
            excluded.clear();
        }
        _ => return Err("Unknown official mod action".into()),
    }
    atomic(
        &state_file(&game, &p),
        &serde_json::to_vec(&excluded).unwrap(),
    )
}
#[tauri::command]
pub fn edit_official_mods(
    rt: tauri::State<Runtime>,
    id: String,
    mode: String,
    action: String,
    slug: Option<String>,
) -> Result<(), String> {
    edit(&rt, &id, &mode, &action, slug.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn new_profile_has_original_pack_art_before_downloading_jars() {
        let tmp = tempfile::tempdir().unwrap();
        let rt = Runtime {
            root: tmp.path().to_owned(),
            resources: PathBuf::from(env!("CARGO_MANIFEST_DIR")),
            job: Default::default(),
            auth: Default::default(),
            social: Default::default(),
        };
        let id = uuid::Uuid::new_v4().to_string();
        let root = crate::profile_dir(&rt, &id).unwrap();
        let profile = json!({"id":id,"version":"26.3","loader":"fabric","channel":"beta"});
        atomic(&root.join("profile.json"), &serde_json::to_vec(&profile).unwrap()).unwrap();
        for mode in ["client", "fps"] {
            atomic(&root.join("launch-mode.txt"), mode.as_bytes()).unwrap();
            let rows = crate::content::list(&rt, &id, "Mods").unwrap();
            for (slug, project) in [("sodium", "AANobbMI"), ("lithium", "gvQqBUqZ")] {
                let row = rows.as_array().unwrap().iter().find(|r| r["officialKey"] == slug).unwrap();
                let expected = format!("https://cdn.modrinth.com/data/{project}/");
                assert!(row["icon"].as_str().unwrap().starts_with(&expected), "{mode} {slug}");
            }
            assert!(!root.join("mods").exists());
        }
    }

    #[test]
    fn remove_and_restore_matches_installed_and_fresh_profiles_and_preserves_personal_files() {
        let tmp = tempfile::tempdir().unwrap();
        let rt = Runtime {
            root: tmp.path().to_owned(),
            resources: PathBuf::from(env!("CARGO_MANIFEST_DIR")),
            job: Default::default(),
            auth: Default::default(),
            social: Default::default(),
        };
        let id = uuid::Uuid::new_v4().to_string();
        let root = crate::profile_dir(&rt, &id).unwrap();
        let mut p = json!({"id":id,"version":"26.3","loader":"fabric","channel":"beta"});
        atomic(&root.join("profile.json"), &serde_json::to_vec(&p).unwrap()).unwrap();
        let list = || {
            crate::content::list(&rt, &id, "Mods")
                .unwrap()
                .as_array()
                .unwrap()
                .clone()
        };
        for id in ["fps", "coordinates", "viewmodel"] {
            let key = format!("builtin:{id}");
            assert!(list().iter().any(|r| r["officialKey"] == key));
            edit(
                &rt,
                &p["id"].as_str().unwrap(),
                "client",
                "remove",
                Some(&key),
            )
            .unwrap();
            assert!(!list().iter().any(|r| r["officialKey"] == key));
        }
        assert_eq!(
            feature_argument(&p, &prepare(&root, &p).unwrap())
                .unwrap()
                .as_deref(),
            Some("-Dunbox.removedFeatures=coordinates,fps,viewmodel")
        );
        assert!(list().iter().any(|r| r["officialKey"] == "lithium"));
        edit(&rt, &id, "client", "remove", Some("lithium")).unwrap();
        assert!(!list().iter().any(|r| r["officialKey"] == "lithium"));
        assert!(prepare(&root, &p).unwrap().contains("lithium"));
        assert!(edit(&rt, &id, "client", "remove", Some("sodium"))
            .unwrap_err()
            .contains("Iris"));
        assert!(edit(&rt, &id, "client", "remove", Some("fabric-api")).is_err());
        let e = pack(&p)
            .unwrap()
            .into_iter()
            .find(|e| key(e) == "colour-scroller")
            .unwrap();
        let bytes = fs::read(
            rt.resources
                .join("resources")
                .join(e["resource"].as_str().unwrap()),
        )
        .unwrap();
        let name = filename(&e);
        let file = root.join("mods").join(name);
        atomic(&file, &bytes).unwrap();
        atomic(&root.join("mods/my.jar"), b"personal").unwrap();
        edit(&rt, &id, "client", "remove", Some("colour-scroller")).unwrap();
        assert!(!file.exists());
        atomic(&file, b"my replacement").unwrap();
        assert!(edit(&rt, &id, "client", "reset", None).is_err());
        assert_eq!(fs::read(&file).unwrap(), b"my replacement");
        fs::remove_file(&file).unwrap();
        atomic(&root.join("launch-mode.txt"), b"fps").unwrap();
        assert!(list().iter().any(|r| r["officialKey"] == "lithium"));
        assert!(edit(&rt, &id, "client", "reset", None).is_err());
        atomic(&root.join("launch-mode.txt"), b"client").unwrap();
        *rt.job.lock().unwrap() = json!({"busy":true,"profileId":id});
        assert!(edit(&rt, &id, "client", "reset", None).is_err());
        *rt.job.lock().unwrap() = Value::Null;
        edit(&rt, &id, "client", "reset", None).unwrap();
        edit(&rt, &id, "client", "reset", None).unwrap();
        assert_eq!(fs::read(&file).unwrap(), bytes);
        assert_eq!(fs::read(root.join("mods/my.jar")).unwrap(), b"personal");
        assert!(prepare(&root, &p).unwrap().is_empty());
        assert!(list().iter().any(|r| r["officialKey"] == "builtin:fps"));
        assert!(feature_argument(&p, &prepare(&root, &p).unwrap())
            .unwrap()
            .is_none());
        p["sharedHost"] = json!("host");
        atomic(&root.join("profile.json"), &serde_json::to_vec(&p).unwrap()).unwrap();
        assert!(edit(&rt, &id, "client", "remove", Some("lithium")).is_err());
    }
}
