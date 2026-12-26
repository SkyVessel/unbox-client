#![cfg_attr(all(target_os = "windows", not(test)), windows_subsystem = "windows")]
mod social_diagnostics;
mod process;
mod skin_library;
mod wardrobe;
mod world_library;
mod profile_worlds;
mod party;
mod party_rtc;
mod mod_art;
#[cfg(any(target_os="macos",test))]
mod credential_cache;
#[cfg(target_os="windows")]
mod windows_vault;
#[cfg(target_os="windows")]
use windows_vault as platform_vault;
#[cfg(target_os="linux")]
mod linux_vault;
#[cfg(target_os="linux")]
mod linux_desktop;
#[cfg(target_os="linux")]
use linux_vault as platform_vault;
mod launcher;
mod java_runtime;
mod launch_modes;
mod mode_backup;
mod fabric_api;
mod neoforge;
mod versions;
mod unpvp;
mod beta;
mod auth;
mod content;
mod official_mods;
mod catalog;
mod removal;
mod social;
mod feedback;
mod updates;
mod news;
mod sharing;
mod collaboration;
mod fabric_metadata;
mod game_catalog;
mod graphics;
use serde_json::{json, Value};
use std::{fs, path::PathBuf, sync::{Arc, Mutex}};
use tauri::Manager;

#[derive(Clone)]
pub struct Runtime { pub root: PathBuf, pub resources: PathBuf, pub job: Arc<Mutex<Value>>, pub auth:Arc<tokio::sync::Mutex<auth::AuthState>>, pub social:Arc<tokio::sync::Mutex<social::State>> }
pub fn atomic(path: &std::path::Path, data: &[u8]) -> Result<(), String> {
    if let Some(p) = path.parent() { fs::create_dir_all(p).map_err(|e|e.to_string())?; }
    let temp = path.with_extension("tmp"); fs::write(&temp, data).map_err(|e|e.to_string())?;
    fs::rename(temp, path).map_err(|e|e.to_string())
}
pub fn profile_dir(rt: &Runtime, id: &str) -> Result<PathBuf,String> {
    uuid::Uuid::parse_str(id).map_err(|_|"Invalid profile ID")?;
    Ok(rt.root.join("profiles").join(id))
}
pub fn game_dir(rt:&Runtime,profile:&Value)->Result<PathBuf,String>{
 let dir=profile_dir(rt,profile["id"].as_str().ok_or("Missing profile ID")?)?;
 Ok(if profile["version"]=="1.8.9"&&profile["loader"]=="forge"{dir.join(if unpvp::clean_test(profile){"clean-test"}else{"unpvp-ui"})}else{dir})
}
#[tauri::command]
async fn bootstrap(rt: tauri::State<'_,Runtime>) -> Result<Value,String> {
    let path=rt.root.join("state.json");
    let _guard=rt.auth.lock().await;
    let mut saved=if path.exists(){serde_json::from_slice::<Value>(&fs::read(path).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?}else{json!({"profiles":[],"selected":null,"settings":{"memory":4096,"reducedMotion":false,"reducedTransparency":false,"minimize":true},"account":null})};
    let before=saved.clone();sharing::normalize_profiles(&mut saved);if saved!=before{atomic(&rt.root.join("state.json"),&serde_json::to_vec(&saved).unwrap())?;}
    let (account,storage_error)=auth::launcher_account(&rt,&saved["account"])?;
    saved["account"]=account;
    Ok(json!({"state":saved,"storageError":storage_error,"dataDirectory":rt.root,"native":true,"version":"26.1"}))
}
#[tauri::command]
async fn save_state(rt: tauri::State<'_,Runtime>, mut state: Value) -> Result<Value,String> {
    if !state.is_object() || !state["profiles"].is_array() {return Err("Invalid state".into())}
    for p in state["profiles"].as_array().unwrap() {profile_dir(&rt,p["id"].as_str().ok_or("Missing ID")?)?;}
    for p in state["profiles"].as_array_mut().unwrap(){
        let dir=profile_dir(&rt,p["id"].as_str().unwrap())?;
        if let Ok(bytes)=fs::read(dir.join("profile.json")){if let Ok(saved)=serde_json::from_slice::<Value>(&bytes){p["channel"]=json!(versions::channel(&saved));p["cleanTest"]=json!(unpvp::clean_test(&saved));}}
    }
    let _guard=rt.auth.lock().await;
    let (account,storage_error)=auth::launcher_account(&rt,&state["account"])?;
    state["account"]=account;
    // Preserve the last stored metadata on failure, never trust an IPC account.
    if storage_error.is_some() {
        state["account"]=match fs::read(rt.root.join("state.json")) {
            Ok(bytes)=>serde_json::from_slice::<Value>(&bytes).map_err(|e|e.to_string())?["account"].clone(),
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Value::Null,
            Err(e)=>return Err(e.to_string()),
        };
    }
    state["profiles"].as_array_mut().unwrap().retain(|p|profile_dir(&rt,p["id"].as_str().unwrap()).is_ok_and(|d|d.join("profile.json").is_file()));
    if let Ok(bytes)=fs::read(rt.root.join("state.json")){if let Ok(saved)=serde_json::from_slice::<Value>(&bytes){sharing::merge_saved_profiles(&mut state,&saved);}}
    if !state["profiles"].as_array().unwrap().iter().any(|p|p["id"]==state["selected"]){state["selected"]=state["profiles"].get(0).map(|p|p["id"].clone()).unwrap_or(Value::Null)}
    collaboration::merge_saved_profiles(&rt,&mut state);
    atomic(&rt.root.join("state.json"),serde_json::to_vec_pretty(&state).map_err(|e|e.to_string())?.as_slice())?;
    if storage_error.is_some(){state["account"]=Value::Null;}
    Ok(state)
}
#[tauri::command]
async fn create_profile(rt: tauri::State<'_, Runtime>, name: String, version: String, loader: String, icon: String, channel: Option<String>, clean_test: Option<bool>) -> Result<Value,String> {
    let channel=channel.as_deref().unwrap_or("stable");
    let clean=clean_test.unwrap_or(false);if clean{return Err("Clean Test has been retired. Choose 1.8.9 unpvp Beta.".into())}
    let loader_pin = match (channel, loader.as_str(), version.as_str()) {
        ("custom", "fabric", "26.2") => Some("0.19.5".into()),
        ("custom", "fabric", _) => Some(game_catalog::loader(&rt, &version).await?),
        ("custom", "vanilla", "26.2")=> None,
        ("custom", "neoforge", "26.2") => versions::neoforge(&version).map(|(pin, _)| pin.to_owned()),
        ("custom", _, _) => game_catalog::catalog_entry(&rt,&version,&loader)?,
        _ => None,
    };
    if channel!="custom" && loader_pin.is_none() && !versions::profile_supported(&version,&loader,channel){return Err("Unsupported Minecraft version, loader or release channel".into())}
    let name=name.trim(); if name.is_empty() || name.chars().count()>48 {return Err("Use a name between 1 and 48 characters".into())}
    if !["grass_block","stone","dirt","oak_planks","bricks","tnt","gold_block","iron_block","cobblestone","oak_log","sand","bookshelf","crafting_table","diamond_block","emerald_block","redstone_block","lapis_block","obsidian","netherrack","end_stone","quartz_block","amethyst_block","moss_block","pumpkin"].contains(&icon.as_str()){return Err("Unknown block icon".into())}
    let id=uuid::Uuid::new_v4().to_string(); let dir=profile_dir(&rt,&id)?;
    let mut profile=json!({"id":id,"name":name,"version":version,"loader":loader,"icon":icon,"channel":channel,"cleanTest":clean});
    fabric_api::initialize(&rt,&mut profile).await;
    if let Some(pin)=loader_pin{profile["loaderVersion"]=json!(pin);profile["launchMode"]=json!("own");}
    atomic(&dir.join("profile.json"),&serde_json::to_vec_pretty(&profile).unwrap())?;
    Ok(profile)
}
#[tauri::command]
fn save_modules(rt: tauri::State<Runtime>, id: String, config: Value) -> Result<(),String> {
    let dir=profile_dir(&rt,&id)?.join("config");
    let mut merged=read_properties(&dir.join("unbox.properties"));
    let patch=config.as_object().ok_or("Invalid module config")?;
    for(k,v)in patch {merged.insert(k.clone(),v.clone());}
    let mut lines=String::from("# Unbox Client settings\n");
    for (key,value) in &merged {
        if !key.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'.'||b==b'_') {return Err("Invalid setting name".into())}
        let value=match value {Value::Bool(v)=>v.to_string(),Value::Number(v)=>v.to_string(),Value::String(v)=>v.to_owned(),_=>continue};
        if value.contains(['\n','\r','\\']) || value.len()>4096 {return Err("Invalid setting value".into())}
        lines.push_str(&format!("{key}={value}\n"));
    }
    atomic(&dir.join("unbox.properties"),lines.as_bytes())
}
fn read_properties(path:&std::path::Path)->serde_json::Map<String,Value>{
    let mut result=serde_json::Map::new();
    if let Ok(s)=fs::read_to_string(path){for line in s.lines(){if line.starts_with('#')||line.starts_with('!'){continue}if let Some((k,v))=line.split_once('='){let v=v.replace("\\#","#");let value=if v=="true"||v=="false"{json!(v=="true")}else if let Ok(n)=v.parse::<i64>(){json!(n)}else{json!(v)};result.insert(k.to_owned(),value);}}}result
}
#[tauri::command]
fn read_modules(rt: tauri::State<Runtime>, id:String)->Result<Value,String>{Ok(Value::Object(read_properties(&profile_dir(&rt,&id)?.join("config/unbox.properties"))))}
#[tauri::command]
fn status(rt: tauri::State<Runtime>) -> Value {rt.job.lock().unwrap().clone()}
#[tauri::command]
fn start_game(rt: tauri::State<Runtime>, app: tauri::AppHandle, id: String, username: String, memory: u32, prepare_only: bool, expected_mode: Option<String>) -> Result<(),String> {
    launch_profile(rt.inner().clone(),app,id,username,memory,prepare_only,expected_mode)
}
pub fn launch_profile(runtime:Runtime,app:tauri::AppHandle,id:String,username:String,memory:u32,prepare_only:bool,expected_mode:Option<String>)->Result<(),String>{
    let rt=&runtime;
    if username.is_empty()||username.len()>16||!username.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'){return Err("Local name must be 1–16 letters, numbers or underscores".into())}
    let dir=profile_dir(&rt,&id)?;
    let mut profile:Value=serde_json::from_slice(&fs::read(dir.join("profile.json")).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
    if unpvp::clean_test(&profile){return Err("Clean Test has been retired. Choose 1.8.9 unpvp Beta.".into())}
    {let job=rt.job.lock().unwrap();if job["busy"]==true{return Err("A game or preparation is already running".into())}catalog::recover(&dir)?;}
    world_library::ensure(rt,&id)?;
    {let mut job=rt.job.lock().unwrap();if job["busy"]==true{return Err("A game or preparation is already running".into())}launch_modes::read(&dir,&mut profile)?;
     if expected_mode.as_deref().is_some_and(|mode|mode!=launch_modes::selected(&profile)){return Err("Launch mode changed. Select the mode again.".into())}
     catalog::recover(&launch_modes::directory(&dir,&profile)?)?;*job=json!({"busy":true,"stage":"Checking files","progress":0,"profileId":id});}
    run_profile(runtime,app,profile,username,memory,prepare_only);Ok(())
}
pub fn run_profile(runtime:Runtime,app:tauri::AppHandle,profile:Value,username:String,memory:u32,prepare_only:bool){
    tauri::async_runtime::spawn(async move {
        let mut current=profile.clone();
        let result=async{for _ in 0..4{let run=launcher::run(&runtime,&current,&username,memory.clamp(2048,16384),prepare_only,false,Some(&app)).await;let resumed=match run{Err(e)=>Err(e),Ok(()) if prepare_only||launch_modes::selected(&current)==launch_modes::OWN=>Ok(None),Ok(())=>sharing::resume(&runtime,&current).await};feedback::finish_modern(&runtime,&current,&resumed).await;if let Some(next)=resumed?{current=next;*runtime.job.lock().unwrap()=json!({"busy":true,"stage":"Preparing friend’s mods","profileId":current["id"]});}else{return Ok(())}}Err::<(),String>("Host mods keep changing. Ask for a new invitation.".into())}.await;
        let mut job=runtime.job.lock().unwrap();
        *job=match result {Ok(_)=>json!({"busy":false,"stage":if prepare_only{"Ready"}else{"Game closed"},"progress":100,"profileId":current["id"]}),Err(e)=>json!({"busy":false,"stage":"Failed","error":e,"profileId":current["id"]})};
    });
}
#[tauri::command]
async fn list_content(rt: tauri::State<'_,Runtime>, id: String, kind: String) -> Result<Value,String> {
    let rt=rt.inner().clone();
    let reader=rt.clone();
    let (mut rows,dir)=tauri::async_runtime::spawn_blocking(move||{
        let rows=content::list(&reader,&id,&kind)?;
        let dir=if kind=="Mods"{Some(launch_modes::directory(&profile_dir(&reader,&id)?,&catalog::profile(&reader,&id)?)?.join("mods"))}else{None};
        Ok::<_,String>((rows,dir))
    }).await.map_err(|_|"Could not read content list")??;
    if let Some(dir)=dir{mod_art::fill_list(&rt,&dir,&mut rows).await;}
    Ok(rows)
}
fn managed_mod_names(game:&std::path::Path)->std::collections::HashSet<String>{
    let mut names=std::collections::HashSet::from(["unbox-client.jar".to_owned(),"unbox-friend-worlds.jar".to_owned()]);
    for manifest in ["unbox-performance-lock.json","unbox-survival-mods-lock.json","unbox-beta-mods.json"]{if let Ok(bytes)=fs::read(game.join(manifest)){if let Ok(Value::Array(entries))=serde_json::from_slice::<Value>(&bytes){for m in entries{if let Some(name)=m["filename"].as_str(){names.insert(name.to_owned());names.insert(format!("{name}.disabled"));}}}}}
    names
}
#[cfg(test)]mod content_tests{
    use super::*;
    #[test]fn only_bundled_client_files_are_hidden(){
        let root=std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());fs::create_dir_all(&root).unwrap();
        fs::write(root.join("unbox-performance-lock.json"),br#"[{"filename":"sodium.jar"},{"filename":"fabric-api.jar"}]"#).unwrap();
        let hidden=managed_mod_names(&root);
        assert!(hidden.contains("unbox-client.jar"));assert!(hidden.contains("sodium.jar"));assert!(hidden.contains("fabric-api.jar"));
        assert!(!hidden.contains("create.jar"));assert!(!hidden.contains("my-personal-mod.jar"));
        fs::remove_dir_all(root).unwrap();
    }
}
#[tauri::command]
fn open_plus_checkout() -> Result<(),String> {
    Err("Purchases are unavailable in community builds.".into())
}
#[tauri::command]
fn open_folder(rt: tauri::State<Runtime>, id: Option<String>) -> Result<(),String> {
    let p=if let Some(id)=id{profile_dir(&rt,&id)?}else{rt.root.clone()};fs::create_dir_all(&p).map_err(|e|e.to_string())?;
    #[cfg(target_os="macos")] let program="open";
    #[cfg(target_os="windows")] let program="explorer";
    #[cfg(target_os="linux")] let program="xdg-open";
    crate::process::command(program).arg(p).spawn().map_err(|e|e.to_string())?;Ok(())
}
#[tauri::command]
fn open_licenses(rt: tauri::State<Runtime>) -> Result<(),String> {
    let target=rt.root.join("third-party");fs::create_dir_all(&target).map_err(|e|e.to_string())?;
    for entry in fs::read_dir(rt.resources.join("resources")).map_err(|e|e.to_string())? {
        let entry=entry.map_err(|e|e.to_string())?;let name=entry.file_name();let name=name.to_string_lossy();
        if name=="third-party-notices.html"||name.ends_with("-sources.zip") {
            atomic(&target.join(name.as_ref()),&fs::read(entry.path()).map_err(|e|e.to_string())?)?;
        }
    }
    let index=target.join("third-party-notices.html");if !index.is_file(){return Err("Third-party notices are missing from this build".into())}
    #[cfg(target_os="macos")] let program="open";
    #[cfg(target_os="windows")] let program="explorer";
    #[cfg(target_os="linux")] let program="xdg-open";
    crate::process::command(program).arg(index).spawn().map_err(|e|e.to_string())?;Ok(())
}
fn main() {
    tauri::Builder::default().plugin(tauri_plugin_updater::Builder::new().build()).manage(updates::State::default()).setup(|app| {
        let root=app.path().app_data_dir()?;fs::create_dir_all(&root)?;
        let rt=Runtime {root,resources:app.path().resource_dir()?,job:Arc::new(Mutex::new(json!({"busy":false,"stage":"Idle"}))),auth:Arc::new(tokio::sync::Mutex::new(auth::AuthState::default())),social:Arc::new(tokio::sync::Mutex::new(social::State::default()))};
        social::start(rt.clone());skin_library::start(rt.clone());app.manage(rt);Ok(())
    }).invoke_handler(tauri::generate_handler![open_plus_checkout,graphics::graphics_api,fabric_api::fabric_api_update,game_catalog::game_versions,launch_modes::launch_modes,mode_backup::world_snapshots,collaboration::community,catalog::catalog_compatible,catalog::catalog_project,catalog::catalog_search,catalog::catalog_categories,catalog::catalog_plan,catalog::catalog_install,catalog::catalog_status,catalog::catalog_cancel,news::news_feed,wardrobe::export_cape,wardrobe::browse_skins,wardrobe::wardrobe,content::install_unbox_capes,content::download_unbox_capes,skin_library::skin_library_list,skin_library::skin_library_rename,skin_library::skin_library_folder,skin_library::skin_library_import,skin_library::skin_library_delete,skin_library::skin_library_apply,party::party,party_rtc::party_rtc_open,party_rtc::party_rtc,profile_worlds::profile_worlds,profile_worlds::export_profile_world,world_library::list_worlds, world_library::preflight_world, world_library::set_profile_environment, updates::set_beta_updates,updates::check_update,updates::install_update,updates::update_status,auth::auth_local_rename,auth::auth_info,auth::auth_accounts,auth::auth_select,auth::auth_local,auth::auth_unbox_password,auth::auth_unbox_link,auth::auth_refresh_profile,auth::auth_upload_skin,auth::auth_begin,auth::auth_open,auth::auth_poll,auth::auth_cancel,auth::auth_sign_out,bootstrap,save_state,create_profile,save_modules,read_modules,status,start_game,list_content,open_folder,open_licenses,official_mods::edit_official_mods,removal::remove_content,removal::remove_profile,removal::restore_removed,content::import_content,content::install_viewmodel,content::open_content_folder,social::social_status,social::social_action,social::asset_action]).run(tauri::generate_context!()).expect("Unable to start Unbox Client");
}
