use crate::{atomic, launcher::json_get, Runtime};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::Path,
    sync::Mutex,
    time::Duration,
};

const MOJANG: &str = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const NEO: &str = "https://meta.prismlauncher.org/v1/net.neoforged/index.json";
const FABRIC: &str = "https://meta.fabricmc.net/v2/versions/game";

#[derive(Serialize, Deserialize, Clone)]
pub struct GameVersion {
    id: String,
    kind: String,
    #[serde(default = "old_fabric")]
    fabric: bool,
    #[serde(default)]
    neoforge: Option<String>,
}

fn old_fabric() -> bool {
    true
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
        .user_agent("UnboxCommunity/version-catalog")
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

fn catalog(mojang: &Value, fabric: &Value, neo: &Value) -> Result<Vec<GameVersion>, String> {
    let supported: HashSet<_> = fabric
        .as_array()
        .ok_or("Invalid Fabric catalog")?
        .iter()
        .filter_map(|v| v["version"].as_str())
        .collect();
    let mut neo_builds = HashMap::new();
    for row in neo["versions"]
        .as_array()
        .ok_or("Invalid NeoForge catalog")?
    {
        let Some(pin) = row["version"].as_str().filter(|s| safe_pin(s)) else {
            continue;
        };
        let Some(mc) = row["requires"]
            .as_array()
            .and_then(|a| a.iter().find(|r| r["uid"] == "net.minecraft"))
            .and_then(|r| r["equals"].as_str())
        else {
            continue;
        };
        // The index is newest first. Prefer a release over a prerelease for the same game.
        let rank = (row["recommended"] == true, !pin.contains('-'));
        let choice = neo_builds.entry(mc).or_insert((rank, pin));
        if rank > choice.0 {
            *choice = (rank, pin);
        }
    }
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
                && safe_id(id))
            .then(|| GameVersion {
                id: id.into(),
                kind: kind.into(),
                fabric: supported.contains(id),
                neoforge: crate::versions::neoforge(id)
                    .map(|(v, _)| v.to_owned())
                    .or_else(|| neo_builds.get(id).map(|(_, v)| v.to_string())),
            })
        })
        .collect();
    if list.is_empty() {
        return Err("No Minecraft versions returned".into());
    }
    Ok(list)
}

pub fn safe_pin(pin: &str) -> bool {
    safe_id(&pin.replace('+', "-"))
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
        let (m, f, n) = tokio::join!(json_get(&http, MOJANG), json_get(&http, FABRIC), json_get(&http, NEO));
        let old=saved(rt).unwrap_or_default();
        let cached_f=serde_json::json!(old.iter().filter(|r|r.fabric).map(|r|serde_json::json!({"version":r.id})).collect::<Vec<_>>());
        let cached_n=serde_json::json!({"versions":old.iter().filter_map(|r|r.neoforge.as_ref().map(|v|serde_json::json!({"version":v,"requires":[{"uid":"net.minecraft","equals":r.id}]}))).collect::<Vec<_>>()});
        let partial=f.is_err()||n.is_err();
        catalog(&m?, &f.unwrap_or(cached_f), &n.unwrap_or(cached_n)).map(|v|(v,partial))
    }
    .await;
    match fresh {
        Ok((versions, partial)) => {
            cache(
                &rt.root.join("runtime/fabric-game-catalog.json"),
                &serde_json::to_vec(&versions).map_err(|e| e.to_string())?,
            )?;
            Ok(Catalog {
                versions,
                cached: partial,
            })
        }
        Err(e) => Ok(Catalog {
            versions: saved(rt).map_err(|_| e)?,
            cached: true,
        }),
    }
}

pub fn catalog_entry(rt: &Runtime, version: &str, loader: &str) -> Result<Option<String>, String> {
    let entry = saved(rt)?
        .into_iter()
        .find(|v| v.id == version)
        .ok_or("Choose a version from More versions")?;
    match loader {
        "vanilla" => Ok(None),
        "neoforge" => entry
            .neoforge
            .filter(|v| safe_pin(v))
            .map(Some)
            .ok_or("NeoForge is unavailable for this version".into()),
        "fabric" if entry.fabric => Ok(None),
        _ => Err("Loader unavailable for this version".into()),
    }
}

pub async fn loader(rt: &Runtime, version: &str) -> Result<String, String> {
    if !safe_id(version) || !saved(rt)?.iter().any(|v| v.id == version && v.fabric) {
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
        && !p["sharedHost"].is_string()
        && p["version"].as_str().is_some_and(safe_id)
        && match p["loader"].as_str() {
            Some("vanilla") => true,
            Some("fabric") => p["loaderVersion"].as_str().is_some_and(safe_id),
            Some("neoforge") => p["loaderVersion"].as_str().is_some_and(|pin| {
                safe_pin(pin)
                    && crate::versions::neoforge(p["version"].as_str().unwrap_or(""))
                        .is_none_or(|(known, _)| known == pin)
            }),
            _ => false,
        }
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
            .find(|v| v.kind == "snapshot" && v.fabric)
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
    fn matches_exact_game_versions_and_reads_previous_fabric_only_cache() {
        let games = json!({"versions":[
            {"id":"1.20.6","type":"release","releaseTime":"2024"},
            {"id":"24w17a","type":"snapshot","releaseTime":"2024"}
        ]});
        let neo = json!({"versions":[
            {"version":"20.6.145-beta","requires":[{"uid":"net.minecraft","equals":"1.20.6"}]},
            {"version":"20.6.144","requires":[{"uid":"net.minecraft","equals":"1.20.6"}]},
            {"version":"20.6.1/invalid","recommended":true,"requires":[{"uid":"net.minecraft","equals":"24w17a"}]}
        ]});
        let entries = catalog(&games, &json!([{"version":"1.20.6"}]), &neo).unwrap();
        assert!(entries[0].fabric);
        assert_eq!(entries[0].neoforge.as_deref(), Some("20.6.144"));
        assert!(!entries[1].fabric);
        assert!(entries[1].neoforge.is_none());
        let old: GameVersion =
            serde_json::from_value(json!({"id":"1.20.6","kind":"release"})).unwrap();
        assert!(old.fabric && old.neoforge.is_none());
    }

    #[test]
    fn lists_official_releases_and_snapshots_even_without_a_loader() {
        let ids = ["26.4-snapshot-10", "1.20.6", "26.4/../oops", "1.2", "26.4"];
        let rows:Vec<_>=ids.iter().map(|id|json!({"id":id,"type":"snapshot","releaseTime":if *id=="1.2" {"2012"} else {"2026"}})).collect();
        let fabric: Vec<_> = ids[..4].iter().map(|id| json!({"version":id})).collect();
        assert_eq!(
            catalog(
                &json!({"versions":rows}),
                &json!(fabric),
                &json!({"versions":[]})
            )
            .unwrap()
            .iter()
            .map(|v| v.id.as_str())
            .collect::<Vec<_>>(),
            [ids[0], ids[1], ids[4]]
        );
    }
}
