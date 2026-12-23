use crate::{auth, profile_dir, Runtime};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
#[derive(Clone, Serialize, Deserialize)]
struct Identity {
    id: String,
    token: String,
}
#[derive(Default)]
pub struct State {
    pub view: Value,
    last_command: String,
    last_sync: Option<std::time::Instant>,
    last_mailbox: String,
    last_room: String,
    claimed_invite: String,
    claimed_at: u64,
    account_key: String,
    seen_invites: std::collections::BTreeSet<String>,
    route_sent: std::collections::BTreeMap<String,String>,
    io: std::sync::Arc<tokio::sync::Mutex<()>>,
}
pub(crate) fn atomic(path:&std::path::Path,data:&[u8])->Result<(),String>{
    use std::io::Write;
    let tmp=path.with_file_name(format!(".unbox-{}.tmp",uuid::Uuid::new_v4()));
    let mut options=fs::OpenOptions::new();options.write(true).create_new(true);
    #[cfg(unix)]{use std::os::unix::fs::OpenOptionsExt;options.mode(0o600);}
    let result=(||->std::io::Result<()>{let mut f=options.open(&tmp)?;f.write_all(data)?;fs::rename(&tmp,path)})();
    if result.is_err(){let _=fs::remove_file(&tmp);}result.map_err(|_|"Could not write private game bridge".into())
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        * 1000
}
const UNCONFIGURED: &str = "Online services are not configured for this community build.";

fn https_origin(raw: &str) -> Option<String> {
    let url = reqwest::Url::parse(raw).ok()?;
    if url.scheme() != "https" || !url.has_host() || !url.username().is_empty()
        || url.password().is_some() || url.path() != "/" || url.query().is_some()
        || url.fragment().is_some() { return None; }
    Some(url.origin().ascii_serialization())
}

pub(crate) fn configured_origin() -> Option<String> {
    option_env!("UNBOX_SOCIAL_ORIGIN").and_then(https_origin)
}

pub(crate) fn endpoint(_rt: &Runtime) -> Result<String, String> {
    configured_origin().ok_or_else(|| UNCONFIGURED.into())
}

#[cfg(test)]
mod community_endpoint_tests {
    use super::*;
    #[test]
    fn only_an_explicit_secure_origin_is_accepted() {
        assert_eq!(https_origin("https://social.example.test/").as_deref(), Some("https://social.example.test"));
        for raw in ["", "http://social.example.test", "https://a@social.example.test", "https://example.test/path", "https://example.test/?test", "https://example.test/#fragment"] {
            assert!(https_origin(raw).is_none());
        }
    }
}

fn identity(key: &str) -> Result<Identity, String> {
    let origin = configured_origin().ok_or(UNCONFIGURED)?;
    let name = format!("friends-{origin}-{key}");
    #[cfg(target_os = "macos")]
    {
        if let Some(b)=crate::credential_cache::read("dev.unbox.community.social",&name,||{
            match security_framework::passwords::get_generic_password("dev.unbox.community.social",&name){
                Ok(b)=>Ok(Some(b)),Err(e) if e.code()==-25300=>Ok(None),Err(_)=>Err("Allow Unbox access to macOS Keychain".into())
            }
        })?{return serde_json::from_slice(&b).map_err(|_|"Saved friend identity is invalid".into())}
        let i = Identity {
            id: uuid::Uuid::new_v4().to_string(),
            token: format!(
                "{}{}",
                uuid::Uuid::new_v4().simple(),
                uuid::Uuid::new_v4().simple()
            ),
        };
        let bytes=serde_json::to_vec(&i).unwrap();
        crate::credential_cache::write("dev.unbox.community.social",&name,&bytes,||{
            security_framework::passwords::set_generic_password("dev.unbox.community.social",&name,&bytes).map_err(|_|"Could not save friend identity in Keychain".into())
        })?;
        Ok(i)
    }
    #[cfg(any(target_os = "windows",target_os = "linux"))]
    {
        if let Some(b)=crate::platform_vault::read("dev.unbox.community.social",&name)?{return serde_json::from_slice(&b).map_err(|_|"Saved friend identity is invalid".into())}
        let i=Identity{id:uuid::Uuid::new_v4().to_string(),token:format!("{}{}",uuid::Uuid::new_v4().simple(),uuid::Uuid::new_v4().simple())};
        crate::platform_vault::write("dev.unbox.community.social",&name,&serde_json::to_vec(&i).unwrap())?;
        Ok(i)
    }
    #[cfg(not(any(target_os = "macos",target_os = "windows",target_os = "linux")))]
    Err("Secure friend identity storage is currently macOS only".into())
}
async fn account(rt: &Runtime) -> Result<Value, String> {
    let _a = rt.auth.lock().await;
    let a = auth::restore_account(rt, &Value::Null)?;
    if a.is_null() {
        return Err("Choose an account to use friends".into());
    }
    Ok(a)
}
async fn request(rt: &Runtime, url: &str, i: &Identity, path: &str, body: Value) -> Result<Value, String> {
    static HTTP: std::sync::OnceLock<reqwest::Client> = std::sync::OnceLock::new();
    let client = HTTP.get_or_init(|| reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .expect("Friends HTTP client"));
    let started=std::time::Instant::now();
    let mut event=crate::social_diagnostics::request(path,&body);
    let response=client.post(format!("{url}/v1/{path}"))
        .timeout(Duration::from_secs(if path=="invites" {3} else {15}))
        .header("X-Unbox-Request-Id",event["request"].as_str().unwrap_or(""))
        .bearer_auth(&i.token).json(&body).send().await;
    let r=match response {
        Ok(r)=>r,
        Err(e)=>{
            event["failure"]=json!(if e.is_timeout(){"timeout"}else if e.is_connect(){"connect"}else{"request"});
            event["elapsedMs"]=json!(started.elapsed().as_millis() as u64);
            crate::social_diagnostics::append(&rt.root,event);
            return Err("Friends service is unreachable. Retrying automatically.".into())
        }
    };
    let status=r.status();event["httpStatus"]=json!(status.as_u16());
    if let Some(ray)=r.headers().get("cf-ray").and_then(|v|v.to_str().ok()).filter(|s|s.len()<80&&s.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-')){event["edgeRequest"]=json!(ray);}
    let parsed=r.json::<Value>().await;
    event["elapsedMs"]=json!(started.elapsed().as_millis() as u64);
    let v=match parsed {
        Ok(v)=>v,
        Err(_)=>{
            event["failure"]=json!("invalid_response");crate::social_diagnostics::append(&rt.root,event);
            return Err(if status.is_client_error() && status.as_u16()!=429 {"Friends request rejected"}else{"Friends service returned an invalid response"}.into())
        }
    };
    if !status.is_success() {
        event["failure"]=json!(crate::social_diagnostics::server_error(&v));
        crate::social_diagnostics::append(&rt.root,event);
        if status.is_server_error() || status.as_u16()==429 {return Err("Friends service unavailable. Retrying automatically.".into())}
        return Err(v["error"].as_str().unwrap_or("Friends service unavailable").chars().take(160).collect());
    }
    if matches!(path,"invites/transport"|"invites/relay"|"invites/send"|"invites/dismiss"|"room") {
        event["ok"]=json!(true);crate::social_diagnostics::append(&rt.root,event);
    }
    Ok(v)
}
pub(crate) fn face(a: &Value) -> Option<String> {
    let s = a["skin"].as_str()?.strip_prefix("data:image/png;base64,")?;
    let bytes = STANDARD.decode(s).ok()?;
    let mut d = png::Decoder::new(std::io::Cursor::new(bytes));
    d.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut r = d.read_info().ok()?;
    if r.info().width != 64 || ![32, 64].contains(&r.info().height) {
        return None;
    }
    let mut pixels = vec![0; r.output_buffer_size()];
    let info = r.next_frame(&mut pixels).ok()?;
    let channels = match info.color_type {
        png::ColorType::Rgba => 4,
        png::ColorType::Rgb => 3,
        _ => return None,
    };
    let mut f = vec![0u8; 8 * 8 * 4];
    for y in 0..8 {
        for x in 0..8 {
            let p = ((y + 8) * 64 + x + 8) * channels;
            let hat = ((y + 8) * 64 + x + 40) * channels;
            let a = if channels == 4 {
                pixels[hat + 3] as u16
            } else {
                255
            };
            for c in 0..3 {
                f[(y * 8 + x) * 4 + c] =
                    ((pixels[hat + c] as u16 * a + pixels[p + c] as u16 * (255 - a)) / 255) as u8
            }
            f[(y * 8 + x) * 4 + 3] = 255;
        }
    }
    let mut b = Vec::new();
    {
        let mut e = png::Encoder::new(&mut b, 8, 8);
        e.set_color(png::ColorType::Rgba);
        e.set_depth(png::BitDepth::Eight);
        e.write_header().ok()?.write_image_data(&f).ok()?
    }
    Some(format!("data:image/png;base64,{}", STANDARD.encode(b)))
}
fn profile(a: &Value) -> Value {
    json!({"accountProtocol":2,"name":if a["type"]=="local"{json!("OfflinePlayer")}else{a["name"].clone()},"uuid":a["uuid"].as_str().unwrap_or(""),"kind":a["type"],"face":if a["type"]=="local"{None}else{face(a)}})
}
fn account_identity(a:&Value)->Result<Identity,String>{if a["type"]=="unbox"{let(id,token)=auth::unbox_identity(a)?;Ok(Identity{id,token})}else{identity(&key(a))}}
fn key(a: &Value) -> String {
    if a["type"]=="unbox"{return a["accountId"].as_str().unwrap_or("").to_owned()}
    if a["type"] == "microsoft" {
        format!("msa-{}", a["uuid"].as_str().unwrap_or(""))
    } else {
        format!("local-{}", a["uuid"].as_str().unwrap_or(""))
    }
}
fn game(rt: &Runtime) -> Option<std::path::PathBuf> {
    let j = rt.job.lock().unwrap();
    if j["stage"] != "Playing" || j["cleanTest"]==true || j["launchMode"]=="fps" || j["launchMode"]=="own" {
        return None;
    }
    let dir=profile_dir(rt,j["profileId"].as_str()?).ok()?;
    let profile:Value=serde_json::from_slice(&fs::read(dir.join("profile.json")).ok()?).ok()?;
    crate::game_dir(rt,&profile).ok()
}
fn game_status(rt: &Runtime, a: &Value) -> Value { game_status_detail(rt,a).0 }
fn game_status_detail(rt: &Runtime, a: &Value) -> (Value,&'static str) {
    let Some(g)=game(rt) else{return (Value::Null,"not_playing")};
    let Ok(bytes)=fs::read(g.join("unbox-world.json")) else{return (Value::Null,"bridge_missing")};
    let Ok(raw)=serde_json::from_slice::<Value>(&bytes) else{return (Value::Null,"bridge_invalid")};
    if !raw["updated"].as_u64().is_some_and(|n|now().saturating_sub(n)<10000){return (Value::Null,"bridge_stale")}
    if raw["accountName"]!=a["name"] || (a["type"]!="local"&&raw["accountUuid"]!=a["uuid"]){return (Value::Null,"account_mismatch")}
    let world=Some(raw).map(|mut world|{
            if world["room"].is_object(){
                let id=rt.job.lock().unwrap()["profileId"].as_str().unwrap_or("").to_owned();
                if let Ok(dir)=profile_dir(rt,&id){if let Ok(bytes)=fs::read(dir.join("profile.json")){if let Ok(p)=serde_json::from_slice::<Value>(&bytes){world["room"]["channel"]=json!(crate::versions::channel(&p));}}}
            }world
        }).unwrap_or(Value::Null);
    (world,"fresh")
}
// A delayed game heartbeat says nothing about whether the host closed the room.
fn publishable_room(world:&Value,status:&str)->Option<Value>{
    match status {
        "fresh" => Some(world["room"].clone()),
        "not_playing" | "account_mismatch" => Some(Value::Null),
        _ => None,
    }
}
fn write_fps_worlds(rt:&Runtime,view:&Value,a:&Value) {
    let id={
        let job=rt.job.lock().unwrap();
        if job["stage"]!="Playing"||job["launchMode"]!="fps"{return}
        let Some(id)=job["profileId"].as_str() else{return};
        id.to_owned()
    };
    let Ok(profile)=crate::catalog::profile(rt,&id) else{return};
    let Ok(root)=profile_dir(rt,&id) else{return};
    let Ok(dir)=crate::launch_modes::directory(&root,&profile) else{return};
    let worlds:Vec<_>=view["invites"].as_array().into_iter().flatten()
        .filter(|i|i["receiver"]==view["self"]["id"])
        .map(|i|json!({"id":i["id"],"world":i["room"]["name"],"host":i["senderName"],"expires":i["expires"]})).collect();
    let _=atomic(&dir.join("unbox-friend-worlds.json"),json!({"updated":now(),"uuid":a["uuid"].as_str().unwrap_or("").replace('-',""),"worlds":worlds}).to_string().as_bytes());
}
async fn log_mailbox(rt: &Runtime, result: &Value, a: &Value) {
    let (world,bridge)=game_status_detail(rt,a);
    let event=crate::social_diagnostics::mailbox(result,&world,bridge);let encoded=event.to_string();
    let mut state=rt.social.lock().await;
    if state.last_mailbox!=encoded{state.last_mailbox=encoded;drop(state);crate::social_diagnostics::append(&rt.root,event);}
}

fn player_uuids(world: &Value) -> Value {
    world["players"]
        .as_array()
        .map(|players| json!(players))
        .unwrap_or_else(|| json!([]))
}
// Persist only display data, isolated by account. Cached presence is always offline.
fn cached_view(v: &Value) -> Value {
    let mut friends=v["friends"].as_array().cloned().unwrap_or_default();
    for f in &mut friends { f["online"]=json!(false); f["state"]=json!("Offline"); }
    json!({"connected":false,"self":v["self"],"friends":friends,"invites":[],"canInvite":false,"updated":now()})
}
// Mailbox polls must not extend the grace period for a failed friends sync.
fn transient_failure(error: &str) -> bool {
    matches!(error, "Friends service is unreachable. Retrying automatically." |
        "Friends service returned an invalid response" | "Friends service unavailable. Retrying automatically." |
        "Friends service unavailable; retry shortly")
}
fn keep_recent_view(s:&State, account_key:&str, error:&str) -> bool {
    !account_key.is_empty() && account_key==s.account_key && s.view["connected"]==true &&
        transient_failure(error) && s.last_sync.is_some_and(|t|t.elapsed()<Duration::from_secs(60))
}
fn update_game_status(view:&mut Value, world:&Value) {
    view["hosting"]=json!(!world["room"].is_null());
    view["inWorld"]=json!(world["inWorld"]==true);
    view["canInvite"]=json!(view["connected"]==true && world["canInvite"]==true);
    view["gameError"]=world["error"].clone();
    view["joining"]=world["joining"].clone();
}
fn cache_path(rt:&Runtime, account:&Value)->std::path::PathBuf {
    use sha2::{Digest,Sha256};
    rt.root.join("friends-cache").join(format!("{:x}.json",Sha256::digest(key(account).as_bytes())))
}
fn load_cache(rt:&Runtime, account:&Value)->Value {
    fs::read(cache_path(rt,account)).ok().filter(|b|b.len()<2_000_000)
        .and_then(|b|serde_json::from_slice::<Value>(&b).ok()).map(|v|cached_view(&v))
        .unwrap_or_else(||cached_view(&Value::Null))
}
async fn sync(rt: &Runtime) -> Result<Value, String> {
    let io = rt.social.lock().await.io.clone();
    let _guard = io.lock().await;
    sync_inner(rt).await
}
pub(crate) fn local_token(account:&Value)->Result<String,String>{
 if account["type"]!="local"{return Err("Select a local player".into())}
 Ok(account_identity(account)?.token)
}
pub(crate) async fn authenticated_token(rt:&Runtime,selected:&Value)->Result<String,String>{
 let view=sync(rt).await?;
 if view["self"]["kind"]!=selected["type"]||view["self"]["uuid"]!=selected["uuid"]{return Err("Account changed. Try again.".into())}
 Ok(account_identity(selected)?.token)
}
// The friends credential stays on the friends origin. Only the short-lived ticket
// returned here can be used to check and download Beta releases.
pub(crate) async fn beta_ticket(rt:&Runtime,uuid:&str)->Result<Value,String>{
 let selected=account(rt).await?;
 if selected["type"]!="microsoft"||selected["uuid"]!=uuid||selected["needsSignIn"]!=false{
  return Err("Select your authorized Microsoft account.".into())
 }
 let url=endpoint(rt)?;
 let identity=account_identity(&selected)?;
 match request(rt,&url,&identity,"beta-ticket",json!({})).await {
  Err(e) if e=="Sign in to Unbox friends again"=>{
   authenticated_token(rt,&selected).await?;
   request(rt,&url,&identity,"beta-ticket",json!({})).await
  }
  result=>result,
 }
}
// The shipped game jars call all non-Microsoft private-world players "local".
fn game_social_view(mut view:Value)->Vec<u8>{
 // Derive UI eligibility before converting Unbox to the legacy private-world kind.
 view["assetAccount"]=json!(view["connected"]==true && matches!(view["self"]["kind"].as_str(),Some("microsoft"|"unbox")));
 if view["self"]["kind"]=="unbox"{view["self"]["kind"]=json!("local");}
 if let Some(friends)=view["friends"].as_array_mut(){for f in friends{if f["kind"]=="unbox"{f["kind"]=json!("local");}}}
 serde_json::to_vec(&view).unwrap()
}
// A failed room update must not discard a successful presence or mailbox response.
// Only acknowledge successful writes, so the next poll retries a missed update.
async fn publish_room_change(rt:&Runtime,a:&Value,i:&Identity,room:&Option<Value>)->Result<Option<String>,String>{
    let Some(value)=room else{return Ok(None)};
    let encoded=value.to_string();
    {
        let state=rt.social.lock().await;
        if state.last_room==encoded && state.account_key==key(a){return Ok(None)}
    }
    match request(rt,&endpoint(rt)?,i,"room",json!({"room":value})).await {
        Ok(_)=>Ok(Some(encoded)),
        Err(e) if transient_failure(&e)=>Ok(None),
        Err(e)=>Err(e),
    }
}
async fn sync_inner(rt: &Runtime) -> Result<Value, String> {
    let url = endpoint(rt)?;
    let a = account(rt).await?;
    let i = account_identity(&a)?;
    let mut b = profile(&a);
    let (world, room_status) = game_status_detail(rt, &a);
    b["state"] = json!(if !world["room"].is_null() {
        "Hosting"
    } else if game(rt).is_some() {
        "Playing"
    } else {
        "Launcher"
    });
    b["players"] = player_uuids(&world);
    let result = request(rt, &url, &i, "sync", b.clone()).await;
    let mut result = match result {
        Ok(v) => v,
        Err(e) if e == "Sign in to Unbox friends again" && a["type"]!="unbox" => {
            if a["type"] == "microsoft" {
                let c = request(rt, &url, &i, "challenge", json!({"id":i.id})).await?;
                let challenge=c["challenge"].as_str().ok_or("Invalid verification challenge")?;
                if c["verification"]=="player-certificate-v2"{
                    b["proof"]=auth::social_player_proof(rt,challenge,&i.id,&i.token).await?;
                }else{auth::prove_social(rt,challenge).await?;}
            }
            b["id"] = json!(i.id);
            request(rt, &url, &i, "register", b.clone()).await?;
            request(rt, &url, &i, "sync", b).await?
        }
        Err(e) => return Err(e),
    };

    log_mailbox(rt,&result,&a).await;
    result["connected"] = json!(true);
    result["updated"] = json!(now());
    update_game_status(&mut result,&world);
    if key(&account(rt).await?) != key(&a) {
        return Err("Account changed. Reconnecting friends…".into());
    }
    let room = publishable_room(&world, room_status);
    let published = publish_room_change(rt,&a,&i,&room).await?;
    if key(&account(rt).await?) != key(&a) {
        return Err("Account changed. Reconnecting friends…".into());
    }
    let mut state = rt.social.lock().await;
    if state.account_key != key(&a) { state.seen_invites.clear();state.route_sent.clear();state.claimed_invite.clear(); }
    merge_seen(&mut state, &world);
    result["seenInvites"] = json!(state.seen_invites);
    if let Some(value) = published { state.last_room = value; }
    state.last_sync=Some(std::time::Instant::now());
    state.account_key = key(&a);
    state.view = result.clone();
    drop(state);
    write_fps_worlds(rt,&result,&a);
    let path=cache_path(rt,&a);
    if fs::create_dir_all(path.parent().unwrap()).is_ok(){let _=atomic(&path,&serde_json::to_vec(&cached_view(&result)).unwrap());}
    if let Some(g) = game(rt) {
        let game_view = if world.is_null() {
            json!({"connected":false,"friends":[],"invites":[],"updated":now()})
        } else {
            result.clone()
        };
        atomic(
            &g.join("unbox-social-view.json"),
            &game_social_view(game_view),
        )?
    }
    Ok(result)
}
// Each manual resend has its own read state. The join/transport ID stays stable.
fn notice_key(invite:&Value)->Option<String>{
    let id=invite["id"].as_str()?;
    Some(match invite["room"]["renotifyAt"].as_u64(){
        Some(at) if at>0=>format!("{id}:{at}"),
        _=>id.to_owned(),
    })
}
// Notification read state is shared by launcher and game. It never revokes a join grant.
fn merge_seen(state: &mut State, world: &Value) {
    if let Some(ids)=world["seenInvites"].as_array() {
        state.seen_invites.extend(ids.iter().filter_map(Value::as_str).filter(|s|s.len()<=80).map(str::to_owned));
    }
    if state.seen_invites.len()>512 {
        let live:std::collections::BTreeSet<String>=state.view["invites"].as_array().into_iter().flatten().filter_map(notice_key).collect();
        state.seen_invites.retain(|id|live.contains(id));
    }
}
async fn mark_seen(rt:&Runtime,id:&str) {
    let mut state=rt.social.lock().await;
    if let Some(key)=state.view["invites"].as_array().into_iter().flatten().find(|i|i["id"]==id).and_then(notice_key){
        state.seen_invites.insert(key);
    }
    state.view["seenInvites"]=json!(state.seen_invites);
}
// Read only the invitation mailbox at 2s intervals; assets and presence stay on the 20s sync.
async fn poll_invites(rt:&Runtime)->Result<(),String> {
    let io=rt.social.lock().await.io.clone();let _guard=io.lock().await;
    let a=account(rt).await?;let identity=account_identity(&a)?;
    {let s=rt.social.lock().await;if s.account_key!=key(&a)||s.view["connected"]!=true{return Ok(())}}
    let world=game_status(rt,&a);
    let joining=world["joiningInvite"].as_str().unwrap_or("");
    let claim={
        let mut s=rt.social.lock().await;
        if world["joining"]==false{s.claimed_invite.clear();}
        !joining.is_empty() && (joining!=s.claimed_invite || now().saturating_sub(s.claimed_at)>=120000) && s.view["inviteClaims"]==true
    };
    if claim && request(rt,&endpoint(rt)?,&identity,"invites/claim",json!({"id":joining})).await.is_ok(){
        let mut s=rt.social.lock().await;s.claimed_invite=joining.to_owned();s.claimed_at=now();
    }
    if let Some(signals)=world["routeSignals"].as_array() {
        for signal in signals.iter().take(16) {
            let id=signal["id"].as_str().unwrap_or("");
            let encoded=signal.to_string();
            if id.len()!=36 || encoded.len()>4096 {continue}
            if rt.social.lock().await.route_sent.get(id)==Some(&encoded) {continue}
            if request(rt, &endpoint(rt)?,&identity,"invites/transport",signal.clone()).await.is_ok() {
                let mut state=rt.social.lock().await;
                if state.route_sent.len()>128 {state.route_sent.clear();}
                state.route_sent.insert(id.into(),encoded);
            }
        }
    }
    let result=request(rt, &endpoint(rt)?,&identity,"invites",json!({})).await?;
    log_mailbox(rt,&result,&a).await;
    if key(&account(rt).await?)!=key(&a){return Ok(())}
    let (world,room_status)=game_status_detail(rt,&a);
    let room=publishable_room(&world,room_status);
    let published=publish_room_change(rt,&a,&identity,&room).await?;
    if let Some(live_room)=room.as_ref().filter(|r|r.is_object()){
        let me={rt.social.lock().await.view["self"]["id"].clone()};
        for invite in result["invites"].as_array().into_iter().flatten(){
            let peer=invite["receiver"].as_str().unwrap_or("");
            let cap=invite["room"]["grantUntil"].as_u64().unwrap_or(0);
            let until=world["grantExpirations"][peer].as_u64().unwrap_or(0);
            if !peer.is_empty() && invite["sender"]==me && invite["room"]["id"]==live_room["id"]
                && world["grants"][peer].is_string() && invite["join_secret"]==world["grants"][peer]
                && cap>0 && until>cap.saturating_add(120000)
                && invite["expires"].as_u64().unwrap_or(0)>now()+30000 {
                let _=request(rt,&endpoint(rt)?,&identity,"invites/send",json!({
                    "id":peer,"room":live_room,"joinSecret":world["grants"][peer],"grantExpires":until
                })).await;
            }
        }
    }
    let mut s=rt.social.lock().await;
    if s.account_key!=key(&a){return Ok(())}
    if let Some(value)=published{s.last_room=value;}
    s.view["invites"]=result["invites"].clone();s.view["transport"]=result["transport"].clone();
    merge_seen(&mut s,&world);s.view["seenInvites"]=json!(s.seen_invites);
    update_game_status(&mut s.view,&world);s.view["updated"]=json!(now());
    let view=s.view.clone();drop(s);
    write_fps_worlds(rt,&view,&a);
    if let Some(g)=game(rt){if !world.is_null(){atomic(&g.join("unbox-social-view.json"),&game_social_view(view))?;}}
    Ok(())
}
async fn assets_inner(rt: &Runtime, account_id: &str, op: &str, value: &str) -> Result<Value, String> {
    let io = rt.social.lock().await.io.clone();
    let _io = io.lock().await;
    let initial = account(rt).await?;
    if initial["accountId"] != account_id || initial["needsSignIn"] == true || initial["cloudSessionExpired"] == true || !matches!(initial["type"].as_str(),Some("microsoft"|"unbox")) {
        return Err("Sign in with an Unbox account or a Microsoft account that owns Minecraft Java to use assets".into());
    }
    sync_inner(rt).await?;
    // Pin the selected account while spending a one-time code. Account switches use this lock too.
    let _auth = rt.auth.lock().await;
    let a = auth::restore_account(rt, &Value::Null)?;
    if a["accountId"] != account_id || a["needsSignIn"] == true || a["cloudSessionExpired"] == true || !matches!(a["type"].as_str(),Some("microsoft"|"unbox")) {
        return Err("Account changed. Please try again.".into());
    }
    let (path, body) = match op {
        "list" => ("assets", json!({})),
        "redeem" if value.len() <= 100 => ("assets/redeem", json!({"code":value})),
        "equip-logo" => ("assets/equip", json!({"slot":"logo","item":if value.is_empty(){Value::Null}else{json!(value)}})),
        _ => return Err("Unknown asset action".into()),
    };
    let result = request(rt, &endpoint(rt)?, &account_identity(&a)?, path, body).await?;
    let mut state = rt.social.lock().await;
    if state.account_key == key(&a) { state.view["assets"] = result.clone(); }
    Ok(result)
}
#[tauri::command]
pub async fn asset_action(rt: tauri::State<'_, Runtime>, account_id: String, op: String, value: String) -> Result<Value, String> {
    let result = assets_inner(&rt, &account_id, &op, &value).await?;
    if op == "equip-logo" { let _ = sync(&rt).await; }
    Ok(result)
}
async fn action(rt: &Runtime, op: &str, id: &str) -> Result<Value, String> {
    if op == "redeem" || op == "equip-logo" {
        let a = account(rt).await?;
        if game_status(rt, &a).is_null() { return Err("Game account changed".into()); }
        let result = assets_inner(rt, a["accountId"].as_str().unwrap_or(""), op, id).await?;
        let _ = sync(rt).await;
        return Ok(result);
    }

    let io = rt.social.lock().await.io.clone();
    let _guard = io.lock().await;
    let url = endpoint(rt)?;
    let a = account(rt).await?;
    let i = account_identity(&a)?;
    let (path, b) = match op {
        "request" => (
            "friends/request",
            json!({"code":id.trim().replace(' ',"").to_uppercase()}),
        ),
        "accept" => ("friends/accept", json!({"id":id})),
        "remove" => ("friends/remove", json!({"id":id})),
        "relay" => ("invites/relay", json!({"id":id})),
        "dismiss" => ("invites/dismiss", json!({"id":id})),
        "send" => {
            let world = game_status(rt, &a);
            if world["room"].is_null() {
                return Err("Open a singleplayer world before inviting friends".into());
            }
            ("invites/send", json!({"id":id,"renotify":true,"room":world["room"],"joinSecret":world["grants"][id],"grantExpires":world["grantExpirations"][id]}))
        }
        _ => return Err("Unknown friend action".into()),
    };
    request(rt, &url, &i, path, b).await?;
    sync_inner(rt).await
}
fn public_view(mut v:Value)->Value{if let Some(invites)=v["invites"].as_array_mut(){for i in invites{if let Some(o)=i.as_object_mut(){o.remove("join_secret");if let Some(room)=o.get_mut("room").and_then(Value::as_object_mut){room.remove("transport");}}}}v}
#[tauri::command]
pub async fn social_status(rt: tauri::State<'_, Runtime>) -> Result<Value, String> {
    if configured_origin().is_none() {
        let mut offline = cached_view(&Value::Null);
        offline["error"] = json!(UNCONFIGURED);
        return Ok(offline);
    }
    let a = account(&rt).await.ok();
    let mut s = rt.social.lock().await;
    let account_key=a.as_ref().map(key).unwrap_or_default();
    if s.account_key!=account_key||s.view.is_null(){
        s.view=a.as_ref().map(|a|load_cache(&rt,a)).unwrap_or_else(||cached_view(&Value::Null));
        s.account_key=account_key;s.last_sync=None;s.last_room.clear();s.seen_invites.clear();s.route_sent.clear();
        if a.is_none(){s.view["error"]=json!("Choose an account to use friends");}
    }
    let mut view=s.view.clone();
    drop(s);
    // The launcher's one-second status poll need not wait for an HTTP round trip.
    if let Some(a)=a {update_game_status(&mut view,&game_status(&rt,&a));}
    Ok(public_view(view))
}
pub(crate) async fn claim_for_launch(rt:&Runtime, account:&Value, id:&str)->Result<Value,String>{
    let mut view=rt.social.lock().await.view.clone();
    if view["inviteClaims"]==true {
        let lease=request(rt,&endpoint(rt)?,&account_identity(account)?,"invites/claim",json!({"id":id})).await?;
        if let Some(invite)=view["invites"].as_array_mut().and_then(|rows|rows.iter_mut().find(|i|i["id"]==id)){invite["expires"]=lease["expires"].clone();}
    }
    Ok(view)
}
#[tauri::command]
pub async fn social_action(
    rt: tauri::State<'_, Runtime>,
    app: tauri::AppHandle,
    op: String,
    id: String,
) -> Result<Value, String> {
    if op=="hide" {mark_seen(&rt,&id).await;return Ok(public_view(rt.social.lock().await.view.clone()));}
    if op=="join" && rt.job.lock().unwrap()["busy"]!=true {
        sync(&rt).await?;
        let _guard=rt.auth.lock().await;
        let a=auth::restore_account(&rt,&Value::Null)?;
        let uuid=a["uuid"].as_str().filter(|s|!s.is_empty()).ok_or("Sign in before joining")?;
        let view=claim_for_launch(&rt,&a,&id).await?;
        let profile={let mut job=rt.job.lock().unwrap();if job["busy"]==true{return Err("A game started while preparing this invitation. Please try Join again.".into())}
            let profile=crate::sharing::invite_profile(&rt,&view,&id,uuid)?;
            *job=json!({"busy":true,"stage":"Preparing friend’s world","profileId":profile["id"]});profile};
        let settings:Value=fs::read(rt.root.join("state.json")).ok().and_then(|b|serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
        crate::run_profile(rt.inner().clone(),app,profile,"Player".into(),settings["settings"]["memory"].as_u64().unwrap_or(4096)as u32,false);
        mark_seen(&rt,&id).await;
        let mut result=public_view(view);result["seenInvites"]=json!(rt.social.lock().await.seen_invites);return Ok(result);
    }
    if op == "invite" || op == "join" {
        if rt.job.lock().unwrap()["launchMode"]=="fps" {
            return Err(if op=="join" {"In Minecraft, open Multiplayer → Friend worlds and select the invitation."} else {"Open the world in Client Mods to invite friends."}.into());
        }
        let g = game(&rt).ok_or(if op=="invite" {"Launch Client Mods and open a singleplayer world first."} else {"Wait for the game to finish preparing"})?;
        let a = account(&rt).await?;
        let world = game_status(&rt, &a);
        if world.is_null() {
            return Err("The running game is not connected to this launcher account".into());
        }
        if op == "join" && world["joining"] == true { return Ok(public_view(rt.social.lock().await.view.clone())); }
        let state=rt.social.lock().await;
        if state.account_key!=key(&a) || state.view["connected"]!=true {return Err("Reconnect to friends and try again.".into())}
        let view=state.view.clone();
        drop(state);
        if op=="invite" && world["inWorld"]!=true{return Err("Open a singleplayer world first.".into())}
        let collection = if op == "invite" { "friends" } else { "invites" };
        if !view[collection]
            .as_array()
            .is_some_and(|v| v.iter().any(|p| p["id"] == id && (op!="invite" || p["accepted"]==1)))
        {
            return Err("Friend or invitation not found".into());
        }
        atomic(
            &g.join("unbox-social-action.json"),
            &serde_json::to_vec(
                &json!({"requestId":uuid::Uuid::new_v4(),"op":op,"id":id,"at":now()}),
            )
            .unwrap(),
        )?;
        if op=="join" {mark_seen(&rt,&id).await;}
        return Ok(public_view(rt.social.lock().await.view.clone()));
    }
    action(&rt, &op, &id).await.map(public_view)
}
pub fn start(rt: Runtime) {
    if configured_origin().is_none() { return; }
    tauri::async_runtime::spawn(async move {
        let mut ticks = 20;
        let mut fast_poll = true;
        loop {
            tokio::time::sleep(Duration::from_secs(1)).await;
            if crate::unpvp::clean_active(&rt){continue;}
            ticks += 1;
            if !fast_poll && rt.social.lock().await.view["invitePolling"]==true {fast_poll=true;}
            if let Some(g) = game(&rt) {
                if let Ok(b) = fs::read(g.join("unbox-social-command.json")) {
                    if b.len() < 16384 {
                        if let Ok(c) = serde_json::from_slice::<Value>(&b) {
                            let id = c["requestId"].as_str().unwrap_or("");
                            let mut state = rt.social.lock().await;
                            let fresh = c["at"]
                                .as_u64()
                                .is_some_and(|n| now().saturating_sub(n) < 15000)
                                && !id.is_empty()
                                && id != state.last_command;
                            if fresh {
                                state.last_command = id.into();
                            }
                            drop(state);
                            if fresh {
                                if c["op"] == "redeem" { let _ = fs::remove_file(g.join("unbox-social-command.json")); }
                                let active = account(&rt)
                                    .await
                                    .ok()
                                    .is_some_and(|a| !game_status(&rt, &a).is_null());
                                let result = if !active {
                                    Err("Game account changed".into())
                                } else {
                                    action(
                                        &rt,
                                        c["op"].as_str().unwrap_or(""),
                                        c["id"].as_str().unwrap_or(""),
                                    )
                                    .await
                                };
                                let ack = json!({"requestId":id,"ok":result.is_ok(),"error":result.err(),"at":now()});
                                let _ = atomic(
                                    &g.join("unbox-social-ack.json"),
                                    &serde_json::to_vec(&ack).unwrap(),
                                );
                                ticks = 0;
                            }
                        }
                    }
                }
            }
            if ticks % 2 == 0 && ticks < 20 && fast_poll {
                if let Err(e)=poll_invites(&rt).await {
                    // Older services remain usable; a full sync advertises support on upgrade.
                    if e=="Not found" {fast_poll=false;}
                }
            }
            if ticks >= 20 {
                ticks = 0;
                if let Err(e) = sync(&rt).await {
                    let current = account(&rt).await.ok();
                    let mut s = rt.social.lock().await;
                    let account_key=current.as_ref().map(key).unwrap_or_default();
                    if transient_failure(&e) { ticks=16; }
                    if keep_recent_view(&s,&account_key,&e) {continue}
                    s.last_sync=None;
                    s.view=if account_key==s.account_key {cached_view(&s.view)}else{current.as_ref().map(|a|load_cache(&rt,a)).unwrap_or_else(||cached_view(&Value::Null))};
                    s.account_key=account_key;
                    s.view["error"]=json!(e);
                    if let Some(g) = game(&rt) {
                        let _ = atomic(
                            &g.join("unbox-social-view.json"),
                            &game_social_view(s.view.clone()),
                        );
                    }
                }
            }
        }
    });
}

#[cfg(test)] mod cache_tests {
 use super::*;
 #[test] fn a_single_network_failure_does_not_clear_friends_or_invites(){
  let mut s=State::default();s.account_key="host".into();s.last_sync=Some(std::time::Instant::now());
  s.view=json!({"connected":true,"friends":[{"online":true}],"invites":[{"id":"one"}]});
  let error="Friends service is unreachable. Retrying automatically.";
  assert!(keep_recent_view(&s,"host",error));
  assert!(!keep_recent_view(&s,"other",error));
  assert!(!keep_recent_view(&s,"host","Sign in to Unbox friends again"));
  assert!(!keep_recent_view(&s,"host","This platform account is suspended"));
  s.last_sync=Some(std::time::Instant::now()-Duration::from_secs(65));s.view["updated"]=json!(now());
  assert!(!keep_recent_view(&s,"host",error));
 }
 #[test] fn game_state_updates_without_waiting_for_presence_sync(){
  let mut v=json!({"connected":true});
  let world=json!({"inWorld":true,"canInvite":true});
  update_game_status(&mut v,&world);assert_eq!(v["canInvite"],true);
  update_game_status(&mut v,&Value::Null);assert_eq!(v["canInvite"],false);
  v["connected"]=json!(false);update_game_status(&mut v,&world);assert_eq!(v["canInvite"],false);
 }
 #[test] fn manual_resend_keeps_the_join_id_and_reopens_only_the_new_notice(){
  let mut i=json!({"id":"one","room":{}});
  assert_eq!(notice_key(&i).as_deref(),Some("one"));
  i["room"]["renotifyAt"]=json!(12345);
  assert_eq!(notice_key(&i).as_deref(),Some("one:12345"));assert_eq!(i["id"],"one");
  i["room"]["renotifyAt"]=json!(0);assert_eq!(notice_key(&i).as_deref(),Some("one"));
 }
 #[test] fn game_assets_keep_authenticated_unbox_distinct_from_local_players(){
  for (kind,connected,allowed) in [("unbox",true,true),("microsoft",true,true),("local",true,false),("unbox",false,false),("microsoft",false,false)]{
   let bytes=game_social_view(json!({"self":{"kind":kind},"connected":connected}));
   let view:Value=serde_json::from_slice(&bytes).unwrap();
   assert_eq!(view["assetAccount"],allowed);
   assert_eq!(view["self"]["kind"],if kind=="unbox"{"local"}else{kind});
  }
 }
 #[test] fn cached_friends_include_offline_and_strip_invitation_credentials(){
  let v=cached_view(&json!({"self":{"id":"a","code":"123"},"friends":[{"id":"b","online":true,"accepted":1}],"invites":[{"join_secret":"secret"}],"canInvite":true,"connected":true}));
  assert_eq!(v["friends"][0]["id"],"b");assert_eq!(v["friends"][0]["online"],false);
  assert_eq!(v["connected"],false);assert_eq!(v["canInvite"],false);assert_eq!(v["invites"],json!([]));assert!(!v.to_string().contains("secret"));
 }
 #[test] fn game_read_notifications_merge_without_deleting_invites_or_exposing_grants(){
  let mut s=State::default();s.view=json!({"invites":[{"id":"one","join_secret":"private","room":{"name":"World","transport":{"host":{"candidates":[{"host":"1.1.1.1"}]}}}}]});s.seen_invites.insert("launcher".into());
  merge_seen(&mut s,&json!({"seenInvites":["one","one"]}));
  assert!(s.seen_invites.contains("launcher"));assert!(s.seen_invites.contains("one"));assert_eq!(s.seen_invites.len(),2);
  let public=public_view(s.view);assert_eq!(public["invites"][0]["id"],"one");assert!(public["invites"][0]["join_secret"].is_null());assert!(public["invites"][0]["room"]["transport"].is_null());assert_eq!(public["invites"][0]["room"]["name"],"World");
 }
 #[test] fn transient_host_bridge_reads_never_close_a_room(){
  for reason in ["bridge_missing","bridge_invalid","bridge_stale"]{assert_eq!(publishable_room(&Value::Null,reason),None);}
  assert_eq!(publishable_room(&json!({"inWorld":false}),"fresh"),Some(Value::Null));
  assert_eq!(publishable_room(&Value::Null,"not_playing"),Some(Value::Null));
  let room=json!({"id":"a","relay":"local.e4mc.link"});
  assert_eq!(publishable_room(&json!({"room":room}),"fresh"),Some(room));
 }
 #[test] fn old_game_bridge_without_player_list_syncs_an_empty_batch(){
  assert_eq!(player_uuids(&Value::Null),json!([]));
  assert_eq!(player_uuids(&json!({})),json!([]));
  assert_eq!(player_uuids(&json!({"players":null})),json!([]));
  assert_eq!(player_uuids(&json!({"players":"old-client"})),json!([]));
  assert_eq!(player_uuids(&json!({"players":["abc"]})),json!(["abc"]));
 }
}

/// Held only in launcher memory for the account that started this game.
pub(crate) struct FeedbackAccount { identity: Identity }
fn feedback_key(uuid:&str,microsoft:bool)->String{key(&json!({"type":if microsoft{"microsoft"}else{"local"},"uuid":uuid}))}
pub(crate) fn feedback_account(uuid: &str, microsoft: bool) -> Result<FeedbackAccount,String> {
    Ok(FeedbackAccount { identity: identity(&feedback_key(uuid,microsoft))? })
}
pub(crate) async fn send_feedback(rt:&Runtime, account:&FeedbackAccount, report:Value)->Result<(),String>{
    request(rt, &endpoint(rt)?,&account.identity,"connection-feedback",report).await.map(|_|())
}
#[cfg(test)]mod feedback_tests{
 use super::*;
 #[test]fn feedback_reuses_registered_identity_namespace(){
  assert_eq!(feedback_key("001122",true),"msa-001122");
  assert_eq!(feedback_key("001122",false),"local-001122");
 }
}

#[cfg(test)] mod signaling_request_tests {
 use super::*;
 use std::io::{Read,Write};
 #[tokio::test] async fn signaling_logs_http_rejections_invalid_responses_and_connection_errors(){
  let root=std::env::temp_dir().join(format!("unbox-signaling-request-{}",uuid::Uuid::new_v4()));
  let rt=Runtime{root:root.clone(),resources:root.clone(),job:Default::default(),auth:Default::default(),social:Default::default()};
  let identity=Identity{id:uuid::Uuid::new_v4().to_string(),token:"PRIVATE_BEARER".into()};
  let body=json!({"id":uuid::Uuid::new_v4().to_string(),"attempt":uuid::Uuid::new_v4().to_string(),"side":"host","offer":{"candidates":[{"kind":"udp","host":"203.0.113.42","port":45678}]},"joinSecret":"PRIVATE_SECRET"});
  for (status,response,expected) in [(200,r#"{"ok":true}"#,""),(404,r#"{"error":"Invitation expired"}"#,"invitation_expired"),(409,r#"{"error":"Connection attempt expired"}"#,"attempt_expired"),(400,r#"{"error":"Invalid transport IPv6"}"#,"invalid_address"),(502,"<html>PRIVATE_SERVER_BODY</html>","invalid_response")] {
   let listener=std::net::TcpListener::bind("127.0.0.1:0").unwrap();let address=listener.local_addr().unwrap();
   let server=std::thread::spawn(move||{let (mut stream,_)=listener.accept().unwrap();stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();let mut bytes=Vec::new();let mut b=[0u8;1];while !bytes.ends_with(b"\r\n\r\n"){stream.read_exact(&mut b).unwrap();bytes.push(b[0]);}
    let headers=String::from_utf8(bytes).unwrap();let size=headers.lines().find_map(|l|l.to_lowercase().strip_prefix("content-length: ").and_then(|n|n.parse::<usize>().ok())).unwrap_or(0);let mut payload=vec![0;size];stream.read_exact(&mut payload).unwrap();
    write!(stream,"HTTP/1.1 {status} Result\r\nContent-Length: {}\r\nContent-Type: application/json\r\nCF-Ray: abc123-test\r\nConnection: close\r\n\r\n{response}",response.len()).unwrap();});
   let result=request(&rt,&format!("http://{address}"),&identity,"invites/transport",body.clone()).await;server.join().unwrap();assert_eq!(result.is_ok(),status==200);
   let log=fs::read_to_string(root.join("logs/unbox-signaling.jsonl")).unwrap();let event:Value=serde_json::from_str(log.lines().last().unwrap()).unwrap();
   assert_eq!(event["httpStatus"],status);assert_eq!(event["edgeRequest"],"abc123-test");if !expected.is_empty(){assert_eq!(event["failure"],expected);}
   for secret in ["PRIVATE_BEARER","PRIVATE_SECRET","PRIVATE_SERVER_BODY","203.0.113.42","45678"]{assert!(!log.contains(secret));}
  }
  let listener=std::net::TcpListener::bind("127.0.0.1:0").unwrap();let address=listener.local_addr().unwrap();drop(listener);
  assert!(request(&rt,&format!("http://{address}"),&identity,"invites/transport",body).await.is_err());
  let log=fs::read_to_string(root.join("logs/unbox-signaling.jsonl")).unwrap();let event:Value=serde_json::from_str(log.lines().last().unwrap()).unwrap();assert_eq!(event["failure"],"connect");
  fs::remove_dir_all(root).unwrap();
 }
}

pub(crate) async fn wardrobe_request(rt:&Runtime,id:&str,path:&str,body:Value)->Result<Value,String>{
    let selected=account(rt).await?;
    if selected["accountId"]!=id || !matches!(selected["type"].as_str(),Some("microsoft"|"unbox")){
        return Err("Choose a signed-in Minecraft or Unbox account".into())
    }
    let identity=account_identity(&selected)?;
    let url=endpoint(rt)?;
    match request(rt,&url,&identity,path,body.clone()).await {
        Err(e) if e=="Sign in to Unbox friends again" && selected["type"]=="microsoft"=>{
            authenticated_token(rt,&selected).await?;
            request(rt,&url,&identity,path,body).await
        }
        result=>result,
    }
}

/// Reuse the authenticated friends identity; tokens never cross IPC.
pub(crate) async fn collaboration_request(rt:&Runtime,path:&str,body:Value)->Result<Value,String>{
 let a=account(rt).await?;let key_before=key(&a);let value=request(rt,&endpoint(rt)?,&account_identity(&a)?,path,body).await?;
 if key(&account(rt).await?)!=key_before{return Err("Account changed; retry".into())}Ok(value)
}

pub(crate) fn collaboration_scope_for(account:&Value)->String {
 use sha2::{Sha256,Digest};format!("{:x}",Sha256::digest(key(account).as_bytes()))
}
pub(crate) async fn collaboration_scope(rt:&Runtime)->Result<String,String>{Ok(collaboration_scope_for(&account(rt).await?))}

pub(crate) async fn collaboration_blob(rt:&Runtime,hash:&str,upload:Option<&std::path::Path>,destination:Option<&std::path::Path>)->Result<(),String>{
 use tokio::io::{AsyncReadExt,AsyncWriteExt};
 if hash.len()!=128||!hash.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Invalid shared mod hash".into())}
 let a=account(rt).await?;let identity=account_identity(&a)?;let client=reqwest::Client::builder().timeout(Duration::from_secs(180)).redirect(reqwest::redirect::Policy::none()).build().map_err(|e|e.to_string())?;let url=format!("{}/v1/profile-blobs/{hash}",endpoint(rt)?);
 let response=if let Some(path)=upload{let file=tokio::fs::File::open(path).await.map_err(|e|e.to_string())?;let size=file.metadata().await.map_err(|e|e.to_string())?.len();if size>64*1024*1024{return Err("Mod exceeds the 64 MB sharing limit".into())}
 let stream=futures_util::stream::try_unfold(file,|mut file|async move{let mut bytes=vec![0;65536];let n=file.read(&mut bytes).await?;bytes.truncate(n);Ok::<_,std::io::Error>(if n==0{None}else{Some((bytes,file))})});client.put(url).bearer_auth(&identity.token).header("Content-Length",size).body(reqwest::Body::wrap_stream(stream)).send().await
 }else{client.get(url).bearer_auth(&identity.token).send().await}.map_err(|e|format!("Shared mod transfer: {e}"))?;
 if !response.status().is_success(){let v:Value=response.json().await.unwrap_or(json!({}));return Err(v["error"].as_str().unwrap_or("Shared mod transfer failed").to_owned())}
 if let Some(path)=destination{if let Some(parent)=path.parent(){tokio::fs::create_dir_all(parent).await.map_err(|e|e.to_string())?;}let temp=path.with_extension("part");let result=async{let mut file=tokio::fs::File::create(&temp).await.map_err(|e|e.to_string())?;let mut stream=response.bytes_stream();let mut size=0;use futures_util::StreamExt;while let Some(bytes)=stream.next().await{let bytes=bytes.map_err(|e|e.to_string())?;size+=bytes.len();if size>64*1024*1024{return Err("Shared mod is too large".to_string())}file.write_all(&bytes).await.map_err(|e|e.to_string())?;}file.flush().await.map_err(|e|e.to_string())?;drop(file);if crate::catalog::hash(&temp)?!=hash{return Err("Shared mod checksum failed".into())}tokio::fs::rename(&temp,path).await.map_err(|e|e.to_string())?;Ok(())}.await;if result.is_err(){let _=tokio::fs::remove_file(temp).await;}result?;}
 if key(&account(rt).await?)!=key(&a){return Err("Account changed; retry".into())}Ok(())
}
