use crate::{auth, social, Runtime};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::Manager;

#[tauri::command]
pub async fn wardrobe(rt: tauri::State<'_,Runtime>, op: String, args: Value, account_id: String) -> Result<Value,String> {
    if !matches!(op.as_str(),"list"|"read"|"equip"|"remove"|"wear") { return Err("Unknown wardrobe action".into()); }
    social::wardrobe_request(&rt,&account_id,&format!("wardrobe/{op}"),args).await
}

fn valid_uuid(id:&str)->bool { id.len()==32 && id.bytes().all(|c|c.is_ascii_hexdigit()) }
fn texture(hash:&str)->Option<String>{
    (hash.len()==64 && hash.bytes().all(|c|c.is_ascii_hexdigit())).then(||format!("https://textures.minecraft.net/texture/{hash}"))
}
#[tauri::command]
pub async fn browse_skins(app:tauri::AppHandle, op:String, id:Option<String>, search:Option<String>) -> Result<Value,String> {
    let http=reqwest::Client::builder().no_proxy().user_agent(concat!("UnboxClient/",env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(18)).redirect(reqwest::redirect::Policy::none()).build().map_err(|e|e.to_string())?;
    let id=id.as_deref().unwrap_or("");
    if !id.is_empty()&&!valid_uuid(id){return Err("Invalid MineSkin ID".into());}
    if op=="list" {
        let mut req=http.get("https://api.mineskin.org/v2/skins").query(&[("size","18")]);
        if !id.is_empty(){req=req.query(&[("after",id)]);}
        if let Some(filter)=search.as_deref().map(str::trim).filter(|s|!s.is_empty()){req=req.query(&[("filter",filter)]);}
        let data=req.send().await.map_err(|e|e.to_string())?.error_for_status().map_err(|e|e.to_string())?.json::<Value>().await.map_err(|e|e.to_string())?;
        let rows=data["skins"].as_array().ok_or("Invalid MineSkin catalog")?.iter().filter_map(|s|{
            let uuid=s["uuid"].as_str().filter(|id|valid_uuid(id))?;
            Some(json!({"id":uuid,"name":s["name"],"texture":s["texture"].as_str().and_then(texture)}))
        }).collect::<Vec<_>>();
        return Ok(json!({"items":rows,"next":data["pagination"]["next"]["after"].as_str().filter(|s|valid_uuid(s))}));
    }
    if !matches!(op.as_str(),"preview"|"download")||!valid_uuid(id){return Err("Select a MineSkin skin".into());}
    let info=http.get(format!("https://api.mineskin.org/v2/skins/{id}")).send().await.map_err(|e|e.to_string())?.error_for_status().map_err(|e|e.to_string())?.json::<Value>().await.map_err(|e|e.to_string())?;
    let skin=&info["skin"];
    let url=skin["texture"]["hash"]["skin"].as_str().and_then(texture).ok_or("MineSkin returned no skin texture")?;
    let model=if skin["variant"]=="slim"{"slim"}else{"classic"};
    let bytes=http.get(url).send().await.map_err(|e|e.to_string())?.error_for_status().map_err(|e|e.to_string())?.bytes().await.map_err(|e|e.to_string())?;
    auth::validate_png(&bytes,model)?;
    if op=="download" {
        return download_file(&app,&format!("MineSkin-{id}.png"),&bytes);
    }
    Ok(json!({"id":id,"name":skin["name"],"model":model,"png":format!("data:image/png;base64,{}",STANDARD.encode(bytes))}))
}

pub(crate) fn download_file(app:&tauri::AppHandle,name:&str,bytes:&[u8])->Result<Value,String>{
    use std::io::Write;
    let dir=app.path().download_dir().map_err(|e|e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
    let (stem,ext)=name.rsplit_once('.').ok_or("Missing file extension")?;
    let mut seq=1;
    loop{
        let file_name=if seq==1{name.to_owned()}else{format!("{stem}-{seq}.{ext}")};
        let path=dir.join(file_name);
        match std::fs::File::create_new(&path){
            Ok(mut file)=>{
                if let Err(e)=file.write_all(bytes){drop(file);let _=std::fs::remove_file(&path);return Err(e.to_string())}
                return Ok(json!({"path":path}));
            }
            Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>seq+=1,
            Err(e)=>return Err(e.to_string()),
        }
    }
}

#[tauri::command]
pub fn export_cape(app:tauri::AppHandle,name:String,png:String)->Result<Value,String>{
    if png.len()>2_000_000{return Err("Cape PNG is too large".into())}
    let bytes=STANDARD.decode(png).map_err(|_|"Invalid cape PNG")?;
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n"){return Err("Invalid cape PNG".into())}
    let stem:String=name.chars().take(60).map(|c|if c.is_ascii_alphanumeric()||c=='-'{c}else{'_'}).collect();
    download_file(&app,&format!("Unbox-{stem}-cape.png"),&bytes)
}
