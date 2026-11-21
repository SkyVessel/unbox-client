use crate::{atomic, launcher::json_get, Runtime};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashSet, fs, path::Path, sync::Mutex, time::Duration};

const MOJANG: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const FABRIC: &str = "https://meta.fabricmc.net/v2/versions/game";

#[derive(Serialize, Deserialize, Clone)]
pub struct GameVersion {
    id: String,
    kind: String,
}

#[derive(Serialize)]
pub struct Catalog {
    versions: Vec<GameVersion>,
    cached: bool,
}

pub fn safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 80
        && id.starts_with(|c: char| c.is_ascii_digit())
        && !id.contains("..")
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .user_agent("UnboxClient/version-catalog")
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

fn intersect(mojang: &Value, fabric: &Value) -> Result<Vec<GameVersion>, String> {
    let supported: HashSet<_> = fabric
        .as_array()
        .ok_or("Invalid Fabric catalog")?
        .iter()
        .filter_map(|v| v["version"].as_str())
        .collect();
    let list: Vec<_> = mojang["versions"]
        .as_array()
        .ok_or("Invalid Minecraft catalog")?
        .iter()
        .filter_map(|v| {
            let id = v["id"].as_str()?;
            let kind = v["type"].as_str()?;
            // This launch path uses modern Java and platform-native Maven artifacts.
            (matches!(kind, "release" | "snapshot")
                && v["releaseTime"].as_str()? >= "2022-12-07"
                && safe_id(id)
                && supported.contains(id))
            .then(|| GameVersion {
                id: id.into(),
                kind: kind.into(),
            })
        })
        .collect();
    if list.is_empty() {
        return Err("No compatible Fabric versions returned".into());
    }
    Ok(list)
}

fn cache(path: &Path, bytes: &[u8]) -> Result<(), String> {
    static WRITES: Mutex<()> = Mutex::new(());
    let _guard = WRITES
        .lock()
        .map_err(|_| "Unable to save the version catalog")?;
    atomic(path, bytes)
}

fn saved(rt: &Runtime) -> Result<Vec<GameVersion>, String> {
    serde_json::from_slice(
        &fs::read(rt.root.join("runtime/fabric-game-catalog.json")).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn game_versions(rt: tauri::State<'_, Runtime>) -> Result<Catalog, String> {
    load_catalog(&rt).await
}

async fn load_catalog(rt: &Runtime) -> Result<Catalog, String> {
    let http = client()?;
    let fresh = async {
        let (m, f) = tokio::try_join!(json_get(&http, MOJANG), json_get(&http, FABRIC))?;
        intersect(&m, &f)
    }
    .await;
    match fresh {
        Ok(versions) => {
            cache(
                &rt.root.join("runtime/fabric-game-catalog.json"),
                &serde_json::to_vec(&versions).map_err(|e| e.to_string())?,
            )?;
            Ok(Catalog {
                versions,
                cached: false,
            })
        }
        Err(e) => Ok(Catalog {
            versions: saved(rt).map_err(|_| e)?,
            cached: true,
        }),
    }
}

pub async fn loader(rt: &Runtime, version: &str) -> Result<String, String> {
    if !safe_id(version) || !saved(rt)?.iter().any(|v| v.id == version) {
        return Err("Choose a version from the Fabric catalog".into());
    }
    let pin_file = rt
        .root
        .join("runtime")
        .join(format!("compatible-loader-{version}.txt"));
    let http = client()?;
    match json_get(
        &http,
        &format!("https://meta.fabricmc.net/v2/versions/loader/{version}"),
    )
    .await
    {
        Ok(rows) => {
            let id = rows
                .as_array()
                .ok_or("Invalid Fabric loader list")?
                .iter()
                .map(|r| &r["loader"])
                .filter(|l| l["stable"] == true)
                .filter_map(|l| l["version"].as_str())
                .find(|id| safe_id(id))
                .ok_or("No stable Fabric Loader is available for this version")?;
            cache(&pin_file, id.as_bytes())?;
            Ok(id.into())
        }
        Err(e) => fs::read_to_string(pin_file)
            .ok()
            .filter(|id| safe_id(id))
            .ok_or(e),
    }
}

pub fn own_profile(p: &Value) -> bool {
    p["channel"] == "custom"
        && p["loader"] == "fabric"
        && !p["sharedHost"].is_string()
        && p["version"].as_str().is_some_and(safe_id)
        && p["loaderVersion"].as_str().is_some_and(safe_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[tokio::test]
    #[ignore = "uses live Mojang and Fabric services"]
    async fn live_catalog_and_pinned_loader() {
        let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let rt = Runtime {
            root: root.clone(),
            resources: root.clone(),
            job: Default::default(),
            auth: Default::default(),
            social: Default::default(),
        };
        let result = load_catalog(&rt).await.unwrap();
        assert!(!result.cached);
        let snapshot = result
            .versions
            .iter()
            .find(|v| v.kind == "snapshot")
            .unwrap();
        let pin = loader(&rt, &snapshot.id).await.unwrap();
        assert_eq!(saved(&rt).unwrap().len(), result.versions.len());
        assert_eq!(
            fs::read_to_string(
                root.join("runtime")
                    .join(format!("compatible-loader-{}.txt", snapshot.id))
            )
            .unwrap(),
            pin
        );
        println!(
            "Catalog: {} entries; {} with Fabric {}",
            result.versions.len(),
            snapshot.id,
            pin
        );
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn only_official_and_fabric_compatible_entries() {
        let ids = ["26.4-snapshot-10", "1.20.6", "26.4/../oops", "1.2", "26.4"];
        let rows:Vec<_>=ids.iter().map(|id|json!({"id":id,"type":"snapshot","releaseTime":if *id=="1.2" {"2012"} else {"2026"}})).collect();
        let fabric: Vec<_> = ids[..4].iter().map(|id| json!({"version":id})).collect();
        assert_eq!(
            intersect(&json!({"versions":rows}), &json!(fabric))
                .unwrap()
                .iter()
                .map(|v| v.id.as_str())
                .collect::<Vec<_>>(),
            ids[..2]
        );
    }
}
