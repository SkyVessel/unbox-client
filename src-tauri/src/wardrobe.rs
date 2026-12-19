use crate::{auth, social, Runtime};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use std::time::Duration;
use tauri::Manager;

#[tauri::command]
pub async fn wardrobe(rt: tauri::State<'_,Runtime>, op: String, args: Value, account_id: String) -> Result<Value,String> {
    if !matches!(op.as_str(),"list"|"read"|"equip"|"remove"|"wear"|"save") { return Err("Unknown wardrobe action".into()); }
    social::wardrobe_request(&rt,&account_id,&format!("wardrobe/{op}"),args).await
}

fn valid_uuid(id:&str)->bool { id.len()==32 && id.bytes().all(|c|c.is_ascii_hexdigit()) }
fn texture(hash:&str)->Option<String>{
    (hash.len()==64 && hash.bytes().all(|c|c.is_ascii_hexdigit())).then(||format!("https://textures.minecraft.net/texture/{hash}"))
}
fn player_name(name: &str) -> bool {
    (1..=16).contains(&name.len()) && name.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
}

fn player_texture(profile: &Value) -> Result<(String, &'static str), String> {
    let encoded = profile["properties"]
        .as_array()
        .and_then(|props| props.iter().find(|p| p["name"] == "textures"))
        .and_then(|p| p["value"].as_str())
        .ok_or("This player has no custom skin.")?;
    let data: Value = STANDARD
        .decode(encoded)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or("Invalid Minecraft texture data.")?;
    let skin = &data["textures"]["SKIN"];
    let url = skin["url"]
        .as_str()
        .ok_or("This player has no custom skin.")?;
    // Mojang also returns http URLs. Only request the texture hash over HTTPS.
    let hash = url
        .strip_prefix("http://textures.minecraft.net/texture/")
        .or_else(|| url.strip_prefix("https://textures.minecraft.net/texture/"))
        .ok_or("Invalid Minecraft texture URL.")?;
    let model = if skin["metadata"]["model"] == "slim" {
        "slim"
    } else {
        "classic"
    };
    Ok((
        texture(hash).ok_or("Invalid Minecraft texture hash.")?,
        model,
    ))
}

async fn player_response(http: &reqwest::Client, url: String) -> Result<reqwest::Response, String> {
    let response = http
        .get(url)
        .send()
        .await
        .map_err(|_| "Could not reach Minecraft. Check your connection.")?;
    match response.status().as_u16() {
        200 => Ok(response),
        204 | 404 => Err("Java player or skin not found.".into()),
        429 => Err("Too many Minecraft requests. Try again later.".into()),
        _ => Err("Minecraft skin service unavailable.".into()),
    }
}

async fn player_skin(http: &reqwest::Client, query: &str) -> Result<Value, String> {
    let invalid = "Enter a Java player name or UUID.";
    let uuid = if player_name(query) {
        let lookup: Value = player_response(
            http,
            format!("https://api.minecraftservices.com/minecraft/profile/lookup/name/{query}"),
        )
        .await?
        .json()
        .await
        .map_err(|_| "Invalid Minecraft player response.")?;
        lookup["id"]
            .as_str()
            .filter(|v| valid_uuid(v))
            .ok_or("Invalid Minecraft player ID.")?
            .to_owned()
    } else {
        if !matches!(query.len(), 32 | 36) {
            return Err(invalid.into());
        }
        uuid::Uuid::parse_str(query)
            .map_err(|_| invalid)?
            .simple()
            .to_string()
    };
    let profile: Value = player_response(
        http,
        format!("https://sessionserver.mojang.com/session/minecraft/profile/{uuid}"),
    )
    .await?
    .json()
    .await
    .map_err(|_| "Invalid Minecraft profile.")?;
    let name = profile["name"]
        .as_str()
        .filter(|s| player_name(s))
        .ok_or("Invalid Minecraft player name.")?;
    let (url, model) = player_texture(&profile)?;
    let bytes = player_response(http, url.clone())
        .await?
        .bytes()
        .await
        .map_err(|_| "Could not load player skin.")?;
    auth::validate_png(&bytes, model)?;
    Ok(
        json!({"id":format!("player:{uuid}:{model}:{url}"),"name":name,"model":model,"png":format!("data:image/png;base64,{}",STANDARD.encode(bytes))}),
    )
}

fn candidates(data: &Value, prefix: &str) -> Vec<String> {
    let mut ids = Vec::new();
    for item in data["players"].as_array().into_iter().flatten().take(8) {
        let Some(name) = item["username"].as_str().filter(|s| player_name(s)) else {
            continue;
        };
        let Some(id) = item["uuid"]
            .as_str()
            .and_then(|s| uuid::Uuid::parse_str(s).ok())
        else {
            continue;
        };
        let id = id.simple().to_string();
        if name.to_ascii_lowercase().starts_with(prefix)
            && !name.eq_ignore_ascii_case(prefix)
            && !ids.contains(&id)
        {
            ids.push(id);
        }
    }
    ids
}

// The public index supplies candidate IDs only. Resolve the current name, model and PNG at Mojang.
async fn player_matches(http: &reqwest::Client, query: &str) -> Result<Value, String> {
    use futures_util::{stream, StreamExt};
    if !player_name(query) || query.len() < 2 {
        return Ok(json!([player_skin(http, query).await?]));
    }
    let prefix = query.to_ascii_lowercase();
    let related = async {
        let data = http
            .get("https://mcprofiles.me/api/search/universal")
            .query(&[("q", &prefix)])
            .timeout(Duration::from_secs(5))
            .send()
            .await?
            .error_for_status()?
            .json::<Value>()
            .await?;
        let ids = candidates(&data, &prefix);
        let matches = stream::iter(ids)
            .map(|id| async move { player_skin(http, &id).await })
            .buffered(5)
            .collect::<Vec<_>>()
            .await;
        Ok::<_, reqwest::Error>(matches)
    };
    let (exact, related) = tokio::join!(player_skin(http, query), related);
    let mut rows = Vec::new();
    let mut error = None;
    match exact {
        Ok(skin) => rows.push(skin),
        Err(e) => error = Some(e),
    }
    match related {
        Ok(matches) => {
            for skin in matches.into_iter().flatten() {
                let name = skin["name"]
                    .as_str()
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if name.starts_with(&prefix) && !rows.iter().any(|r| r["id"] == skin["id"]) {
                    rows.push(skin);
                }
            }
        }
        Err(_) if rows.is_empty() => {
            return Err("Player search is unavailable. Try again later.".into())
        }
        Err(_) => {}
    }
    if rows.is_empty() {
        return Err(error.unwrap_or_else(|| "No matching skins found.".into()));
    }
    Ok(Value::Array(rows))
}

#[tauri::command]
pub async fn browse_skins(app:tauri::AppHandle, op:String, id:Option<String>, search:Option<String>,png:Option<String>) -> Result<Value,String> {
    if op=="download-player" {
        let name=id.as_deref().filter(|s|player_name(s)).ok_or("Invalid player name.")?;
        let bytes=STANDARD.decode(png.ok_or("Missing player skin.")?).map_err(|_|"Invalid player skin.")?;
        auth::validate_png(&bytes,"classic")?;
        return download_file(&app,&format!("Minecraft-{name}.png"),&bytes);
    }
    static HTTP:std::sync::OnceLock<Result<reqwest::Client,String>>=std::sync::OnceLock::new();
    let http=HTTP.get_or_init(||reqwest::Client::builder().no_proxy().user_agent(concat!("UnboxCommunity/",env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(18)).redirect(reqwest::redirect::Policy::none()).build().map_err(|e|e.to_string())).as_ref().map_err(Clone::clone)?;
    if op=="players" {return player_matches(http,search.as_deref().unwrap_or("").trim()).await;}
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn java_player_skins() {
        assert!(player_name("Player_1") && !player_name("../") && !player_name("abcdefghijklmnopq"));
        let hash = "a".repeat(64);
        let profile = |url: &str, model: &str| {
            let data = json!({"textures":{"SKIN":{"url":url,"metadata":{"model":model}}}});
            json!({"properties":[{"name":"textures","value":STANDARD.encode(data.to_string())}]})
        };
        let url = format!("http://textures.minecraft.net/texture/{hash}");
        assert_eq!(player_texture(&profile(&url,"slim")).unwrap(),(url.replace("http:","https:"),"slim"));
        assert_eq!(player_texture(&profile(&url,"")).unwrap().1,"classic");
        assert!(player_texture(&profile(&url.replace("minecraft.net","example.org"),"")).is_err());
        assert!(player_texture(&profile(&format!("{url}/other"),"")).is_err());
        assert!(player_texture(&json!({})).is_err());
    }

    #[test]
    fn partial_names_only_accept_distinct_matching_java_ids() {
        let id="123456781234123412341234567890ab";
        let data=json!({"players":[{"username":"Jeb","uuid":id},{"username":"other","uuid":id},
            {"username":"Jeb_","uuid":id},{"username":"jeb_","uuid":id},{"username":"jeb1","uuid":"bad"}]});
        assert_eq!(candidates(&data,"jeb"),vec![id]);
        assert!(candidates(&data,"notch").is_empty());
    }

    #[tokio::test]
    #[ignore = "Requires public Minecraft services"]
    async fn live_player_skin() {
        let http = reqwest::Client::builder().no_proxy().timeout(Duration::from_secs(18)).build().unwrap();
        let skin = player_skin(&http,"Notch").await.unwrap();
        assert_eq!(skin["name"],"Notch");
        let rows=player_matches(&http,"jeb").await.unwrap();
        let rows=rows.as_array().unwrap();
        assert!(rows.len()>1);
        assert!(rows.iter().all(|r|r["name"].as_str().unwrap().to_lowercase().starts_with("jeb")));
        println!("{} matching Java players",rows.len());
        assert!(skin["png"].as_str().unwrap().starts_with("data:image/png;base64,"));
    }
}
