use crate::{atomic, profile_dir, versions, Runtime};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

const SELECTION: &str = "launch-mode.txt";
pub const CLIENT: &str = "client";
pub const FPS: &str = "fps";
pub const OWN: &str = "own";

pub(crate) fn available(p: &Value) -> &'static [&'static str] {
    let version = p["version"].as_str().unwrap_or("");
    let loader = p["loader"].as_str().unwrap_or("");
    if crate::game_catalog::own_profile(p) { return if p["version"]=="26.2" && loader!="vanilla" { &[OWN,FPS] } else { &[OWN] }; }
    if !versions::profile_supported(version, loader, versions::channel(p)) {
        return &[];
    }
    if loader == "vanilla" {
        return &[OWN];
    }
    if p["sharedHost"].is_string() || version == "1.8.9" {
        return &[CLIENT];
    }
    if version == "1.16.5" { return &[CLIENT, FPS]; }
    &[CLIENT, FPS, OWN]
}

pub fn selected(p: &Value) -> &str {
    p["launchMode"]
        .as_str()
        .unwrap_or(if p["loader"] == "vanilla" || crate::game_catalog::own_profile(p) {
            OWN
        } else {
            CLIENT
        })
}

pub fn read(root: &Path, p: &mut Value) -> Result<(), String> {
    let choices = available(p);
    let stored = match fs::read_to_string(root.join(SELECTION)) {
        Ok(value) => value,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e.to_string()),
    };
    p["launchMode"] = json!(choices
        .iter()
        .find(|m| **m == stored)
        .or_else(|| choices.first())
        .unwrap_or(&CLIENT));
    Ok(())
}

pub fn directory(root: &Path, p: &Value) -> Result<PathBuf, String> {
    let mode = selected(p);
    if mode == CLIENT || (mode == OWN && p["loader"] == "vanilla") {
        return Ok(root.to_owned());
    }
    if !available(p).contains(&mode) {
        return Err("Unsupported launch mode for this profile".into());
    }
    // An environment edit must never load jars from another version or loader.
    let env = format!(
        "{}-{}-{}",
        p["version"].as_str().unwrap(),
        p["loader"].as_str().unwrap(),
        versions::channel(p)
    );
    Ok(root.join("launch-modes").join(env).join(mode))
}

pub fn prepare_directory(root: &Path, p: &Value) -> Result<PathBuf, String> {
    let game = directory(root, p)?;
    if game == root {
        return Ok(game);
    }
    fs::create_dir_all(game.join("mods")).map_err(|e| e.to_string())?;
    // Save files and packs stay at the existing profile location, including after library migration.
    for name in ["resourcepacks", "shaderpacks", "saves"] {
        let target = root.join(name);
        fs::create_dir_all(&target).map_err(|e| e.to_string())?;
        let link = game.join(name);
        if fs::canonicalize(&link)
            .ok()
            .is_some_and(|v| Some(v) == fs::canonicalize(&target).ok())
        {
            continue;
        }
        if let Err(e) = crate::world_library::link_dir(&target, &link) {
            if fs::canonicalize(&link).ok()
                != Some(fs::canonicalize(&target).map_err(|e| e.to_string())?)
            {
                return Err(e);
            }
        }
    }
    Ok(game)
}

#[tauri::command(async)]
pub fn launch_modes(
    rt: tauri::State<Runtime>,
    id: String,
    mode: Option<String>,
    confirm_from: Option<String>,
) -> Result<Value, String> {
    use crate::mode_backup::{protect, Protection};
    let mut backup = None;
    let job = rt.job.lock().unwrap();
    let root = profile_dir(&rt, &id)?;
    let mut p = crate::catalog::profile(&rt, &id)?;
    let choices = available(&p);
    if let Some(mode) = mode {
        if job["busy"] == true {
            return Err("Close Minecraft before switching launch modes".into());
        }
        if !choices.contains(&mode.as_str()) {
            return Err("This launch mode is unavailable".into());
        }
        let from = selected(&p);
        match protect(&rt.root, &root, from, &mode, confirm_from.as_deref())
            .map_err(|e| format!("Backup failed. Mode unchanged. {e}"))? {
            Protection::Confirm => return Ok(json!({"modes":choices,"selected":from,"needsBackup":true})),
            Protection::Saved(path) => backup = Some(path),
            Protection::Empty => {}
        }
        p["launchMode"] = json!(mode);
        prepare_directory(&root, &p)?;
        atomic(&root.join(SELECTION), mode.as_bytes())?;
    }
    Ok(json!({"modes":choices,"selected":selected(&p),"backup":backup}))
}

pub fn performance(p: &Value) -> Result<Value, String> {
    let version = p["version"].as_str().ok_or("Missing Minecraft version")?;
    let mut lock = match version {
        "26.2" if crate::game_catalog::own_profile(p) => {
            let lock = if p["loader"] == "neoforge" { include_str!("../resources/neoforge-mods-26.2.json") } else { include_str!("../resources/performance-lock-26.2.json") };
            serde_json::from_str(lock).map_err(|e|e.to_string())?
        }
        "1.16.5" | "1.20.1" | "1.21.11" => Value::Array(crate::beta::entries(version,p["loader"].as_str().ok_or("Missing loader")?)?),
        _ => crate::launcher::performance_lock(
            p["loader"].as_str().ok_or("Missing loader")?,
            version,
        )?,
    };
    lock.as_array_mut()
        .ok_or("Invalid performance pack")?
        .retain(|m| {
            matches!(
                m["slug"].as_str(),
                Some(
                    "embeddium" | "modernfix" | "fabric-api"
                        | "sodium"
                        | "lithium"
                        | "entityculling"
                        | "immediatelyfast"
                        | "ferrite-core"
                        | "dynamic-fps"
                )
            )
        });
    Ok(lock)
}

pub fn reserved(p: &Value, id: &str) -> bool {
    match selected(p) {
        OWN => false,
        FPS if id=="unbox_friend_worlds" => p["version"]!="1.16.5",
        FPS if id=="unbox_legacy_window" => p["version"]=="1.16.5" && cfg!(target_os="macos"),
        FPS if id=="entityculling" && p["loader"]=="neoforge" => matches!(p["version"].as_str(),Some("1.20.1"|"1.21.11")),
        FPS if matches!(id,"embeddium"|"modernfix") => p["version"]=="1.20.1" && p["loader"]=="neoforge",
        FPS if crate::game_catalog::own_profile(p) => matches!(id,"fabric-api"|"sodium"|"lithium"),
        FPS => {
            matches!(
                id,
                "sodium" | "lithium" | "immediatelyfast" | "ferritecore" | "dynamic_fps"
            ) || (p["loader"] == "fabric" && matches!(id, "fabric-api" | "entityculling"))
        }
        _ => crate::sharing::managed_for(id,&p["loader"],&p["version"]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn catalog_profiles_only_expose_their_tested_modes() {
        let mut p=json!({"version":"26.4-snapshot-10","loader":"fabric","channel":"custom","loaderVersion":"0.19.6"});
        assert_eq!(available(&p), &[OWN]);
        assert_eq!(selected(&p),OWN);
        p["version"]=json!("26.2");
        assert_eq!(available(&p), &[OWN,FPS]);
        assert_eq!(performance(&p).unwrap().as_array().unwrap().len(),3);
        p["loader"]=json!("neoforge");
        assert!(available(&p).is_empty());
        p["loaderVersion"]=json!(versions::neoforge("26.2").unwrap().0);
        assert_eq!(available(&p), &[OWN,FPS]);
        assert_eq!(performance(&p).unwrap().as_array().unwrap().len(),2);
        assert_eq!(available(&json!({"version":"1.16.5","loader":"fabric","channel":"beta"})), &[CLIENT,FPS]);
        assert!(available(&json!({"version":"1.16.5","loader":"neoforge","channel":"beta"})).is_empty());
        p["version"]=json!("../invalid");
        assert!(available(&p).is_empty());
    }
    #[test]
    fn available_modes_follow_the_runtime_and_pinned_performance_dependencies() {
        for version in ["26.1", "26.1.2", "26.3", "1.21.11", "1.20.1"] {
            for loader in ["fabric", "neoforge"] {
                let p = json!({"version":version,"loader":loader,"channel":"beta"});
                if !versions::profile_supported(version, loader, "beta") {
                    assert!(available(&p).is_empty());
                    continue;
                }
                assert_eq!(available(&p), &[CLIENT, FPS, OWN]);
                let pack = performance(&p).unwrap();
                let entries = pack.as_array().unwrap();
                let renderer = if version=="1.20.1" && loader=="neoforge" {"embeddium"} else {"sodium"};
                assert!(entries.iter().any(|m| m["slug"] == renderer));
                assert!(entries
                    .iter()
                    .all(|m| m["sha1"].as_str().unwrap().len() == 40 && m["url"].is_string()));
                assert!(!entries.iter().any(|m| matches!(
                    m["slug"].as_str(),
                    Some("e4mc" | "iris" | "wick" | "freelook")
                )));
            }
        }
        assert_eq!(
            available(&json!({"version":"1.8.9","loader":"forge"})),
            &[CLIENT]
        );
        assert_eq!(
            available(&json!({"version":"26.3","loader":"vanilla"})),
            &[OWN]
        );
        assert_eq!(
            available(&json!({"version":"26.3","loader":"fabric","sharedHost":"host"})),
            &[CLIENT]
        );
    }
}
