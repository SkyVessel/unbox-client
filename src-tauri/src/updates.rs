use crate::Runtime;
use reqwest::header::{HeaderValue,AUTHORIZATION};
use serde_json::{json,Value};
use std::{sync::Mutex,time::Duration};
use tauri_plugin_updater::{Update,UpdaterExt};
// Both the distribution location and its verification key are build-time choices.
fn channel(base: Option<&str>, key: Option<&str>) -> Option<(String, String)> {
    let url = reqwest::Url::parse(base?).ok()?;
    if url.scheme() != "https" || !url.has_host() || !url.path().ends_with('/')
        || !url.username().is_empty() || url.password().is_some()
        || url.query().is_some() || url.fragment().is_some() {
        return None;
    }
    let key = key?.trim();
    if key.is_empty() { return None; }
    Some((url.to_string(), key.to_owned()))
}

fn configured_channel() -> Option<(String, String)> {
    channel(option_env!("UNBOX_UPDATE_BASE"), option_env!("UNBOX_UPDATE_PUBLIC_KEY"))
}
struct Pending { update:Update, beta_uuid:Option<String> }
#[derive(Default)] pub struct State { pending:tokio::sync::Mutex<Option<Pending>>, progress:Mutex<Value> }
fn trusted_asset(base:&str, url:&str)->bool {
 let Some(path)=url.strip_prefix(base) else{return false};
 let Some((version,file))=path.split_once('/') else{return false};
 version.strip_prefix('v').and_then(|s|semver::Version::parse(s).ok()).is_some_and(|v|v.build.is_empty()&&(v.pre.is_empty()||is_beta(&v)))
 &&!file.is_empty()&&file.bytes().all(|c|c.is_ascii_alphanumeric()||b"._-".contains(&c))&&(file.ends_with(".app.tar.gz")||file.ends_with(".exe"))
}
fn reserve(job:&Mutex<Value>)->Result<Value,String>{let mut job=job.lock().unwrap();if job["busy"]==true{return Err("Close Minecraft and wait for downloads to finish before installing".into())}let previous=job.clone();*job=json!({"busy":true,"stage":"Updating Unbox"});Ok(previous)}
fn install_error(error:&tauri_plugin_updater::Error)->String{
 #[cfg(target_os="macos")]
 if matches!(error,tauri_plugin_updater::Error::Io(e) if e.kind()==std::io::ErrorKind::PermissionDenied){
  return format!("macOS blocked the update installation. Quit Unbox, move the app to your Applications folder, reopen it and retry. Administrator approval alone does not grant access to protected folders such as Documents. Details: {error}")
 }
 format!("Could not install the update. Details: {error}")
}
fn is_beta(v: &semver::Version) -> bool {
    v.pre.as_str().strip_prefix("beta.").is_some_and(|n| !n.is_empty() && n.bytes().all(|c| c.is_ascii_digit()))
}
fn receives_beta(root: &std::path::Path) -> bool {
    std::fs::read(root.join("receive-beta-updates")).is_ok_and(|bytes| bytes == b"1")
}
// Private beta rosters never ship with the community client.
#[cfg(not(test))]
const BETA_ACCOUNTS:&str="{}";
#[cfg(test)]
const BETA_ACCOUNTS:&str=r#"{"11111111111111111111111111111111":true}"#;
fn beta_uuid(account:&Value)->Option<&str>{
    if account["type"]!="microsoft" || account["needsSignIn"]!=false {return None}
    let uuid=account["uuid"].as_str()?;
    let allowed=serde_json::from_str::<serde_json::Map<String,Value>>(BETA_ACCOUNTS).ok()?;
    allowed.contains_key(uuid).then_some(uuid)
}
async fn selected_beta(rt:&Runtime)->Option<String>{
    let _guard=rt.auth.lock().await;
    let account=crate::auth::restore_account(rt,&Value::Null).ok()?;
    beta_uuid(&account).map(str::to_owned)
}
async fn require_beta(rt:&Runtime,uuid:&str)->Result<(),String>{
    if !receives_beta(&rt.root) || selected_beta(rt).await.as_deref()!=Some(uuid) {
        return Err("Beta access changed. Check for updates again.".into())
    }
    Ok(())
}
fn ticket_header(reply:&Value,uuid:&str)->Result<HeaderValue,String>{
    let invalid="Invalid Beta ticket. Check for updates again.";
    let ticket=reply["ticket"].as_str().ok_or(invalid)?;
    if reply["uuid"]!=uuid || ticket.len()!=64 || !ticket.bytes().all(|c|matches!(c,b'0'..=b'9'|b'a'..=b'f')) {
        return Err(invalid.into())
    }
    let mut header=HeaderValue::from_str(&format!("Bearer {ticket}")).map_err(|_|invalid)?;
    header.set_sensitive(true);
    Ok(header)
}
async fn beta_authorization(rt:&Runtime,uuid:&str)->Result<HeaderValue,String>{
    let reply=crate::social::beta_ticket(rt,uuid).await.map_err(|_|"Could not verify Beta access. Sign in again and retry.")?;
    require_beta(rt,uuid).await?;
    ticket_header(&reply,uuid)
}
#[tauri::command]
pub async fn set_beta_updates(enabled: bool, state: tauri::State<'_,State>, rt: tauri::State<'_,Runtime>) -> Result<(),String> {
    if configured_channel().is_none(){return Err("Updates are not configured for this community build.".into())}
    let mut pending = state.pending.lock().await;
    if enabled && selected_beta(&rt).await.is_none() {
        return Err("Select an authorized Microsoft account to enable Beta updates.".into())
    }
    if receives_beta(&rt.root) != enabled {
        crate::atomic(&rt.root.join("receive-beta-updates"), if enabled {b"1"} else {b"0"})?;
        *pending = None;
        *state.progress.lock().unwrap() = json!({"status":"idle"});
    }
    Ok(())
}
#[tauri::command]
pub fn update_status(state:tauri::State<State>,rt:tauri::State<Runtime>,app:tauri::AppHandle)->Value{
    let mut v=state.progress.lock().unwrap().clone();
    if configured_channel().is_none(){v=json!({"status":"unpublished"})}
    else if v.is_null(){v=json!({"status":"idle"})}
    v["currentVersion"]=json!(app.package_info().version.to_string());
    v["testingBuild"]=json!(cfg!(debug_assertions));
    v["receiveBeta"]=json!(receives_beta(&rt.root));
    v
}
async fn candidate(app:&tauri::AppHandle, rt:&Runtime, owner:Option<&str>)->Result<Option<(semver::Version,Update)>,String>{
    let beta=owner.is_some();
    let (base, public_key) = configured_channel().ok_or("Updates are not configured for this community build.")?;
    let endpoint=format!("{base}{}", if beta {"beta.json"} else {"latest.json"});
    let mut builder=app.updater_builder().pubkey(public_key).clear_headers().no_proxy().timeout(Duration::from_secs(30))
        .configure_client(|c|c.redirect(updater_http::redirect::Policy::none()))
        .endpoints(vec![endpoint.parse().map_err(|_|"Invalid update URL")?]).map_err(|_|"Invalid updater configuration")?;
    if let Some(uuid)=owner {
        builder=builder.header(AUTHORIZATION,beta_authorization(rt,uuid).await?).map_err(|_|"Invalid Beta authorization")?;
    }
    let update=builder.build().map_err(|_|"Could not configure updater")?.check().await.map_err(|_|if beta {"Could not check the Beta channel. Retry later."} else {"Could not check the stable channel. Retry later."})?;
    let Some(mut u)=update else{return Ok(None)};
    let version=semver::Version::parse(&u.version).map_err(|_|"Invalid update version")?;
    if (beta && !is_beta(&version)) || (!beta && !version.pre.is_empty()) ||
        !trusted_asset(&base,u.download_url.as_str()) || !u.download_url.as_str().starts_with(&format!("{base}v{version}/")) || u.signature.is_empty() {
        return Err("Invalid package for this update channel".into())
    }
    // The plugin copies check headers onto the download. Never retain a ticket while waiting for the user.
    u.headers.remove(AUTHORIZATION);
    u.timeout=Some(Duration::from_secs(300));
    Ok(Some((version,u)))
}
#[tauri::command]
pub async fn check_update(state:tauri::State<'_,State>,rt:tauri::State<'_,Runtime>,app:tauri::AppHandle)->Result<Value,String>{
    if configured_channel().is_none(){return Ok(json!({"status":"unpublished","receiveBeta":false}))}
    let mut pending=state.pending.try_lock().map_err(|_|"An update operation is already in progress")?;
    *pending=None;
    let owner=if receives_beta(&rt.root){selected_beta(&rt).await}else{None};
    let beta=owner.is_some();
    let result=async{
        let next=if let Some(uuid)=owner.as_deref(){
            let (stable,preview)=tokio::join!(candidate(&app,&rt,None),candidate(&app,&rt,Some(uuid)));
            match (stable,preview){
                (Ok(a),Ok(b))=>a.into_iter().chain(b).max_by(|a,b|a.0.cmp(&b.0)),
                (Ok(Some(u)),Err(_))|(Err(_),Ok(Some(u)))=>Some(u),
                (Err(e),_)|(_,Err(e))=>return Err(e)
            }
        }else{candidate(&app,&rt,None).await?};
        if let Some((version,u))=next{
            let beta_uuid=if is_beta(&version) {
                let uuid=owner.as_deref().ok_or("Beta access required")?;
                require_beta(&rt,uuid).await?;
                Some(uuid.to_owned())
            }else{None};
            let view=json!({"status":"available","version":u.version,"notes":u.body.as_deref().unwrap_or("")});
            *pending=Some(Pending{update:u,beta_uuid});
            Ok(view)
        }else{Ok(json!({"status":"current"}))}
    }.await;
    *state.progress.lock().unwrap()=match &result{Ok(v)=>v.clone(),Err(e)=>json!({"status":"error","error":e})};
    result.map(|mut view|{view["receiveBeta"]=json!(beta);view})
}
#[tauri::command]
pub async fn install_update(state:tauri::State<'_,State>,rt:tauri::State<'_,Runtime>,app:tauri::AppHandle)->Result<(),String>{
 let pending=state.pending.try_lock().map_err(|_|"An update operation is already in progress")?;
 let choice=pending.as_ref().ok_or("Check for updates first")?;
 let mut update=choice.update.clone();
 if let Some(uuid)=choice.beta_uuid.as_deref() {
     require_beta(&rt,uuid).await?;
     update.headers.insert(AUTHORIZATION,beta_authorization(&rt,uuid).await?);
 }
 #[cfg(target_os="macos")]
 if !std::env::current_exe().map_err(|_|"Could not find Unbox application")?.to_string_lossy().contains(".app/Contents/MacOS/"){return Err("Open the installed Unbox app to apply updates".into())}
 // The same lock used by start_game prevents a launch racing with installation.
 let previous=reserve(&rt.job)?;
 *state.progress.lock().unwrap()=json!({"status":"downloading","version":update.version,"downloaded":0});
 let result=async{
  let mut downloaded=0u64;
  let bytes=update.download(|n,total|{downloaded+=n as u64;*state.progress.lock().unwrap()=json!({"status":"downloading","version":update.version,"downloaded":downloaded,"total":total});},||{}).await.map_err(|_|"Download or signature verification failed. No update was installed.")?;
  if let Some(uuid)=choice.beta_uuid.as_deref(){require_beta(&rt,uuid).await?;}
  *state.progress.lock().unwrap()=json!({"status":"installing","version":update.version});
  update.install(bytes).map_err(|e|install_error(&e))?;Ok::<(),String>(())
 }.await;
 if let Err(e)=result{*rt.job.lock().unwrap()=previous;*state.progress.lock().unwrap()=json!({"status":"available","version":update.version,"notes":update.body,"error":e});return Err(e)}
 *state.progress.lock().unwrap()=json!({"status":"restarting"});app.restart();
}
#[cfg(test)]mod tests{
 use super::*;
 #[test]fn beta_requires_an_active_microsoft_login_even_for_linked_players(){
  let accounts=serde_json::from_str::<serde_json::Map<String,Value>>(BETA_ACCOUNTS).unwrap();
  assert_eq!(accounts.len(),1);
  for uuid in accounts.keys(){
   let account=json!({"type":"microsoft","needsSignIn":false,"uuid":uuid,"name":"Renamed"});
   assert_eq!(beta_uuid(&account),Some(uuid.as_str()));
   for kind in ["local","unbox"] {
    assert_eq!(beta_uuid(&json!({"type":kind,"needsSignIn":false,"uuid":uuid,"microsoftUuid":uuid})),None);
   }
   let mut stale=account.clone();stale["needsSignIn"]=json!(true);
   assert_eq!(beta_uuid(&stale),None);
   let mut other=account;other["uuid"]=json!("0".repeat(32));other["microsoftUuid"]=json!(uuid);
   assert_eq!(beta_uuid(&other),None);
  }
  assert_eq!(beta_uuid(&Value::Null),None);
 }
 #[test]fn tickets_are_sensitive_and_bound_to_the_selected_player(){
  let uuid="1".repeat(32);
  let reply=json!({"uuid":uuid,"ticket":"ab09".repeat(16)});
  let header=ticket_header(&reply,&uuid).unwrap();
  assert!(header.is_sensitive());
  assert_eq!(header.to_str().unwrap(),format!("Bearer {}","ab09".repeat(16)));
  assert!(ticket_header(&reply,&"2".repeat(32)).is_err());
  for token in ["0".repeat(63),"0".repeat(65),"A".repeat(64),"g".repeat(64),format!("{}\n","1".repeat(63))]{
   assert!(ticket_header(&json!({"uuid":uuid,"ticket":token}),&uuid).is_err());
  }
 }
 const RELEASES:&str="https://updates.example.test/releases/";
 #[test]fn community_updates_require_both_a_secure_directory_and_a_key(){
  let key=Some("fixture");
  assert!(channel(None,key).is_none());
  assert!(channel(Some(RELEASES),None).is_none());
  assert!(channel(Some(RELEASES),Some(" ")).is_none());
  for base in ["http://example.com/", "https://example.com/x", "https://a@example.com/", "https://example.com/?x"] {
   assert!(channel(Some(base),key).is_none());
  }
  assert!(channel(Some(RELEASES),key).is_some());
 }
 #[test]fn release_assets_are_confined_to_the_configured_origin_and_directory(){
  assert!(trusted_asset(RELEASES,&format!("{RELEASES}v0.2.21/Unbox.Client_0.2.21_aarch64.app.tar.gz")));
  assert!(trusted_asset(RELEASES,&format!("{RELEASES}v0.2.21/Unbox.Client_0.2.21_windows-x64-setup.exe")));
  for path in ["../bad.exe","v1/evil.exe","v1.2.3/../bad.exe","v1.2.3/a.exe?x=1","v1.2.3/a.exe#x","v1.2.3/%2e%2e.exe","v1.2.3/a/b.exe","v1.2.3/","v1.2.3/a.json"]{assert!(!trusted_asset(RELEASES,&format!("{RELEASES}{path}")),"{path}");}
  for url in ["https://updates.example.test/other/v1.2.3/a.exe","http://updates.example.test/releases/v1.2.3/a.exe","https://updates.example.test.evil.test/releases/v1.2.3/a.exe"]{assert!(!trusted_asset(RELEASES,url));}
 }
 #[test]fn beta_is_opt_in_and_only_versioned_beta_assets_are_allowed(){
  let dir=std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
  assert!(!receives_beta(&dir));
  crate::atomic(&dir.join("receive-beta-updates"),b"1").unwrap();assert!(receives_beta(&dir));
  crate::atomic(&dir.join("receive-beta-updates"),b"0").unwrap();assert!(!receives_beta(&dir));
  assert!(trusted_asset(RELEASES,&format!("{RELEASES}v0.2.29-beta.1/test.exe")));
  for tag in ["v0.2.29-rc.1","v0.2.29-beta.foo","v0.2.29-beta.1+extra"]{assert!(!trusted_asset(RELEASES,&format!("{RELEASES}{tag}/test.exe")));}
  std::fs::remove_dir_all(dir).unwrap();
 }
 #[test]fn updater_cannot_replace_active_game_job_or_race_with_launch(){let job=Mutex::new(json!({"busy":true,"stage":"Playing","profileId":"test"}));let before=job.lock().unwrap().clone();assert!(reserve(&job).is_err());assert_eq!(*job.lock().unwrap(),before);*job.lock().unwrap()=json!({"busy":false});let previous=reserve(&job).unwrap();assert_eq!(previous["busy"],false);assert!(reserve(&job).is_err());}
 #[test]fn install_failure_preserves_the_actual_cause(){
  let error=tauri_plugin_updater::Error::Io(std::io::Error::new(std::io::ErrorKind::Other,"No space left on device"));
  let message=install_error(&error);assert!(message.contains("No space left on device"));assert!(!message.contains("permissions"));assert!(!message.contains("Administrator"));
  let error=tauri_plugin_updater::Error::PreviousAppNotRestored(std::path::PathBuf::from("/backup/Unbox Client.app"));
  assert!(install_error(&error).contains("/backup/Unbox Client.app"));
 }
 #[cfg(target_os="macos")]
 #[test]fn mac_permission_failure_explains_folder_access(){
  let error=tauri_plugin_updater::Error::Io(std::io::Error::from(std::io::ErrorKind::PermissionDenied));
  let message=install_error(&error);assert!(message.contains("Applications"));assert!(message.contains("Documents"));assert!(message.contains(&error.to_string()));
 }
}
