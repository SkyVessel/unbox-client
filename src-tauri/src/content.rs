use crate::{managed_mod_names, profile_dir, Runtime};
use serde_json::{json, Value};
use std::{fs, io::Read, path::Path};
/// Some Fabric descriptors contain literal whitespace inside description strings.
/// Normalize only those characters in memory; keep all other JSON validation intact.
pub(crate) fn fabric_metadata(source: impl Read) -> Result<Value, String> {
    let mut bytes = Vec::new();
    source.take(262145).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() > 262144 { return Err("Mod metadata is too large".into()); }
    let mut normalized = Vec::with_capacity(bytes.len());
    let (mut quoted, mut escaped) = (false, false);
    for byte in bytes {
        if escaped {
            escaped = false;
        } else if quoted && byte == b'\\' {
            escaped = true;
        } else if byte == b'"' {
            quoted = !quoted;
        } else if quoted {
            let replacement: Option<&[u8]> = match byte {
                b'\n' => Some(b"\\n"), b'\r' => Some(b"\\r"), b'\t' => Some(b"\\t"), _ => None,
            };
            if let Some(replacement) = replacement {
                normalized.extend_from_slice(replacement);
                continue;
            }
        }
        normalized.push(byte);
    }
    serde_json::from_slice(&normalized).map_err(|e| e.to_string())
}
fn sha256(path: &Path) -> Option<String> {
    use sha2::{Digest, Sha256};
    let bytes = fs::read(path).ok()?;
    Some(format!("{:x}", Sha256::digest(bytes)))
}
pub fn folder(kind: &str) -> Result<&'static str, String> {
    match kind {
        "Mods" => Ok("mods"),
        "Packs" => Ok("resourcepacks"),
        "Shaders" => Ok("shaderpacks"),
        _ => Err("Unknown content type".into()),
    }
}
fn collect_icon_paths(value: &Value, paths: &mut Vec<String>) {
    if let Some(path) = value.as_str() {
        paths.push(path.to_owned());
    } else if let Some(sizes) = value.as_object() {
        let mut candidates: Vec<_> = sizes.iter().filter_map(|(size, path)| {
            Some((size.parse::<u32>().ok()?, path.as_str()?))
        }).collect();
        candidates.sort_by_key(|(size, _)| std::cmp::Reverse(*size));
        paths.extend(candidates.into_iter().map(|(_, path)| path.to_owned()));
    }
}
pub(crate) fn metadata(path: &Path, kind: &str) -> Result<Value, String> {
    let mut zip = zip::ZipArchive::new(fs::File::open(path).map_err(|e| e.to_string())?)
        .map_err(|_| "Not a valid JAR/ZIP file")?;
    if zip.len() > 50000 {
        return Err("Archive contains too many entries".into());
    }
    let names = zip.file_names().map(str::to_owned).collect::<Vec<_>>();
    if kind == "Mods"
        && !names.iter().any(|n| {
            [
                "fabric.mod.json",
                "META-INF/mods.toml",
                "META-INF/neoforge.mods.toml",
                "quilt.mod.json",
                "mcmod.info",
            ]
            .contains(&n.as_str())
        })
    {
        return Err("No mod metadata found".into());
    }
    if kind == "Packs" && !names.iter().any(|n| n == "pack.mcmeta") {
        return Err("Resource pack needs pack.mcmeta at its root".into());
    }
    if kind == "Shaders" && !names.iter().any(|n| n.starts_with("shaders/")) {
        return Err("Shader pack needs a shaders folder".into());
    }
    let mut result = json!({});
    let mut icons = Vec::new();
    if kind == "Mods" {
        for manifest in ["META-INF/mods.toml", "META-INF/neoforge.mods.toml"] {
            if let Ok(mut f) = zip.by_name(manifest) {
                if f.size() < 262144 {
                    let mut text = String::new();
                    if f.read_to_string(&mut text).is_ok() {
                        if let Ok(m) = toml::from_str::<toml::Value>(&text) {
                            if let Some(first) = m.get("mods").and_then(toml::Value::as_array).and_then(|mods| mods.first()) {
                                result["modId"] = json!(first.get("modId").and_then(toml::Value::as_str));
                                result["title"] = json!(first.get("displayName").and_then(toml::Value::as_str));
                                if let Some(path) = first.get("logoFile").or_else(|| m.get("logoFile")).and_then(toml::Value::as_str).filter(|s| !s.is_empty()) {
                                    icons.push(path.to_owned());
                                }
                            }
                        }
                    }
                }
            }
        }
        if let Ok(f) = zip.by_name("mcmod.info") {
            if f.size() < 262144 {
                if let Ok(m) = serde_json::from_reader::<_, Value>(f) {
                    let m = m.as_array().or_else(|| m["modList"].as_array()).and_then(|a| a.first()).unwrap_or(&m);
                    result["modId"] = m["modid"].clone();
                    result["title"] = m["name"].clone();
                    if let Some(i) = m["logoFile"].as_str().filter(|s| !s.is_empty()) {icons.push(i.to_owned());}
                }
            }
        }
        if let Ok(mut f) = zip.by_name("fabric.mod.json") {
            if f.size() < 262144 {
                let mut s = String::new();
                let _ = f.read_to_string(&mut s);
                if let Ok(m) = fabric_metadata(s.as_bytes()) {
                    result["modId"] = m["id"].clone();
                    result["title"] = m["name"].clone();
                    collect_icon_paths(&m["icon"], &mut icons);
                }
            }
        }
        if let Ok(f) = zip.by_name("quilt.mod.json") {
            if f.size() < 262144 {
                if let Ok(manifest) = serde_json::from_reader::<_, Value>(f) {
                    let loader = &manifest["quilt_loader"];
                    if result["modId"].is_null() { result["modId"] = loader["id"].clone(); }
                    if result["title"].is_null() { result["title"] = loader["metadata"]["name"].clone(); }
                    collect_icon_paths(&loader["metadata"]["icon"], &mut icons);
                }
            }
        }
        if let Some(id) = result["modId"].as_str() {
            icons.push(format!("assets/{id}/icon.png"));
            icons.push(format!("assets/{id}/logo.png"));
        }
        icons.extend(["icon.png".to_owned(), "logo.png".to_owned()]);
    }
    icons.push("pack.png".to_owned());
    // Some ports omit logoFile or retain the original Fabric namespace.
    // Only inspect package-level artwork, never item textures or GUI sprites.
    if kind=="Mods"{
        let id=result["modId"].as_str().unwrap_or("").to_ascii_lowercase().replace('_',"-");
        let mut candidates=Vec::new();
        for n in &names{
            let lower=n.to_ascii_lowercase();let parts:Vec<_>=lower.split('/').collect();
            if !(parts.len()==1||(parts.len()==3&&parts[0]=="assets"&&parts[1].replace('_',"-")==id)){continue}
            let Some((stem,ext))=parts.last().and_then(|s|s.rsplit_once('.'))else{continue};
            if !matches!(ext,"png"|"jpg"|"jpeg"|"webp"|"gif"){continue}
            let priority=if stem=="icon"||stem=="logo"{0}else if stem.contains("logo")||stem.contains("icon"){1}else{continue};
            candidates.push((priority,n));
        }
        candidates.sort();icons.extend(candidates.into_iter().map(|(_,p)|p.clone()));
    }
    let mut tried=std::collections::HashSet::new();
    for path in icons {
        let clean=path.trim_start_matches('/').trim_start_matches("./");
        let Some(actual)=names.iter().find(|n|*n==clean).or_else(||names.iter().find(|n|n.eq_ignore_ascii_case(clean))) else{continue};
        if !tried.insert(actual){continue}
        let Ok(file)=zip.by_name(actual) else{continue};
        if file.size()>crate::mod_art::MAX as u64{continue}
        let mut bytes=Vec::new();
        if file.take(crate::mod_art::MAX as u64+1).read_to_end(&mut bytes).is_ok(){
            if let Some(png)=crate::mod_art::png(&bytes){result["icon"]=crate::mod_art::icon_uri(&png);break}
        }
    }
    Ok(result)
}
pub fn list(rt: &Runtime, id: &str, kind: &str) -> Result<Value, String> {
    let root = profile_dir(rt,id)?;
    let profile=if kind=="Mods"{Some(crate::catalog::profile(rt,id)?)}else{None};
    let game=if let Some(p)=&profile{crate::launch_modes::directory(&root,p)?}else{root};
    let dir = game.join(folder(kind)?);
    let mut files = Vec::new();
    if kind == "Mods" {
        let profile: Value = fs::read(game.join("profile.json")).ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or(Value::Null);
        if profile["id"] == id && profile["version"] == "1.8.9" && profile["loader"] == "forge" {
            files = crate::unpvp::installed_pack(rt, &profile)?;
        }
    }
    if !dir.exists() {
        if let Some(p)=&profile {crate::official_mods::list(rt,p,&mut files)?;}
        files.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
        return Ok(json!(files));
    }
    let managed = managed_mod_names(&game);
    let shared: Value = fs::read(game.join("unbox-shared-manifest.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_else(|| json!({}));
    let shared_files = shared["files"].as_array().cloned().unwrap_or_default();
    let catalog = crate::catalog::index(&dir);
    for e in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.')
            || !e.path().is_file()
            || (kind == "Mods" && name == "unbox-client.jar")
        {
            continue;
        }
        let mut v = metadata(&e.path(), kind).unwrap_or(json!({}));
        v["managed"] = json!(kind == "Mods" && managed.contains(&name));
        v["name"] = json!(name);
        v["size"] = json!(e.metadata().map(|m| m.len()).unwrap_or(0));
        let expected_kind = match kind {
            "Mods" => "mods",
            "Packs" => "resourcepacks",
            "Shaders" => "shaderpacks",
            _ => "",
        };
        let digest = if shared_files.is_empty(){None}else{sha256(&e.path())};
        let host = shared_files.iter().any(|item| {
            item["kind"].as_str().unwrap_or("mods") == expected_kind
                && item["hash"]
                    .as_str()
                    .is_some_and(|h| digest.as_deref() == Some(h))
        });
        v["source"] = json!("Your library");
        let embedded_icon = v.get("icon").cloned();
        crate::catalog::decorate(&catalog,&e.path(),&name,&mut v);
        if kind == "Mods" {
            if embedded_icon.is_none(){
                if let Some(bytes)=v["icon"].as_str().and_then(|url|crate::mod_art::cached(rt,url)){v["embeddedIcon"]=crate::mod_art::icon_uri(&bytes);}
            }
            if let Some(icon) = embedded_icon.filter(|icon| icon != &v["icon"]) {
                v["embeddedIcon"] = icon;
            }
        }
        v["origin"] = json!(if host { "host" } else { "yours" });
        if host { v["source"] = json!("Required by host"); }
        files.push(v)
    }
    if let Some(p)=&profile {crate::official_mods::list(rt,p,&mut files)?;}
    files.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
    Ok(json!(files))
}
pub fn import(rt: &Runtime, id: &str, kind: &str, paths: Vec<String>) -> Result<Value, String> {
    if paths.is_empty() || paths.len() > 100 {
        return Err("Drop between 1 and 100 files".into());
    }
    let job = rt.job.lock().unwrap();
    if job["busy"] == true && job["profileId"] == id {
        return Err("Close this profile's game before changing its files".into());
    }
    let profile = crate::catalog::writable(rt,id)?;
    let root = profile_dir(rt,id)?;
    let game = if kind == "Mods" {crate::launch_modes::directory(&root,&profile)?} else {root};
    let dir = game.join(folder(kind)?);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut imported = Vec::new();
    let mut rejected = Vec::new();
    for p in paths {
        let path = Path::new(&p);
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file")
            .to_owned();
        let result = (|| -> Result<(), String> {
            let meta = fs::symlink_metadata(path).map_err(|_| "File could not be read")?;
            if !meta.is_file() || meta.file_type().is_symlink() {
                return Err("Drop regular files, not folders or shortcuts".into());
            }
            if meta.len() > 1024 * 1024 * 1024 {
                return Err("File exceeds 1 GB".into());
            }
            let ext = path
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if (kind == "Mods" && ext != "jar") || (kind != "Mods" && ext != "zip") {
                return Err(if kind == "Mods" {
                    "Choose a .jar mod"
                } else {
                    "Choose a .zip pack"
                }
                .into());
            }
            metadata(path, kind)?;
            if kind == "Mods"
                && (managed_mod_names(&game).contains(&name)
                    || crate::launcher::jar_mod_ids(path)?.iter().any(|id| {
                        if crate::launch_modes::selected(&profile) != crate::launch_modes::CLIENT {
                            return crate::launch_modes::reserved(&profile,id);
                        }
                        matches!(id.as_str(),"unbox"|"fabric-api"|"sodium"|"iris"|"lithium"|
                            "ferritecore"|"entityculling"|"immediatelyfast"|"dynamic_fps"|"e4mc"|"freelook"|
                            "freecam"|"wick"|"itemphysiclite"|"creativecore"|"inventoryprofilesnext"|"libipn"|
                            "fabric-language-kotlin"|"klf"|"veinminer"|"veinminer_client"|"fallingtree")
                    }))
            {
                return Err("This client mod is managed by Unbox".into());
            }
            let target = dir.join(&name);
            if target.exists() {
                return Err("A file with this name already exists; nothing was replaced".into());
            }
            // Copy into a temporary file, then link without replacing any concurrent destination.
            let temp = dir.join(format!(".import-{}", uuid::Uuid::new_v4()));
            let copied = fs::copy(path, &temp).map_err(|e| e.to_string());
            let res = copied.and_then(|_| {
                fs::hard_link(&temp, &target)
                    .map_err(|_| "Destination exists or cannot be written".into())
            });
            let _ = fs::remove_file(&temp);
            res?;
            Ok(())
        })();
        match result {
            Ok(()) => imported.push(name),
            Err(e) => rejected.push(json!({"name":name,"reason":e})),
        }
    }
    Ok(json!({"imported":imported,"rejected":rejected}))
}
fn cape_module(version: &str, loader: &str) -> Result<String, String> {
    // Discover and profile installs use the same bundled file allowlist.
    let builds: Value = serde_json::from_str(include_str!("../../app/src/cape/builds.json"))
        .expect("Bundled cape builds");
    builds[version][loader].as_str().map(str::to_owned)
        .ok_or_else(|| "No Unbox Capes build for this version and loader".into())
}

fn save_cape_module(rt: &Runtime, app: &tauri::AppHandle, name: &str) -> Result<Value, String> {
    let bytes = fs::read(rt.resources.join("resources").join(name))
        .map_err(|_| "Could not read the bundled Unbox Cape mod.")?;
    crate::wardrobe::download_file(app, name, &bytes)
}

#[tauri::command]
pub fn download_unbox_capes(rt: tauri::State<Runtime>, app: tauri::AppHandle, version: String, loader: String) -> Result<Value, String> {
    let name = cape_module(&version, &loader)?;
    save_cape_module(&rt, &app, &name)
}

#[tauri::command]
pub fn install_unbox_capes(rt: tauri::State<Runtime>, app: tauri::AppHandle, id: String, download:bool) -> Result<Value,String> {
    let profile = crate::catalog::writable(&rt,&id)?;
    let name = cape_module(profile["version"].as_str().unwrap_or(""), profile["loader"].as_str().unwrap_or(""))?;
    if download {
        return save_cape_module(&rt, &app, &name);
    }
    let jar=rt.resources.join("resources").join(&name);
    if !jar.is_file(){return Err("Capes are not bundled with this community build.".into())}
    if crate::launch_modes::selected(&profile)!="fps"{return Err("Select FpsBoostOnly to add this module".into())}
    let result=import(&rt,&id,"Mods",vec![jar.to_string_lossy().into_owned()])?;
    if let Some(error)=result["rejected"][0]["reason"].as_str(){return Err(error.into())}
    Ok(json!({"ok":true}))
}

#[tauri::command]
pub fn install_viewmodel(rt: tauri::State<Runtime>, id: String) -> Result<(), String> {
    let profile = crate::catalog::writable(&rt, &id)?;
    let loader = profile["loader"].as_str().unwrap_or("");
    if profile["version"] != "26.2" || !matches!(loader, "fabric" | "neoforge") {
        return Err("Choose a 26.2 Fabric or NeoForge profile".into());
    }
    let jar = rt.resources.join("resources").join(format!("unbox-viewmodel-26.2-{loader}.jar"));
    let result = import(&rt, &id, "Mods", vec![jar.to_string_lossy().into_owned()])?;
    if let Some(reason) = result["rejected"][0]["reason"].as_str() { return Err(reason.into()); }
    Ok(())
}

#[tauri::command]
pub async fn import_content(
    rt: tauri::State<'_, Runtime>,
    id: String,
    kind: String,
    paths: Vec<String>,
) -> Result<Value, String> {
    let rt = rt.inner().clone();
    tauri::async_runtime::spawn_blocking(move || import(&rt, &id, &kind, paths))
        .await
        .map_err(|_| "Import failed")?
}
#[tauri::command]
pub fn open_content_folder(
    rt: tauri::State<Runtime>,
    id: String,
    kind: String,
) -> Result<(), String> {
    let root = profile_dir(&rt,&id)?;
    let game = if kind == "Mods" {crate::launch_modes::directory(&root,&crate::catalog::profile(&rt,&id)?)?} else {root};
    let dir = game.join(folder(&kind)?);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    let command = "open";
    #[cfg(target_os = "windows")]
    let command = "explorer";
    #[cfg(target_os = "linux")]
    let command = "xdg-open";
    crate::process::command(command)
        .arg(dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::Write,
        sync::{Arc, Mutex},
    };
    struct Fixture {
        rt: Runtime,
        id: String,
    }
    #[test]
    fn fabric_description_accepts_literal_whitespace_without_changing_escapes() {
        let input = b"{\"id\":\"spatial-gui\",\"description\":\"Line one.\n\r\n\tLine two.\"}";
        let parsed = fabric_metadata(input.as_slice()).unwrap();
        assert_eq!(parsed["description"], "Line one.\n\r\n\tLine two.");
        let valid = json!({"id":"demo", "description":"Quoted \"text\", slash \\, literal \\n, newline\n雪"});
        assert_eq!(fabric_metadata(serde_json::to_vec(&valid).unwrap().as_slice()).unwrap(), valid);
    }
    #[test]
    fn fabric_metadata_still_rejects_invalid_json_and_oversized_input() {
        for input in [b"{\"id\":\"bad\x00id\"}".as_slice(), b"{\"id\":\"bad\\q\"}",
            b"{\"id\":\"bad\\\nvalue\"}", b"{\"id\":\"unterminated\n", b"{\"id\":\"ok\",}"] {
            assert!(fabric_metadata(input).is_err());
        }
        assert!(fabric_metadata(vec![b' ';262145].as_slice()).unwrap_err().contains("too large"));
    }
    impl Fixture {
        fn new() -> Self {
            let root =
                std::env::temp_dir().join(format!("unbox-import-test-{}", uuid::Uuid::new_v4()));
            let rt = Runtime {
                root: root.clone(),
                resources: root.clone(),
                job: Arc::new(Mutex::new(json!({"busy":false}))),
                auth: Arc::default(),
                social: Arc::default(),
            };
            let id = uuid::Uuid::new_v4().to_string();
            let dir = profile_dir(&rt, &id).unwrap();
            fs::create_dir_all(&dir).unwrap();
            fs::write(dir.join("profile.json"), b"{}").unwrap();
            Self { rt, id }
        }
        fn archive(&self, name: &str, entries: &[(&str, &[u8])]) -> String {
            let p = self.rt.root.join(name);
            let mut z = zip::ZipWriter::new(fs::File::create(&p).unwrap());
            for (n, b) in entries {
                z.start_file(*n, zip::write::SimpleFileOptions::default())
                    .unwrap();
                z.write_all(b).unwrap();
            }
            z.finish().unwrap();
            p.to_string_lossy().into_owned()
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.rt.root);
        }
    }
    #[test]
    fn managed_public_mods_are_visible_but_private_client_is_hidden() {
        let f=Fixture::new();let dir=profile_dir(&f.rt,&f.id).unwrap();fs::create_dir_all(dir.join("mods")).unwrap();
        for (name,id) in [("sodium.jar","sodium"),("overlay.jar.disabled","overlay"),("unbox-client.jar","unbox")] {
            let metadata=format!(r#"{{"id":"{id}","name":"{id}","version":"1"}}"#);
            let source=f.archive(name,&[("fabric.mod.json",metadata.as_bytes())]);fs::copy(source,dir.join("mods").join(name)).unwrap();
        }
        fs::write(dir.join("unbox-performance-lock.json"),r#"[{"filename":"sodium.jar"},{"filename":"overlay.jar"}]"#).unwrap();
        let entries=list(&f.rt,&f.id,"Mods").unwrap();assert_eq!(entries.as_array().unwrap().len(),2);
        assert!(entries.as_array().unwrap().iter().all(|entry| entry["managed"] == true));
        assert!(crate::removal::remove_file(&f.rt,&f.id,"Mods","overlay.jar.disabled").is_err());
        assert!(crate::removal::remove_file(&f.rt,&f.id,"Mods","sodium.jar").is_err());
    }
    #[test]
    fn snapshot_import_uses_the_personal_loader_directory() {
        let f=Fixture::new();
        let root=profile_dir(&f.rt,&f.id).unwrap();
        let p=json!({"id":f.id,"version":"26.4-snapshot-10","loader":"fabric","channel":"custom","loaderVersion":"0.20.1"});
        fs::write(root.join("profile.json"),serde_json::to_vec(&p).unwrap()).unwrap();
        let source=f.archive("local.jar",&[("fabric.mod.json",br#"{"id":"example","version":"test"}"#)]);
        assert_eq!(import(&f.rt,&f.id,"Mods",vec![source]).unwrap()["imported"].as_array().unwrap().len(),1);
        assert!(crate::launch_modes::directory(&root,&p).unwrap().join("mods/local.jar").is_file());
        assert!(!root.join("mods/local.jar").exists());
        assert_eq!(list(&f.rt,&f.id,"Mods").unwrap()[0]["name"],"local.jar");
    }

    #[test]
    fn discover_cape_downloads_only_resolve_known_jars() {
        for version in ["26.3", "26.2", "26.1.2", "26.1", "1.21.11", "1.20.1", "1.16.5", "1.8.9"] {
            for loader in ["fabric", "neoforge", "forge"] {
                let expected = match (version, loader) {
                    ("26.1" | "26.1.2" | "26.3", "fabric" | "neoforge") => "unbox-capes.jar".to_owned(),
                    ("26.2", "fabric" | "neoforge") => "unbox-capes-26.2.jar".to_owned(),
                    ("1.21.11" | "1.20.1", "fabric" | "neoforge") | ("1.16.5", "fabric") | ("1.8.9", "forge") => format!("unbox-capes-{version}-{loader}.jar"),
                    _ => {
                        assert!(cape_module(version, loader).is_err());
                        continue;
                    }
                };
                assert_eq!(cape_module(version, loader).unwrap(), expected);
                assert_eq!(Path::new(&expected).components().count(), 1);
            }
        }
        assert!(cape_module("26.3", "../unbox-capes.jar").is_err());
        assert!(cape_module("26.4", "fabric").is_err());
    }

    #[test]
    fn optional_cape_imports_are_isolated_from_own_mods() {
        for (version,loader) in [("1.16.5","fabric"),("1.20.1","fabric"),("1.20.1","neoforge"),("1.21.11","fabric"),("1.21.11","neoforge"),
            ("26.1","fabric"),("26.1","neoforge"),("26.1.2","fabric"),("26.1.2","neoforge"),("26.2","fabric"),("26.2","neoforge"),("26.3","fabric"),("26.3","neoforge")] {
            let f=Fixture::new();
            let root=profile_dir(&f.rt,&f.id).unwrap();
            let profile=json!({"id":f.id,"version":version,"loader":loader,"channel":if version=="26.2"{"custom"}else{"beta"},"loaderVersion":if loader=="fabric"{"0.19.5"}else{"26.2.0.95"}});
            fs::write(root.join("profile.json"),serde_json::to_vec(&profile).unwrap()).unwrap();
            fs::write(root.join("launch-mode.txt"),"fps").unwrap();
            let name=cape_module(version,loader).unwrap();
            let jar=f.archive(&name,&[("fabric.mod.json",br#"{"id":"cape_fixture","version":"1"}"#)]);
            let installed=import(&f.rt,&f.id,"Mods",vec![jar]).unwrap();
            assert_eq!(installed["imported"].as_array().unwrap().len(),1,"{version} {loader} {installed}");
            assert!(list(&f.rt,&f.id,"Mods").unwrap().as_array().unwrap().iter().any(|row|row["name"]==name && row["managed"]==false));
            if crate::launch_modes::available(&profile).contains(&"own") {
                fs::write(root.join("launch-mode.txt"),"own").unwrap();
                assert!(list(&f.rt,&f.id,"Mods").unwrap().as_array().unwrap().iter().all(|row|row["name"]!=name));
            }
        }
    }
    #[test]
    fn switching_modes_isolates_import_list_remove_and_undo_and_shares_packs() {
        use crate::launch_modes as modes;
        let f=Fixture::new();
        let root=profile_dir(&f.rt,&f.id).unwrap();
        let mut p=json!({"id":f.id,"version":"26.3","loader":"fabric"});
        fs::write(root.join("profile.json"),serde_json::to_vec(&p).unwrap()).unwrap();
        fs::create_dir_all(root.join("mods")).unwrap();
        fs::write(root.join("mods/client-only.jar"),b"client").unwrap();
        let source=f.archive("extra.jar",&[("fabric.mod.json",br#"{"id":"sodium","version":"test"}"#)]);
        for mode in ["fps","own"] {
            fs::write(root.join("launch-mode.txt"),mode).unwrap();
            modes::read(&root,&mut p).unwrap();
            let game=modes::prepare_directory(&root,&p).unwrap();
            assert!(list(&f.rt,&f.id,"Mods").unwrap().as_array().unwrap().iter().all(|r|r["managed"]==true));
            let imported=import(&f.rt,&f.id,"Mods",vec![source.clone()]).unwrap();
            assert_eq!(imported["imported"].as_array().unwrap().len(),if mode=="own"{1}else{0});
            for folder in ["resourcepacks","shaderpacks"] {
                fs::write(game.join(folder).join("shared.zip"),mode.as_bytes()).unwrap();
                assert_eq!(fs::read(root.join(folder).join("shared.zip")).unwrap(),mode.as_bytes());
            }
        }
        let undo=crate::removal::remove_file(&f.rt,&f.id,"Mods","extra.jar").unwrap();
        fs::write(root.join("launch-mode.txt"),"client").unwrap();
        crate::removal::restore_inner(&f.rt,undo["token"].as_str().unwrap()).unwrap();
        assert!(list(&f.rt,&f.id,"Mods").unwrap().as_array().unwrap().iter().any(|r|r["name"]=="client-only.jar" && r["managed"]==false));
        assert!(!root.join("mods/extra.jar").exists());
        fs::write(root.join("launch-mode.txt"),"own").unwrap();
        assert_eq!(list(&f.rt,&f.id,"Mods").unwrap()[0]["name"],"extra.jar");
    }
    #[test]
    fn legacy_profile_lists_installed_pack_and_personal_files_from_their_own_directories() {
        let f = Fixture::new();
        let root = profile_dir(&f.rt, &f.id).unwrap();
        let profile = json!({"id":f.id,"version":"1.8.9","loader":"forge"});
        fs::write(root.join("profile.json"), serde_json::to_vec(&profile).unwrap()).unwrap();
        let mods = crate::game_dir(&f.rt, &profile).unwrap().join("mods");
        fs::create_dir_all(&mods).unwrap();
        fs::write(mods.join("OptiFine_1.8.9_HD_U_M5.jar"), b"fixture").unwrap();
        assert_eq!(list(&f.rt, &f.id, "Mods").unwrap()[0]["managed"], true);
        fs::create_dir_all(root.join("mods")).unwrap();
        fs::write(root.join("mods/personal.jar"), b"fixture").unwrap();
        let rows = list(&f.rt, &f.id, "Mods").unwrap();
        assert!(rows.as_array().unwrap().iter().any(|r|r["name"]=="personal.jar" && r["managed"]==false));
        assert!(rows.as_array().unwrap().iter().any(|r|r["officialKey"]=="phosphorlegacyforge"));
    }
    #[test]
    fn reads_mod_names_and_icons_from_modern_and_legacy_manifests() {
        let f = Fixture::new();
        let mut image=std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(2,2).write_to(&mut image,image::ImageFormat::Png).unwrap();
        let icon=image.into_inner();
        for (manifest, data, expected) in [
            ("META-INF/mods.toml", "logoFile='icon.png'\n[[mods]]\nmodId='forge_demo'\ndisplayName='Forge Demo'", "Forge Demo"),
            ("META-INF/neoforge.mods.toml", "[[mods]]\nmodId='neo_demo'\ndisplayName='NeoForge Demo'\nlogoFile='icon.png'", "NeoForge Demo"),
            ("fabric.mod.json", r#"{"id":"fabric_demo","name":"Fabric Demo","icon":{"32":"missing.png","128":"icon.png"}}"#, "Fabric Demo"),
            ("quilt.mod.json", r#"{"quilt_loader":{"id":"demo","metadata":{"name":"Quilt Demo","icon":{"256":"missing.png","32":"./icon.png"}}}}"#, "Quilt Demo"),
            ("mcmod.info", r#"{"modList":[{"modid":"legacy_demo","name":"Legacy Demo","logoFile":"icon.png"}]}"#, "Legacy Demo"),
        ] {
            let path = f.archive("hash-only.jar", &[(manifest, data.as_bytes()), ("icon.png", &icon)]);
            let meta = metadata(Path::new(&path), "Mods").unwrap();
            assert_eq!(meta["title"], expected);
            assert!(meta["icon"].as_str().unwrap().starts_with("data:image/png;base64,"));
        }
    }
    #[test]
    fn oversized_or_invalid_mod_metadata_has_no_display_fields() {
        let f = Fixture::new();
        for data in [vec![b'a'; 262144], b"[[mods invalid".to_vec()] {
            let path = f.archive("unknown.jar", &[("META-INF/neoforge.mods.toml", &data)]);
            let meta = metadata(Path::new(&path), "Mods").unwrap();
            assert!(meta["title"].is_null());
            assert!(meta["icon"].is_null());
        }
    }
    #[test]
    fn shared_mods_keep_verified_catalog_details_without_losing_host_permissions() {
        let f = Fixture::new();
        let path = f.archive("hash.jar", &[("META-INF/neoforge.mods.toml", b"[[mods]]\nmodId='neo_demo'\ndisplayName='Local Demo'")]);
        import(&f.rt, &f.id, "Mods", vec![path]).unwrap();
        let game = profile_dir(&f.rt, &f.id).unwrap();
        let path = game.join("mods/hash.jar");
        let hash = sha256(&path).unwrap();
        fs::write(game.join("unbox-shared-manifest.json"), serde_json::to_vec(&json!({"files":[{"kind":"mods","hash":hash}]})).unwrap()).unwrap();
        use sha2::{Digest, Sha512};
        let digest = format!("{:x}", Sha512::digest(fs::read(&path).unwrap()));
        fs::write(game.join("mods/.unbox-modrinth.json"), serde_json::to_vec(&json!({"hash.jar":{"sha512":digest,"title":"Catalog Demo","projectId":"demo","icon":"https://cdn.modrinth.com/data/demo/icon.png"}})).unwrap()).unwrap();
        let row = &list(&f.rt, &f.id, "Mods").unwrap()[0];
        assert_eq!(row["title"], "Catalog Demo");
        assert_eq!(row["projectId"], "demo");
        assert_eq!(row["origin"], "host");
        assert_eq!(row["source"], "Required by host");
        fs::write(game.join("mods/.unbox-modrinth.json"), br#"{"hash.jar":{"sha512":"wrong","title":"Wrong","projectId":"wrong"}}"#).unwrap();
        let row = &list(&f.rt, &f.id, "Mods").unwrap()[0];
        assert_eq!(row["title"], "Local Demo");
        assert!(row["projectId"].is_null());
    }
    #[test]
    fn imported_files_stay_in_selected_profile_and_duplicates_never_replace() {
        let f = Fixture::new();
        let a = f.archive(
            "demo.jar",
            &[("fabric.mod.json", br#"{"id":"demo","name":"Demo"}"#)],
        );
        let first = import(&f.rt, &f.id, "Mods", vec![a.clone()]).unwrap();
        assert_eq!(first["imported"][0], "demo.jar");
        let dest = profile_dir(&f.rt, &f.id).unwrap().join("mods/demo.jar");
        let before = fs::read(&dest).unwrap();
        let again = import(&f.rt, &f.id, "Mods", vec![a]).unwrap();
        assert_eq!(again["rejected"].as_array().unwrap().len(), 1);
        assert_eq!(fs::read(dest).unwrap(), before);
        assert_eq!(list(&f.rt, &f.id, "Mods").unwrap()[0]["title"], "Demo");
    }
    #[test]
    fn packs_shaders_and_partial_rejection() {
        let f = Fixture::new();
        let pack = f.archive("pack.zip", &[("pack.mcmeta", b"{}")]);
        let wrong = f.archive("wrong.zip", &[("nested/pack.mcmeta", b"{}")]);
        let r = import(&f.rt, &f.id, "Packs", vec![pack, wrong]).unwrap();
        assert_eq!(r["imported"].as_array().unwrap().len(), 1);
        assert_eq!(r["rejected"].as_array().unwrap().len(), 1);
        let shader = f.archive("shader.zip", &[("shaders/a.vsh", b"shader")]);
        assert_eq!(
            import(&f.rt, &f.id, "Shaders", vec![shader]).unwrap()["imported"][0],
            "shader.zip"
        );
        assert!(folder("../../").is_err());
    }
    #[test]
    fn rejects_managed_mods_symlinks_and_running_profile() {
        let f = Fixture::new();
        let a = f.archive("renamed.jar", &[("fabric.mod.json", br#"{"id":"e4mc"}"#)]);
        assert_eq!(
            import(&f.rt, &f.id, "Mods", vec![a]).unwrap()["imported"],
            json!([])
        );
        let b = f.archive("valid.jar", &[("fabric.mod.json", br#"{"id":"demo"}"#)]);
        #[cfg(unix)]
        {
            let link = f.rt.root.join("link.jar");
            std::os::unix::fs::symlink(&b, &link).unwrap();
            assert_eq!(
                import(
                    &f.rt,
                    &f.id,
                    "Mods",
                    vec![link.to_string_lossy().into_owned()]
                )
                .unwrap()["imported"],
                json!([])
            );
        }
        *f.rt.job.lock().unwrap() = json!({"busy":true,"profileId":f.id});
        assert!(import(&f.rt, &f.id, "Mods", vec![b]).is_err());
    }
    #[test]
    fn renamed_survival_mods_are_rejected_by_native_id_including_secondary_entries() {
        let f = Fixture::new();
        let fabric = f.archive("personal-name.jar", &[("fabric.mod.json", br#"{"id":"alias","provides":["inventoryprofilesnext"]}"#)]);
        let neo = f.archive("another-name.jar", &[("META-INF/neoforge.mods.toml", b"[[mods]]\nmodId='unrelated'\n[[mods]]\nmodId='veinminer'\n")]);
        for path in [fabric, neo] {
            let original = fs::read(&path).unwrap();
            let result = import(&f.rt, &f.id, "Mods", vec![path.clone()]).unwrap();
            assert_eq!(result["imported"], json!([]));
            assert!(result["rejected"][0]["reason"].as_str().unwrap_or("").contains("managed"));
            assert_eq!(fs::read(path).unwrap(), original);
        }
        assert!(list(&f.rt, &f.id, "Mods").unwrap().as_array().unwrap().is_empty());
    }
    #[test]
    fn shared_origin_requires_the_verified_hash() {
        let f = Fixture::new();
        let source = f.archive("host-name.zip", &[("pack.mcmeta", b"personal bytes")]);
        import(&f.rt, &f.id, "Packs", vec![source]).unwrap();
        let game = profile_dir(&f.rt, &f.id).unwrap();
        fs::write(game.join("unbox-shared-manifest.json"),serde_json::to_vec(&json!({"files":[{"kind":"resourcepacks","name":"host-name.zip","hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}]})).unwrap()).unwrap();
        assert_eq!(list(&f.rt, &f.id, "Packs").unwrap()[0]["origin"], "yours");
        let digest = sha256(&game.join("resourcepacks/host-name.zip")).unwrap();
        fs::write(
            game.join("unbox-shared-manifest.json"),
            serde_json::to_vec(
                &json!({"files":[{"kind":"resourcepacks","name":"different.zip","hash":digest}]}),
            )
            .unwrap(),
        )
        .unwrap();
        let listed = list(&f.rt, &f.id, "Packs").unwrap();
        assert_eq!(listed[0]["origin"], "host");
        assert_eq!(listed[0]["source"], "Required by host");
    }
}
