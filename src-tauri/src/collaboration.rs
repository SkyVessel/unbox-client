use crate::{Runtime,atomic,profile_dir};
use serde_json::{Value,json};
use std::{fs,path::Path,sync::OnceLock};
fn lock()->&'static tokio::sync::Mutex<()>{static L:OnceLock<tokio::sync::Mutex<()>>=OnceLock::new();L.get_or_init(||tokio::sync::Mutex::new(()))}
fn read(p:&Path)->Value{fs::read(p).ok().and_then(|b|serde_json::from_slice(&b).ok()).unwrap_or(json!({}))}
fn snapshot(rt:&Runtime,id:&str)->Result<Value,String>{
 let p=crate::catalog::writable(rt,id)?;
 if crate::game_catalog::own_profile(&p){return Err("Custom Fabric profiles are local to this device".into())}
 let dir=profile_dir(rt,id)?;let mods=dir.join("mods");let index=crate::catalog::index(&mods);let managed=crate::managed_mod_names(&dir);let mut entries=vec![];let mut external=vec![];
 if let Ok(list)=fs::read_dir(&mods){for f in list{let f=f.map_err(|e|e.to_string())?;let name=f.file_name().to_string_lossy().to_string();if !name.ends_with(".jar")||managed.contains(&name){continue}if f.file_type().map_err(|e|e.to_string())?.is_symlink(){return Err("Symbolic links cannot be shared as mods".into())}let e=&index[&name];let digest=crate::catalog::hash(&f.path())?;if !e["projectId"].is_string()||!e["versionId"].is_string()||digest!=e["sha512"].as_str().unwrap_or(""){crate::catalog::filename(&json!({"filename":name}),"Mods")?;crate::content::metadata(&f.path(),"Mods")?;let size=f.metadata().map_err(|e|e.to_string())?.len();if size>64*1024*1024{return Err(format!("{name} exceeds the 64 MB sharing limit"))}external.push(json!({"name":name,"sha512":digest,"size":size,"source":"unverified"}));continue}entries.push(json!({"projectId":e["projectId"],"versionId":e["versionId"]}));}}
 entries.sort_by_key(|e|e["projectId"].as_str().unwrap_or("").to_owned());entries.dedup_by(|a,b|a["projectId"]==b["projectId"]);
 let mut value=json!({"name":p["name"],"icon":p["icon"],"version":p["version"],"loader":p["loader"],"channel":crate::versions::channel(&p),"mods":entries});if p["fabricApi"]["id"].is_string(){value["fabricApiVersion"]=p["fabricApi"]["id"].clone();}if !external.is_empty(){external.sort_by_key(|e|e["sha512"].as_str().unwrap_or("").to_owned());value["external"]=json!(external);}Ok(value)
}
pub(crate) fn merge_saved_profiles(rt:&Runtime,state:&mut Value){
 let scope=crate::social::collaboration_scope_for(&state["account"]);let bindings=read(&rt.root.join(format!("collaboration-{scope}.json")));
 if let (Some(bindings),Some(profiles))=(bindings.as_object(),state["profiles"].as_array_mut()){for id in bindings.keys(){if let Ok(dir)=profile_dir(rt,id){let profile=read(&dir.join("profile.json"));if profile["id"]==*id{if let Some(p)=profiles.iter_mut().find(|p|p["id"]==*id){*p=profile}else{profiles.push(profile)}}}}}
}
fn approvals_path(rt:&Runtime,scope:&str)->std::path::PathBuf{rt.root.join(format!("collaboration-approvals-{scope}.json"))}
pub(crate) fn pending(rt:&Runtime,scope:&str,value:&Value)->Vec<Value>{let approved=read(&approvals_path(rt,scope));value["external"].as_array().cloned().unwrap_or_default().into_iter().filter(|f|approved[f["sha512"].as_str().unwrap_or("")]!=true).collect()}
pub(crate) async fn prepare_snapshot(rt:&Runtime,scope:&str,id:&str)->Result<Value,String>{prepare_files(rt,scope,id,None).await}
async fn prepare_files(rt:&Runtime,scope:&str,id:&str,only:Option<&str>)->Result<Value,String>{
 if rt.job.lock().unwrap()["busy"]==true{return Err("Close Minecraft before sharing profile changes".into())}
 let initial=snapshot(rt,id)?;if only.is_none()&&initial["mods"].as_array().map_or(0,Vec::len)+initial["external"].as_array().map_or(0,Vec::len)>512{return Err("Profile sharing supports up to 512 mods".into())}let files=initial["external"].as_array().cloned().unwrap_or_default().into_iter().filter(|f|only.is_none_or(|name|f["name"]==name)).collect::<Vec<_>>();if files.is_empty(){return Ok(initial)}
 let before=fingerprint(rt,id)?;let hashes=files.iter().filter_map(|f|f["sha512"].as_str().map(str::to_owned)).collect::<Vec<_>>();let known=crate::catalog::identify_hashes(&hashes).await?;
 if fingerprint(rt,id)?!=before{return Err("Profile changed while checking mod sources. Retry.".into())}
 let mods=profile_dir(rt,id)?.join("mods");let mut index=crate::catalog::index(&mods);let mut matched=false;
 for f in &files{let hash=f["sha512"].as_str().unwrap();let version=&known[hash];if version["project_id"].is_string()&&version["id"].is_string()&&version["files"].as_array().is_some_and(|a|a.iter().any(|f|f["hashes"]["sha512"]==hash)){
 index[f["name"].as_str().unwrap()]=json!({"projectId":version["project_id"],"versionId":version["id"],"sha512":hash,"title":version["name"]});matched=true;}}
 if matched{atomic(&mods.join(".unbox-modrinth.json"),&serde_json::to_vec(&index).unwrap())?;}
 let value=snapshot(rt,id)?;let files=value["external"].as_array().cloned().unwrap_or_default().into_iter().filter(|f|only.is_none_or(|name|f["name"]==name)).collect::<Vec<_>>();if files.is_empty(){return Ok(value)}
 let available=request(rt,scope,"profile-blobs/check",json!({"hashes":files.iter().map(|f|f["sha512"].clone()).collect::<Vec<_>>()})).await?;
 let mut approved=read(&approvals_path(rt,scope));for f in &files{let hash=f["sha512"].as_str().unwrap();if !available["available"].as_array().is_some_and(|a|a.contains(&f["sha512"])){
 crate::social::collaboration_blob(rt,hash,Some(&mods.join(f["name"].as_str().unwrap())),None).await?;}
 approved[hash]=json!(true);}
 atomic(&approvals_path(rt,scope),&serde_json::to_vec(&approved).unwrap())?;Ok(value)
}
fn fingerprint(rt:&Runtime,id:&str)->Result<String,String>{
 use sha2::{Digest,Sha256};let dir=profile_dir(rt,id)?;let mut parts=vec![fs::read(dir.join("profile.json")).map_err(|e|e.to_string())?,fs::read(dir.join("mods/.unbox-modrinth.json")).unwrap_or_default()];
 if let Ok(list)=fs::read_dir(dir.join("mods")){for f in list{let f=f.map_err(|e|e.to_string())?;let m=f.metadata().map_err(|e|e.to_string())?;parts.push(format!("{}:{}:{:?}",f.file_name().to_string_lossy(),m.len(),m.modified()).into_bytes());}}parts.sort();Ok(format!("{:x}",Sha256::digest(parts.concat())))
}
async fn request(rt:&Runtime,scope:&str,path:&str,body:Value)->Result<Value,String>{
 if crate::social::collaboration_scope(rt).await?!=scope{return Err("Account changed; retry".into())}
 crate::social::collaboration_request(rt,path,body).await
}
fn commit_profile(rt:&Runtime,local:&str,stage:&Path,mut p:Value,previous:Value,creating:bool)->Result<Value,String>{
 let dir=profile_dir(rt,local)?;
  let state_path=rt.root.join("state.json");let mut state=read(&state_path);let list=state["profiles"].as_array_mut().ok_or("Missing profiles")?;
  p["id"]=json!(local);if let Some(old)=list.iter_mut().find(|v|v["id"]==local){*old=p.clone();}else{list.push(p.clone());}
  if creating{state["selected"]=json!(local);}
  fs::create_dir_all(&dir).map_err(|e|e.to_string())?;let backup=dir.join(format!(".collab-backup-{}",uuid::Uuid::new_v4()));let target=dir.join("mods");let had=target.exists();if had{fs::rename(&target,&backup).map_err(|e|e.to_string())?;}
  let commit=(||{fs::rename(stage.join("mods"),&target).map_err(|e|e.to_string())?;atomic(&dir.join("profile.json"),&serde_json::to_vec(&p).unwrap())?;atomic(&state_path,&serde_json::to_vec(&state).unwrap())?;Ok::<_,String>(())})();
  if let Err(error)=commit{let _=fs::remove_dir_all(&target);if had{let _=fs::rename(&backup,&target);}if !creating{let _=atomic(&dir.join("profile.json"),&serde_json::to_vec(&previous).unwrap());}else{let _=fs::remove_dir_all(&dir);}return Err(error)}
  // Preserve the previous mods folder for recovery. Worlds and personal settings are untouched.
  Ok(p)
}
async fn external_file(rt:&Runtime,entry:&Value)->Result<std::path::PathBuf,String>{let hash=entry["sha512"].as_str().ok_or("Invalid mod hash")?;if hash.len()!=128||!hash.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Invalid mod hash".into())}let file=rt.root.join("community-mod-cache").join(format!("{hash}.jar"));crate::catalog::filename(&json!({"filename":entry["name"]}),"Mods")?;
 if !file.is_file()||crate::catalog::hash(&file)?!=hash{crate::social::collaboration_blob(rt,hash,None,Some(&file)).await?;}if fs::metadata(&file).map_err(|e|e.to_string())?.len()!=entry["size"].as_u64().ok_or("Invalid mod size")?{return Err("Shared mod size mismatch".into())}crate::content::metadata(&file,"Mods")?;Ok(file)
}
async fn message(rt:&Runtime,scope:&str,args:&Value)->Result<Value,String>{let thread=request(rt,scope,"mail/thread",json!({"peer":args["peer"],"before":args["before"]})).await?;thread["messages"].as_array().and_then(|a|a.iter().find(|m|m["id"]==args["id"])).cloned().ok_or("Shared message unavailable".into())}
pub(crate) async fn install_snapshot_files(rt:&Runtime,stage_id:&str,value:&Value)->Result<(),String>{
 let stage=profile_dir(rt,stage_id)?;
  for m in value["mods"].as_array().ok_or("Invalid mod list")?{
   let plan=crate::catalog::make_plan_version(rt,stage_id,"Mods",m["projectId"].as_str().ok_or("Invalid project")?,Some(m["versionId"].as_str().ok_or("Invalid version")?.into())).await?;
   if !plan["entries"].as_array().is_none_or(|a|a.is_empty()){crate::catalog::install(rt,plan["token"].as_str().ok_or("Missing plan")?).await?;}
  }
  for entry in value["external"].as_array().cloned().unwrap_or_default(){let file=external_file(rt,&entry).await?;let name=entry["name"].as_str().unwrap();let target=stage.join("mods").join(name);if target.exists(){return Err("Shared mod filenames collide".into())}fs::create_dir_all(stage.join("mods")).map_err(|e|e.to_string())?;fs::copy(&file,target).map_err(|e|e.to_string())?;}
 Ok(())
}
async fn apply(rt:&Runtime,scope:&str,value:&Value,id:Option<&str>)->Result<Value,String>{
 if !pending(rt,scope,value).is_empty(){return Err("Review unverified mods before syncing.".into())}
 if rt.job.lock().unwrap()["busy"]==true{return Err("Close Minecraft before applying a profile".into())}
 let version=value["version"].as_str().ok_or("Missing version")?;let loader=value["loader"].as_str().ok_or("Missing loader")?;if !crate::versions::profile_supported(version,loader,crate::versions::channel(value)){return Err("Unsupported environment".into())}
 let before=id.map(|id|fingerprint(rt,id)).transpose()?;
 let local=id.map(str::to_owned).unwrap_or_else(||uuid::Uuid::new_v4().to_string());let dir=profile_dir(rt,&local)?;let stage_id=uuid::Uuid::new_v4().to_string();let stage=profile_dir(rt,&stage_id)?;
 let mut p=if id.is_some(){crate::catalog::writable(rt,&local)?}else{json!({})};p.as_object_mut().unwrap().remove("launchMode");let previous=p.clone();
 for key in ["name","version","loader","icon"]{p[key]=value[key].clone();}p["channel"]=json!(crate::versions::channel(value));p.as_object_mut().unwrap().remove("fabricApi");if let Some(pin)=value["fabricApiVersion"].as_str(){p["fabricApi"]=crate::fabric_api::exact(rt,version,pin).await?;}p["id"]=json!(stage_id);atomic(&stage.join("profile.json"),&serde_json::to_vec(&p).unwrap())?;
 let result=async{
  install_snapshot_files(rt,&stage_id,value).await?;
  let _guard=rt.auth.lock().await;
  if crate::social::collaboration_scope_for(&crate::auth::restore_account(rt,&Value::Null)?)!=scope{return Err("Account changed; retry".into())}
  let job=rt.job.lock().unwrap();if job["busy"]==true{return Err("Close Minecraft before applying a profile".into())}
  if let Some(ref expected)=before{if &fingerprint(rt,&local)?!=expected{return Err("Local profile changed while downloading. Retry sync.".into())}}
  fs::create_dir_all(stage.join("mods")).map_err(|e|e.to_string())?;
  if previous["version"]==p["version"]&&previous["loader"]==p["loader"]&&crate::versions::channel(&previous)==crate::versions::channel(&p){for name in crate::managed_mod_names(&dir){let from=dir.join("mods").join(&name);if from.is_file(){fs::copy(&from,stage.join("mods").join(name)).map_err(|e|e.to_string())?;}}}
  commit_profile(rt,&local,&stage,p.clone(),previous.clone(),id.is_none())
 }.await;let _=fs::remove_dir_all(stage);result
}
#[tauri::command]
pub async fn community(rt:tauri::State<'_,Runtime>,op:String,args:Value)->Result<Value,String>{
 let scope=crate::social::collaboration_scope(&rt).await?;let path=rt.root.join(format!("collaboration-{scope}.json"));let route=match op.as_str(){"inbox"=>Some("mail/inbox"),"thread"=>Some("mail/thread"),"read"=>Some("mail/read"),"send" if args["kind"]!="profile"=>Some("mail/send"),_=>None};
 if let Some(route)=route{return request(&rt,&scope,route,args).await}
 if op=="members"{let bindings=read(&path);let id=args["profileId"].as_str().ok_or("Missing profile")?;return if let Some(remote)=bindings[id]["id"].as_str(){request(&rt,&scope,"profiles/get",json!({"id":remote})).await}else{Ok(json!({"members":[],"revision":0}))}}
 let _guard=lock().lock().await;let mut bindings=read(&path);

 match op.as_str(){
 "send"=>{let mut a=args;if a["kind"]=="profile"{a["payload"]=prepare_snapshot(&rt,&scope,a["profileId"].as_str().ok_or("Missing profile")?).await?;}request(&rt,&scope,"mail/send",a).await},
 "send_mod"=>{let id=args["profileId"].as_str().ok_or("Missing profile")?;let name=args["name"].as_str().ok_or("Missing mod")?;crate::catalog::filename(&json!({"filename":name}),"Mods")?;let value=prepare_files(&rt,&scope,id,Some(name)).await?;let mods=profile_dir(&rt,id)?.join("mods");let index=crate::catalog::index(&mods);let digest=crate::catalog::hash(&mods.join(name))?;let e=&index[name];let payload=if e["sha512"]==digest&&e["projectId"].is_string(){json!({"projectId":e["projectId"],"title":e["title"].as_str().unwrap_or(name),"icon":e["icon"]})}else{let external=value["external"].as_array().and_then(|a|a.iter().find(|f|f["name"]==name)).ok_or("Mod unavailable")?;json!({"title":name,"version":value["version"],"loader":value["loader"],"channel":value["channel"],"external":[external]})};request(&rt,&scope,"mail/send",json!({"id":args["id"],"peer":args["peer"],"kind":"mod","payload":payload})).await},
 "external_compatible"|"install_shared_mod"=>{let m=message(&rt,&scope,&args).await?;let v=&m["payload"];if m["kind"]!="mod"||v["external"].as_array().is_none_or(|a|a.len()!=1){return Err("Invalid shared mod".into())}
 if op=="external_compatible"{let state=read(&rt.root.join("state.json"));return Ok(json!({"profiles":state["profiles"].as_array().ok_or("Missing profiles")?.iter().filter(|p|!p["sharedHost"].is_string()&&p["version"]==v["version"]&&p["loader"]==v["loader"]).map(|p|p["id"].clone()).collect::<Vec<_>>()}))}
 let id=args["profileId"].as_str().ok_or("Choose a profile")?;let p=crate::catalog::writable(&rt,id)?;if p["version"]!=v["version"]||p["loader"]!=v["loader"]{return Err("The mod environment does not match this profile".into())}let review=pending(&rt,&scope,v);if !review.is_empty(){return Ok(json!({"requiresApproval":review}))}
 let entry=&v["external"][0];let file=external_file(&rt,entry).await?;let _auth=rt.auth.lock().await;if crate::social::collaboration_scope_for(&crate::auth::restore_account(&rt,&Value::Null)?)!=scope{return Err("Account changed; retry".into())}let job=rt.job.lock().unwrap();if job["busy"]==true{return Err("Close Minecraft before installing content".into())}
 let current=crate::catalog::writable(&rt,id)?;if crate::launch_modes::selected(&current)!=crate::launch_modes::selected(&p)||current["version"]!=p["version"]||current["loader"]!=p["loader"]{return Err("Profile changed. Choose it again.".into())}let dir=crate::launch_modes::directory(&profile_dir(&rt,id)?,&current)?;let name=entry["name"].as_str().unwrap();if crate::managed_mod_names(&dir).contains(name){return Err("A client-managed mod already uses this filename".into())}let target=dir.join("mods").join(name);if target.exists(){if crate::catalog::hash(&target)?==entry["sha512"].as_str().unwrap(){return Ok(json!({"installed":0}))}return Err("A different mod already uses this filename. Remove it first.".into())}fs::create_dir_all(dir.join("mods")).map_err(|e|e.to_string())?;let temp=dir.join("mods").join(format!(".shared-{}.tmp",uuid::Uuid::new_v4()));fs::copy(file,&temp).map_err(|e|e.to_string())?;fs::rename(&temp,&target).map_err(|e|e.to_string())?;Ok(json!({"installed":1}))},
 "copy"=>{let thread=request(&rt,&scope,"mail/thread",json!({"peer":args["peer"],"before":args["before"]})).await?;let message=thread["messages"].as_array().and_then(|a|a.iter().find(|m|m["id"]==args["id"]&&m["kind"]=="profile")).ok_or("Profile message unavailable")?;let review=pending(&rt,&scope,&message["payload"]);if !review.is_empty(){return Ok(json!({"requiresApproval":review}))}apply(&rt,&scope,&message["payload"],None).await},
 "share"=>{let id=args["profileId"].as_str().ok_or("Missing profile")?;let v=prepare_snapshot(&rt,&scope,id).await?;let fp=fingerprint(&rt,id)?;let previous=bindings[id].clone();let remote=previous["id"].as_str().map(str::to_owned).unwrap_or_else(||{use sha2::{Digest,Sha256};format!("{:x}",Sha256::digest(format!("profile:{scope}:{id}").as_bytes()))});
 let r=request(&rt,&scope,"profiles/save",json!({"id":remote,"revision":previous["revision"].as_u64().unwrap_or(0),"members":args["members"],"snapshot":v})).await?;
 bindings[id]=json!({"id":remote,"revision":r["revision"],"base":v,"fingerprint":fp});atomic(&path,&serde_json::to_vec(&bindings).unwrap())?;Ok(r)},
 "join"=>{let r=request(&rt,&scope,"profiles/get",json!({"id":args["id"]})).await?;if let Some((id,_))=bindings.as_object().and_then(|o|o.iter().find(|(_,v)|v["id"]==r["id"])){return Ok(json!({"id":id}))}let review=pending(&rt,&scope,&r["snapshot"]);if !review.is_empty(){return Ok(json!({"requiresApproval":review}))}let p=apply(&rt,&scope,&r["snapshot"],None).await?;bindings[p["id"].as_str().unwrap()]=json!({"id":r["id"],"revision":r["revision"],"base":snapshot(&rt,p["id"].as_str().unwrap())?,"fingerprint":fingerprint(&rt,p["id"].as_str().unwrap())?});atomic(&path,&serde_json::to_vec(&bindings).unwrap())?;Ok(p)},
 "approve"=>{let mut approved=read(&approvals_path(&rt,&scope));let hashes=args["hashes"].as_array().ok_or("Choose mods to accept")?;if hashes.len()>512{return Err("Too many mods".into())}for h in hashes{let h=h.as_str().ok_or("Invalid hash")?;if h.len()!=128||!h.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Invalid hash".into())}approved[h]=json!(true);}atomic(&approvals_path(&rt,&scope),&serde_json::to_vec(&approved).unwrap())?;Ok(json!({"ok":true}))},
 "review"=>{let id=args["profileId"].as_str().ok_or("Missing profile")?;let r=request(&rt,&scope,"profiles/get",json!({"id":bindings[id]["id"]})).await?;Ok(json!({"requiresApproval":pending(&rt,&scope,&r["snapshot"])}))},
 "resolve"=>{let id=args["profileId"].as_str().ok_or("Missing profile")?;let binding=bindings[id].clone();let remote=request(&rt,&scope,"profiles/get",json!({"id":binding["id"]})).await?;
 let r=if args["choice"]=="local"{request(&rt,&scope,"profiles/save",json!({"id":binding["id"],"revision":remote["revision"],"members":remote["members"],"snapshot":prepare_snapshot(&rt,&scope,id).await?})).await?}else if args["choice"]=="shared"{apply(&rt,&scope,&remote["snapshot"],Some(id)).await?;remote}else{return Err("Choose a conflict resolution".into())};
 bindings[id]=json!({"id":binding["id"],"revision":r["revision"],"base":snapshot(&rt,id)?,"fingerprint":fingerprint(&rt,id)?});atomic(&path,&serde_json::to_vec(&bindings).unwrap())?;Ok(json!({"ok":true}))},
 "sync"=>{let mut results=vec![];if rt.job.lock().unwrap()["busy"]==true{return Ok(json!({"profiles":[],"paused":true}))}
 for (id,binding) in bindings.as_object().cloned().unwrap_or_default(){
 if !profile_dir(&rt,&id)?.join("profile.json").exists(){continue}
 let result=async{let fp=fingerprint(&rt,&id)?;let mut local=if binding["fingerprint"]==fp{binding["base"].clone()}else{snapshot(&rt,&id)?};let remote=request(&rt,&scope,"profiles/get",json!({"id":binding["id"]})).await?;
 let dirty=local!=binding["base"];let changed=remote["revision"]!=binding["revision"];
 let contents_changed=remote["snapshot"]!=binding["base"];if dirty&&changed&&contents_changed{return Err("Both copies changed. Review this profile before syncing.".to_string())}
 let r=if dirty{local=prepare_snapshot(&rt,&scope,&id).await?;request(&rt,&scope,"profiles/save",json!({"id":binding["id"],"revision":remote["revision"],"members":remote["members"],"snapshot":local})).await?}else{remote};
 if changed&&contents_changed{if fingerprint(&rt,&id)?!=fp{return Err("Local profile changed while syncing. Retry.".into())}apply(&rt,&scope,&r["snapshot"],Some(&id)).await?;}
 bindings[&id]=json!({"id":binding["id"],"revision":r["revision"],"base":if changed&&contents_changed{snapshot(&rt,&id)?}else{local},"fingerprint":if changed&&contents_changed{fingerprint(&rt,&id)?}else{fp}});atomic(&path,&serde_json::to_vec(&bindings).unwrap())?;Ok::<_,String>(changed||dirty)
 }.await;results.push(json!({"id":id,"changed":result.as_ref().copied().unwrap_or(false),"error":result.err()}));}
 Ok(json!({"profiles":results}))},
 _=>Err("Unknown community action".into())
 }
}

#[cfg(test)]
mod tests {
 use super::*;
 struct Fixture{rt:Runtime,id:String,p:Value}
 impl Fixture{fn new()->Self{let root=std::env::temp_dir().join(format!("unbox-collaboration-{}",uuid::Uuid::new_v4()));let rt=Runtime{root:root.clone(),resources:root,job:Default::default(),auth:Default::default(),social:Default::default()};let id=uuid::Uuid::new_v4().to_string();let p=json!({"id":id,"name":"Weekend","icon":"grass_block","version":"26.3","loader":"fabric"});atomic(&profile_dir(&rt,&id).unwrap().join("profile.json"),&serde_json::to_vec(&p).unwrap()).unwrap();atomic(&rt.root.join("state.json"),&serde_json::to_vec(&json!({"profiles":[p],"selected":"other","settings":{"memory":4096}})).unwrap()).unwrap();Self{rt,id,p}}}
 impl Drop for Fixture{fn drop(&mut self){let _=fs::remove_dir_all(&self.rt.root);}}
 #[test]fn snapshots_pin_modrinth_versions_and_reject_modified_or_imported_jars(){let f=Fixture::new();let dir=profile_dir(&f.rt,&f.id).unwrap();atomic(&dir.join("mods/a.jar"),b"verified bytes").unwrap();let hash=crate::catalog::hash(&dir.join("mods/a.jar")).unwrap();atomic(&dir.join("mods/.unbox-modrinth.json"),&serde_json::to_vec(&json!({"a.jar":{"projectId":"project","versionId":"version","sha512":hash}})).unwrap()).unwrap();let v=snapshot(&f.rt,&f.id).unwrap();assert_eq!(v["mods"],json!([{"projectId":"project","versionId":"version"}]));assert!(v.get("id").is_none());let before=fingerprint(&f.rt,&f.id).unwrap();assert_eq!(before,fingerprint(&f.rt,&f.id).unwrap());atomic(&dir.join("mods/a.jar"),b"tampered").unwrap();assert!(snapshot(&f.rt,&f.id).is_err());assert_ne!(before,fingerprint(&f.rt,&f.id).unwrap());}
 #[test]fn imported_mods_are_marked_and_each_new_digest_requires_consent(){use std::io::Write;let f=Fixture::new();let dir=profile_dir(&f.rt,&f.id).unwrap();fs::create_dir_all(dir.join("mods")).unwrap();let path=dir.join("mods/custom.jar");let mut jar=zip::ZipWriter::new(fs::File::create(&path).unwrap());jar.start_file("fabric.mod.json",zip::write::SimpleFileOptions::default()).unwrap();jar.write_all(br#"{"id":"custom","version":"1"}"#).unwrap();jar.finish().unwrap();let value=snapshot(&f.rt,&f.id).unwrap();assert_eq!(value["external"][0]["source"],"unverified");assert_eq!(pending(&f.rt,"test-scope",&value).len(),1);let hash=value["external"][0]["sha512"].as_str().unwrap();atomic(&approvals_path(&f.rt,"test-scope"),&serde_json::to_vec(&json!({hash:true})).unwrap()).unwrap();assert!(pending(&f.rt,"test-scope",&value).is_empty());assert_eq!(pending(&f.rt,"other-account",&value).len(),1);let mut changed=value.clone();changed["external"][0]["sha512"]=json!("a".repeat(128));assert_eq!(pending(&f.rt,"test-scope",&changed).len(),1);}
 #[test]fn sync_preserves_selection_worlds_and_settings_and_retains_previous_mods(){let f=Fixture::new();let dir=profile_dir(&f.rt,&f.id).unwrap();atomic(&dir.join("mods/old.jar"),b"old").unwrap();atomic(&dir.join("saves/world/level.dat"),b"world").unwrap();atomic(&dir.join("options.txt"),b"key setting").unwrap();let stage=f.rt.root.join("staged");atomic(&stage.join("mods/new.jar"),b"new").unwrap();let mut changed=f.p.clone();changed["name"]=json!("Updated");commit_profile(&f.rt,&f.id,&stage,changed,f.p.clone(),false).unwrap();assert_eq!(read(&f.rt.root.join("state.json"))["selected"],"other");assert_eq!(read(&f.rt.root.join("state.json"))["settings"]["memory"],4096);assert_eq!(fs::read(dir.join("saves/world/level.dat")).unwrap(),b"world");assert_eq!(fs::read(dir.join("options.txt")).unwrap(),b"key setting");assert!(!dir.join("mods/old.jar").exists());assert!(dir.join("mods/new.jar").is_file());assert!(fs::read_dir(dir).unwrap().any(|p|p.unwrap().path().join("old.jar").is_file()));}
 #[test]fn failed_staging_swap_restores_original_profile_and_files(){let f=Fixture::new();let dir=profile_dir(&f.rt,&f.id).unwrap();atomic(&dir.join("mods/old.jar"),b"old").unwrap();let before=read(&f.rt.root.join("state.json"));let mut changed=f.p.clone();changed["name"]=json!("Never applied");assert!(commit_profile(&f.rt,&f.id,&f.rt.root.join("missing-stage"),changed,f.p.clone(),false).is_err());assert_eq!(fs::read(dir.join("mods/old.jar")).unwrap(),b"old");assert_eq!(read(&dir.join("profile.json")),f.p);assert_eq!(read(&f.rt.root.join("state.json")),before);}
 #[test]fn stale_ui_state_cannot_overwrite_synced_metadata(){let f=Fixture::new();let mut stale=json!({"account":{"id":"a"},"profiles":[f.p.clone()]});let scope=crate::social::collaboration_scope_for(&stale["account"]);atomic(&f.rt.root.join(format!("collaboration-{scope}.json")),&serde_json::to_vec(&json!({f.id.clone():{"id":"remote"}})).unwrap()).unwrap();let mut fresh=f.p.clone();fresh["name"]=json!("Synced name");atomic(&profile_dir(&f.rt,&f.id).unwrap().join("profile.json"),&serde_json::to_vec(&fresh).unwrap()).unwrap();merge_saved_profiles(&f.rt,&mut stale);assert_eq!(stale["profiles"][0]["name"],"Synced name");stale["profiles"]=json!([]);merge_saved_profiles(&f.rt,&mut stale);assert_eq!(stale["profiles"][0]["name"],"Synced name");}
 #[test]fn copies_get_a_separate_id_without_a_collaboration_binding(){let f=Fixture::new();let id=uuid::Uuid::new_v4().to_string();let stage=f.rt.root.join("copy-stage");atomic(&stage.join("mods/demo.jar"),b"demo").unwrap();commit_profile(&f.rt,&id,&stage,f.p.clone(),json!({}),true).unwrap();let state=read(&f.rt.root.join("state.json"));assert_eq!(state["profiles"].as_array().unwrap().len(),2);assert_eq!(state["selected"],id);assert_eq!(read(&profile_dir(&f.rt,&f.id).unwrap().join("profile.json")),f.p);assert!(!profile_dir(&f.rt,&id).unwrap().join("collaboration.json").exists());}
}
