mod snapshot;
use crate::{catalog, launch_modes, profile_worlds, social, Runtime};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use snapshot::{err, Manifest, Result};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, OnceLock},
    time::Duration,
};
use uuid::Uuid;
fn id(v: &str) -> Result<&str> {
    Uuid::parse_str(v).map_err(err)?;
    Ok(v)
}
fn field<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str().ok_or_else(|| format!("Missing {k}"))
}
fn load<T: serde::de::DeserializeOwned>(p: &Path) -> Result<T> {
    serde_json::from_slice(&fs::read(p).map_err(err)?).map_err(err)
}
fn save<T: Serialize>(p: &Path, t: &T) -> Result<()> {
    snapshot::durable(p, &serde_json::to_vec(t).map_err(err)?)
}
fn cache(rt: &Runtime) -> PathBuf {
    rt.root.join("shared-worlds/blocks")
}
fn place(rt: &Runtime, world: &str) -> PathBuf {
    rt.root.join("shared-worlds/worlds").join(world)
}
fn clock() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
fn device(rt: &Runtime) -> Result<String> {
    let path = rt.root.join("shared-worlds/device.json");
    static MUTEX: Mutex<()> = Mutex::new(());
    let _guard = MUTEX.lock().unwrap();
    if path.exists() {
        let k: String = load(&path)?;
        id(&k)?;
        Ok(k)
    } else {
        let k = Uuid::new_v4().to_string();
        save(&path, &k)?;
        Ok(k)
    }
}
async fn api(rt: &Runtime, op: &str, mut b: Value) -> Result<Value> {
    b["device"] = json!(device(rt)?);
    b["addressFormat"] = json!(2);
    social::collaboration_request(rt, &format!("shared-worlds/{op}"), b).await
}
fn pack_identity(rt: &Runtime, profile: &str) -> Result<(String, Value)> {
    let p = catalog::profile(rt, profile)?;
    if p["version"] != "26.3"
        || p["loader"] != "fabric"
        || crate::versions::channel(&p) != "beta"
        || launch_modes::selected(&p) != "client"
    {
        return Err("Select a Minecraft 26.3 Fabric Beta profile in Client Mods mode".into());
    }
    let game = crate::game_dir(rt, &p)?;
    let removed = crate::official_mods::removed(&game, &p)?;
    let entries = catalog::bundled(&p)?;
    let mut mods = BTreeMap::new();
    for entry in entries
        .iter()
        .filter(|e| crate::official_mods::keep(e, &removed))
    {
        let filename = crate::official_mods::filename(entry);
        let hash = field(entry, "sha512")?;
        mods.insert(filename.to_owned(), hash.to_owned());
    }
    let installed_official = crate::managed_mod_names(&game);
    let mut extras = Vec::new();
    let dir = game.join("mods");
    if dir.exists() {
        for file in fs::read_dir(&dir).map_err(err)? {
            let file = file.map_err(err)?;
            let name = file.file_name().to_string_lossy().into_owned();
            if !name.ends_with(".jar") {
                continue;
            }
            if !file.file_type().map_err(err)?.is_file() {
                return Err("Unsupported world mod link".into());
            }
            if name == "unbox-client.jar" {
                // The launcher always replaces its engine from its bundled binary before starting.
                continue;
            }
            let actual = catalog::hash(&file.path())?;
            if let Some(expected) = mods.get(&name) {
                if *expected != actual {
                    return Err(format!("The installed official mod {name} differs from its pinned version. Repair the profile before sharing."));
                }
            } else if entries
                .iter()
                .any(|entry| crate::official_mods::filename(entry) == name)
            {
                return Err(format!(
                    "Removed official mod {name} is still active in the mods folder."
                ));
            } else if installed_official.contains(&name) {
                return Err(format!("Launch this profile to finish updating the previous official mod {name}, then retry."));
            } else {
                extras.push(actual);
            }
        }
    }
    extras.sort();
    Ok((
        snapshot::digest(
            &serde_json::to_vec(&(
                p["version"].clone(),
                p["loader"].clone(),
                "0.19.5",
                &removed,
                &extras,
                mods,
            ))
            .map_err(err)?,
        ),
        json!({"version":"26.3","loader":"fabric","fabricApi":p["fabricApi"]["id"],"removed":removed,"custom":!extras.is_empty()}),
    ))
}
/// Keep personal mods and settings intact when this world's pinned pack differs.
async fn playback_profile(
    rt: &Runtime,
    selected: &str,
    world: &str,
) -> Result<(String, String, bool, String)> {
    let scope = social::collaboration_scope(rt).await?;
    let list = api(rt, "list", json!({})).await?;
    let entry = list["worlds"]
        .as_array()
        .and_then(|rows| rows.iter().find(|w| w["id"] == world))
        .ok_or("World membership required")?;
    let result = resolve_playback(rt, &scope, selected, world, entry).await?;
    if social::collaboration_scope(rt).await? != scope {
        return Err("Account changed; retry".into());
    }
    Ok((result.0, result.1, result.2, scope))
}
async fn resolve_playback(
    rt: &Runtime,
    scope: &str,
    selected: &str,
    world: &str,
    entry: &Value,
) -> Result<(String, String, bool)> {
    let env = field(entry, "environment")?;
    let pack = &entry["pack"];
    let stock = pack["custom"] != true;
    if !crate::collaboration::pending(rt, scope, &pack["addons"]).is_empty() {
        return Err("Review unverified mods before playing".into());
    }
    if pack_identity(rt, selected).is_ok_and(|(id, _)| id == env) {
        return Ok((selected.into(), env.into(), stock));
    }
    if pack["version"] != "26.3" || pack["loader"] != "fabric" {
        return Err("This world requires a compatible 26.3 Fabric profile".into());
    }
    let path = place(rt, world).join("playback-profile.json");
    if path.exists() {
        let saved = load::<String>(&path)?;
        if pack_identity(rt, &saved).is_ok_and(|(id, _)| id == env) {
            return Ok((saved, env.into(), stock));
        }
    }
    // Publish the new profile pointer only after all files and the resulting environment match.
    let profile_id = Uuid::new_v4().to_string();
    let dir = crate::profile_dir(rt, &profile_id)?;
    let parent = dir.parent().unwrap();
    fs::create_dir_all(parent).map_err(err)?;
    let stage = tempfile::Builder::new()
        .prefix(&profile_id)
        .rand_bytes(0)
        .tempdir_in(parent)
        .map_err(err)?;
    let mut p = json!({"id":profile_id,"name":entry["name"],"version":"26.3","loader":"fabric","channel":"beta","icon":"grass_block","launchMode":"client","sharedWorldId":world,"removedOfficialMods":pack["removed"]});
    if let Some(pin) = pack["fabricApi"].as_str() {
        p["fabricApi"] = crate::fabric_api::exact(rt, "26.3", pin).await?
    }
    save(&dir.join("profile.json"), &p)?;
    if !stock {
        crate::collaboration::install_snapshot_files(rt, &profile_id, &pack["addons"]).await?;
    }
    if pack_identity(rt, &profile_id)?.0 != env {
        return Err("This build cannot restore the pinned world pack".into());
    }
    save(&path, &profile_id)?;
    let _ = stage.keep();
    Ok((profile_id, env.to_string(), stock))
}
#[derive(Clone, Serialize, Deserialize)]
struct Pending {
    world: String,
    profile: String,
    environment: String,
    epoch: i64,
    parent: Option<String>,
    revision: String,
    manifest: String,
    #[serde(rename = "final")]
    finished: bool,
}
fn previous(rt: &Runtime, world: &str, parent: &Option<String>) -> Result<Option<Manifest>> {
    if let Some(parent) = parent {
        let digest: String = load(&place(rt, world).join("revisions").join(id(parent)?))?;
        return serde_json::from_slice(&snapshot::checked(&cache(rt), &digest)?)
            .map(Some)
            .map_err(err);
    }
    Ok(None)
}
fn pending_dir(rt: &Runtime, p: &Pending) -> PathBuf {
    place(rt, &p.world).join("pending").join(&p.revision)
}
/// Each attempted save has an independent journal. A failed final save survives process restarts.
async fn stage(
    rt: &Runtime,
    world: &str,
    profile: &str,
    env: &str,
    epoch: i64,
    parent: Option<String>,
    source: PathBuf,
    finished: bool,
) -> Result<Pending> {
    let intent = place(rt, world).join("capture.json");
    let revision = load::<Value>(&intent)
        .ok()
        .filter(|a| {
            a["world"] == world
                && a["epoch"] == epoch
                && a["parent"] == json!(parent)
                && a["finished"] == finished
        })
        .and_then(|a| a["revision"].as_str().map(str::to_string))
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    save(
        &intent,
        &json!({"world":world,"profile":profile,"environment":env,"epoch":epoch,"parent":parent,"source":source,"finished":finished,"revision":revision}),
    )?;
    let old = previous(rt, world, &parent)?;
    let cache = cache(rt);
    let env_owned = env.to_owned();
    let base = parent.clone();
    let (_, manifest) = tokio::task::spawn_blocking(move || {
        let _lock = snapshot::closed_world(&source)?;
        snapshot::capture(&source, &cache, &env_owned, base, old.as_ref())
    })
    .await
    .map_err(err)??;
    let p = Pending {
        world: world.into(),
        profile: profile.into(),
        environment: env.into(),
        epoch,
        parent,
        revision,
        manifest,
        finished,
    };
    save(&pending_dir(rt, &p), &p)?;
    fs::remove_file(intent).map_err(err)?;
    Ok(p)
}
async fn upload(rt: &Runtime, p: &Pending) -> Result<Value> {
    let cache = cache(rt);
    let manifest: Manifest =
        serde_json::from_slice(&snapshot::checked(&cache, &p.manifest)?).map_err(err)?;
    let mut hashes = manifest.blocks();
    hashes.insert(&p.manifest);
    let all: Vec<_> = hashes.into_iter().collect();
    let device = device(rt)?;
    for batch in all.chunks(80) {
        let missing = api(
            rt,
            "missing",
            json!({"world":p.world,"epoch":p.epoch,"hashes":batch}),
        )
        .await;
        // A previous commit may have completed just before the response was lost.
        let missing = match missing {
            Ok(v) => v,
            Err(e) => {
                if let Ok(r) = api(
                    rt,
                    "revision",
                    json!({"world":p.world,"revision":p.revision}),
                )
                .await
                {
                    if r["manifest"] == p.manifest {
                        return finish_upload(rt, p, json!({"head":p.revision,"saved":r["saved"]}));
                    }
                }
                return Err(e);
            }
        };
        for h in missing["missing"]
            .as_array()
            .ok_or("Invalid block response")?
        {
            let h = h.as_str().ok_or("Invalid digest")?;
            social::world_block(
                rt,
                &p.world,
                h,
                &device,
                p.epoch,
                Some(snapshot::checked(&cache, h)?),
            )
            .await?;
        }
    }
    let body = serde_json::to_value(p).map_err(err)?;
    loop {
        let result = api(rt, "commit", body.clone()).await?;
        if result["verifying"] != true {
            return finish_upload(rt, p, result);
        }
    }
}
fn finish_upload(rt: &Runtime, p: &Pending, result: Value) -> Result<Value> {
    if result["head"] != p.revision {
        return Err("World commit was not acknowledged".into());
    }
    save(
        &place(rt, &p.world).join("revisions").join(&p.revision),
        &p.manifest,
    )?;
    if p.epoch == 1 && p.parent.is_none() {
        save(&place(rt, &p.world).join("initial-commit.json"), &result)?;
    }
    let record = place(rt, &p.world).join("latest-host.json");
    if let Ok(mut r) = load::<Value>(&record) {
        if r["epoch"] == p.epoch && (r["parent"] == json!(p.parent) || r["parent"] == p.revision) {
            r["parent"] = json!(p.revision);
            r["finished"] = json!(p.finished);
            save(&record, &r)?;
        }
    }
    let path = pending_dir(rt, p);
    if path.exists() {
        fs::remove_file(path).map_err(err)?
    }
    Ok(result)
}
async fn fetch_block(rt: &Runtime, world: &str, h: &str) -> Result<Vec<u8>> {
    let cache = cache(rt);
    if let Ok(bytes) = snapshot::checked(&cache, h) {
        return Ok(bytes);
    }
    let bytes = social::world_block(rt, world, h, &device(rt)?, 0, None).await?;
    if snapshot::digest(&bytes) != h {
        return Err("Downloaded world block failed verification".into());
    }
    snapshot::put(&cache, &bytes)?;
    Ok(bytes)
}
async fn fetch_snapshot(rt: &Runtime, world: &str, head: &str, env: &str) -> Result<Manifest> {
    let rev = api(rt, "revision", json!({"world":world,"revision":head})).await?;
    let h = field(&rev, "manifest")?;
    let m: Manifest = serde_json::from_slice(&fetch_block(rt, world, h).await?).map_err(err)?;
    m.validate(env)?;
    for h in m.blocks() {
        fetch_block(rt, world, h).await?;
    }
    save(&place(rt, world).join("revisions").join(id(head)?), &h)?;
    Ok(m)
}

#[derive(Clone, Serialize, Deserialize)]
struct Session {
    world: String,
    profile: String,
    environment: String,
    scope: String,
    device: String,
    willing: bool,
    stock: bool,
    directory: PathBuf,
}
struct Live {
    session: Session,
    report: Value,
    stop: bool,
}
type Shared = Arc<Mutex<Live>>;
static ACTIVE: OnceLock<Mutex<Option<Shared>>> = OnceLock::new();
fn active() -> &'static Mutex<Option<Shared>> {
    ACTIVE.get_or_init(|| Mutex::new(None))
}
fn report(live: &Shared, status: &str, detail: Value) {
    live.lock().unwrap().report = json!({"status":status,"detail":detail});
}
fn fresh_path(root: &Path, world: &str, epoch: i64) -> PathBuf {
    root.join(format!(".unbox-shared-{world}-{epoch}-{}", Uuid::new_v4()))
}
async fn pulse(rt: Runtime, live: Shared, tx: tokio::sync::watch::Sender<Value>) {
    let s = live.lock().unwrap().session.clone();
    let mut epoch = 0;
    let mut last_good = 0;
    while !tx.is_closed() {
        let same = social::collaboration_scope(&rt)
            .await
            .is_ok_and(|current| current == s.scope);
        let cached = load::<String>(&place(&rt, &s.world).join("cached.json")).ok();
        let joined: Value = load(&s.directory.join("joined.json")).unwrap_or(Value::Null);
        let res = if same {
            api(&rt,"presence",json!({"world":s.world,"epoch":epoch,"willing":s.willing,"environment":s.environment,"cached":cached,"joined":joined})).await
        } else {
            Err("Account changed; shared world paused".into())
        };
        match res {
            Ok(v) => {
                epoch = v["epoch"].as_i64().unwrap_or(0);
                last_good = clock();
                let until = if v["device"] == s.device && v["phase"] == "open" {
                    v["until"].clone()
                } else {
                    json!(0)
                };
                let _ = save(
                    &s.directory.join("lease.json"),
                    &json!({"world":s.world,"epoch":epoch,"until":until,"device":s.device}),
                );
                tx.send_replace(v);
            }
            Err(e) => {
                if last_good == 0 || clock().saturating_sub(last_good) > 10000 {
                    tx.send_replace(json!({"error":e}));
                }
            }
        }
        tokio::select! {_=tx.closed()=>break,_=tokio::time::sleep(Duration::from_secs(3))=>{}}
    }
}
async fn download_candidate(rt: &Runtime, s: &Session, w: &Value) -> Result<()> {
    if w["candidate"]["device"] != s.device {
        return Ok(());
    }
    if let Some(head) = w["head"].as_str() {
        if load::<String>(&place(rt, &s.world).join("cached.json"))
            .ok()
            .as_deref()
            != Some(head)
        {
            fetch_snapshot(rt, &s.world, head, &s.environment).await?;
            save(&place(rt, &s.world).join("cached.json"), &head)?;
        }
    }
    Ok(())
}
async fn play_loop(rt: &Runtime, app: Option<tauri::AppHandle>, live: &Shared) -> Result<()> {
    let s = live.lock().unwrap().session.clone();
    let (tx, mut rx) = tokio::sync::watch::channel(Value::Null);
    tokio::spawn(pulse(rt.clone(), live.clone(), tx));
    let root = profile_worlds::saves(rt, &s.profile)?;
    let mut loaded_epoch = -1;
    let mut folder = String::new();
    let mut launched = app.is_none();
    let mut processed = String::new();
    let mut saved_head = Value::Null;
    let mut route = String::new();
    let mut prefetch: Option<tokio::task::JoinHandle<Result<()>>> = None;
    loop {
        let w = rx.borrow_and_update().clone();
        let stopping = live.lock().unwrap().stop;
        if w.is_null() {
            rx.changed().await.map_err(err)?;
            continue;
        }
        if !w["error"].is_null() {
            report(live, "Connection interrupted", w["error"].clone());
            if stopping && !launched {
                break;
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
            continue;
        }
        let epoch = w["epoch"].as_i64().unwrap_or(0);
        let host = w["device"] == s.device && w["phase"] == "open";
        let mut control = json!({"session":s.directory,"environment":s.environment,"allowCheckpoint":s.stock,"world":s.world,"epoch":epoch,"ownerUuid":w["ownerUuid"],"hostId":w["host"],"address":w["address"],"selfId":w["self"],"members":w["members"],"room":w["route"]["room"],"leaseUntil":w["until"],"role":"wait","status":"Switching host…","stop":stopping});
        if w["phase"] == "sleep" {
            control["status"] = json!("Waiting for an available host");
        }
        if w["phase"] == "recovery" {
            control["status"] = json!("Waiting for the world owner to confirm a recovery point");
        }
        if host && loaded_epoch == epoch {
            control["role"] = json!("host");
            control["folder"] = json!(&folder);
        }
        if !host && w["phase"] == "open" {
            control["role"] = json!("guest")
        }
        // A lease never outlives the time issued by the coordinator even if a fetch stalls.
        save(&s.directory.join("control.json"), &control)?;
        if w["phase"] == "recovery" {
            report(
                live,
                "Recovery required",
                json!({"saved":w["saved"],"opened":w["opened"]}),
            );
            if stopping || w["device"] == s.device || (launched && rt.job.lock().unwrap()["busy"] != true) {
                break;
            }
            rx.changed().await.map_err(err)?;
            continue;
        }
        if host && loaded_epoch != epoch {
            report(live, "Restoring world…", w["saved"].clone());
            let head = field(&w, "head")?;
            let m = fetch_snapshot(rt, &s.world, head, &s.environment).await?;
            let dest = fresh_path(&root, &s.world, epoch);
            let out = dest.clone();
            let cache = cache(rt);
            let env = s.environment.clone();
            tokio::task::spawn_blocking(move || snapshot::restore(&cache, &m, &env, &out))
                .await
                .map_err(err)??;
            let current = rx.borrow().clone();
            if current["epoch"] != epoch
                || current["device"] != s.device
                || current["phase"] != "open"
            {
                continue;
            }
            folder = dest.file_name().unwrap().to_str().unwrap().into();
            loaded_epoch = epoch;
            api(rt, "begin", json!({"world":s.world,"epoch":epoch})).await?;
            control["role"] = json!("host");
            control["folder"] = json!(&folder);
            control["leaseUntil"] = current["until"].clone();
            save(&place(rt, &s.world).join("save-scope.json"), &s.scope)?;
            let record = json!({"folder":&folder,"epoch":epoch,"parent":head,"profile":s.profile,"environment":s.environment,"session":s.directory,"scope":s.scope,"finished":false});
            let latest = place(rt, &s.world).join("latest-host.json");
            if let Ok(old) = load::<Value>(&latest) {
                if old["finished"] == false && old["epoch"] != epoch {
                    let old_epoch = old["epoch"].as_i64().ok_or("Invalid previous session")?;
                    save(
                        &place(rt, &s.world)
                            .join("retained")
                            .join(old_epoch.to_string()),
                        &old,
                    )?;
                }
            }
            save(&latest, &record)?;
            save(&s.directory.join("active-world.json"), &record)?;
            save(&s.directory.join("control.json"), &control)?;
            saved_head = w["head"].clone();
        }
        if let Some(task) = prefetch.as_ref() {
            if task.is_finished() {
                if let Some(t) = prefetch.take() {
                    if let Ok(Err(e)) = t.await {
                        report(live, "Prefetch paused", json!(e));
                    }
                }
            }
        }
        if !host
            && s.willing
            && load::<String>(&place(rt, &s.world).join("cached.json"))
                .ok()
                .as_deref()
                != w["head"].as_str()
            && prefetch.is_none()
            && w["candidate"]["device"] == s.device
        {
            let rt = rt.clone();
            let s = s.clone();
            let w = w.clone();
            prefetch = Some(tokio::spawn(async move {
                download_candidate(&rt, &s, &w).await
            }));
        }
        if !launched && w["phase"] == "open" && !stopping {
            let state: Value = load(&rt.root.join("state.json"))?;
            let memory = state["settings"]["memory"].as_u64().unwrap_or(4096) as u32;
            crate::launch_profile_session(
                rt.clone(),
                app.clone().ok_or("Attached game closed")?,
                s.profile.clone(),
                "UnboxPlayer".into(),
                memory,
                false,
                Some("client".into()),
                Some(s.directory.clone()),
            )?;
            launched = true;
        }
        if host {
            let game_room: Value = load(&s.directory.join("room.json")).unwrap_or_default();
            if game_room["world"] == s.world && game_room["epoch"] == epoch {
                if let Some(room) = game_room["room"].as_str() {
                    let key = format!("{}/{}", room, game_room["relay"].as_str().unwrap_or(""));
                    if key != route {
                        if api(
                            rt,
                            "route",
                            json!({"world":s.world,"epoch":epoch,"room":room,"relay":game_room["relay"]}),
                        )
                        .await
                        .is_ok()
                        {
                            route = key;
                        }
                    }
                }
            }
            let event: Value = load(&s.directory.join("event.json")).unwrap_or_default();
            if event["epoch"] == epoch
                && event["folder"] == folder
                && event.to_string() != processed
            {
                let finished = event["event"] == "closed";
                let src = if finished {
                    Some(root.join(&folder))
                } else if event["event"] == "checkpoint" {
                    event["checkpoint"].as_str().and_then(|n| {
                        n.strip_prefix("checkpoint-")
                            .and_then(|u| id(u).ok())
                            .map(|_| s.directory.join(n))
                    })
                } else {
                    None
                };
                if let Some(src) = src {
                    report(live, "Syncing…", w["saved"].clone());
                    let parent = saved_head.as_str().map(str::to_owned);
                    let prepared = stage(
                        rt,
                        &s.world,
                        &s.profile,
                        &s.environment,
                        epoch,
                        parent,
                        src.clone(),
                        finished,
                    )
                    .await;
                    let p = match prepared {
                        Ok(p) => p,
                        Err(e) => {
                            report(live, "Save pending", json!(e));
                            tokio::time::sleep(Duration::from_secs(5)).await;
                            continue;
                        }
                    };
                    let done = loop {
                        match upload(rt, &p).await {
                            Ok(receipt) => break receipt,
                            Err(e) => {
                                report(live, "Save pending", json!(e));
                                let state = rx.borrow().clone();
                                if state["epoch"].as_i64().is_some_and(|v| v != epoch) {
                                    return Err(
                                        "World history changed. Your local copy is retained."
                                            .into(),
                                    );
                                }
                                if !finished && state["phase"] == "recovery" {
                                    return Err(
                                        "Hosting lease expired. Your local copy is retained."
                                            .into(),
                                    );
                                }
                                tokio::time::sleep(Duration::from_secs(6)).await;
                            }
                        }
                    };
                    saved_head = done["head"].clone();
                    processed = event.to_string();
                    save(&s.directory.join("saved.json"), &done)?;
                    report(live, "Saved", done);
                    if finished {
                        break;
                    }
                    // Only the immutable checkpoint produced for this acknowledged save is disposable.
                    if src.starts_with(&s.directory) {
                        fs::remove_dir_all(src).map_err(err)?
                    }
                }
            }
        }
        let job = rt.job.lock().unwrap().clone();
        if launched && job["busy"] != true {
            if host {
                api(rt, "abort", json!({"world":s.world,"epoch":epoch})).await?;
                report(
                    live,
                    "Recovery required",
                    json!({"saved":w["saved"],"reason":job["error"]}),
                );
            }
            break;
        }
        if stopping && !host {
            break;
        }
        let blocked = load::<Value>(&s.directory.join("save-status.json")).unwrap_or_default();
        if host
            && blocked["world"] == s.world
            && blocked["epoch"] == epoch
            && blocked["blocked"] == true
        {
            report(live, "Game paused: save failed", blocked["reason"].clone());
        } else if !host || saved_head.is_null() || processed.is_empty() {
            report(
                live,
                if stopping {
                    "Saving before leaving…"
                } else if host {
                    "Hosting"
                } else if w["phase"] == "sleep" {
                    "Waiting for an available host"
                } else {
                    "Switching host…"
                },
                w["saved"].clone(),
            );
        }
        tokio::time::sleep(Duration::from_millis(700)).await;
    }
    Ok(())
}
fn host_record(rt: &Runtime, world: &str, scope: &str) -> Option<Value> {
    load::<Value>(&place(rt, world).join("latest-host.json"))
        .ok()
        .filter(|r| r["scope"] == scope && r["finished"] == false)
}
fn final_event(record: &Value, world: &str) -> bool {
    let Some(dir) = record["session"].as_str() else {
        return false;
    };
    load::<Value>(&Path::new(dir).join("event.json")).is_ok_and(|v| {
        v["event"] == "closed"
            && v["world"] == world
            && v["epoch"] == record["epoch"]
            && v["folder"] == record["folder"]
    })
}
fn record_path(rt: &Runtime, r: &Value, world: &str) -> Result<PathBuf> {
    let folder = field(r, "folder")?;
    if !folder.starts_with(&format!(".unbox-shared-{world}-"))
        || !snapshot::portable(folder)
        || folder.contains('/')
    {
        return Err("Invalid local world folder".into());
    }
    Ok(profile_worlds::saves(rt, field(r, "profile")?)?.join(folder))
}
fn pending(rt: &Runtime, world: &str) -> Vec<Pending> {
    let mut out = vec![];
    if let Ok(entries) = fs::read_dir(place(rt, world).join("pending")) {
        for e in entries.flatten() {
            if let Ok(p) = load::<Pending>(&e.path()) {
                out.push(p)
            }
        }
    }
    out
}
async fn retry_pending(rt: &Runtime, world: &str, scope: &str) -> Result<Value> {
    static RETRY: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = RETRY.lock().await;
    if active()
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|l| l.lock().unwrap().session.world == world)
    {
        return Err("The active session is retrying this save".into());
    }
    if load::<String>(&place(rt, world).join("save-scope.json"))
        .ok()
        .as_deref()
        != Some(scope)
    {
        return Err("Sign in to the account that saved this world".into());
    }
    let intent = place(rt, world).join("capture.json");
    if intent.is_file() {
        let a: Value = load(&intent)?;
        stage(
            rt,
            &world,
            field(&a, "profile")?,
            field(&a, "environment")?,
            a["epoch"].as_i64().ok_or("Missing epoch")?,
            a["parent"].as_str().map(str::to_owned),
            PathBuf::from(field(&a, "source")?),
            a["finished"] == true,
        )
        .await?;
    }
    let mut queue = pending(rt, world);
    queue.sort_by_key(|p| p.finished);
    let mut result = Value::Null;
    for p in queue {
        if !p.finished && host_record(rt, world, scope).is_some_and(|r| final_event(&r, world)) {
            // Only an acknowledged checkpoint becomes the final snapshot's parent.
            if let Ok(r) = api(rt, "revision", json!({"world":world,"revision":p.revision})).await {
                if r["manifest"] == p.manifest {
                    result = finish_upload(rt, &p, json!({"head":p.revision,"saved":r["saved"]}))?;
                }
            }
        } else {
            result = upload(rt, &p).await?
        }
    }
    if let Some(r) = host_record(rt, &world, &scope).filter(|r| final_event(r, &world)) {
        let p = stage(
            rt,
            &world,
            field(&r, "profile")?,
            field(&r, "environment")?,
            r["epoch"].as_i64().ok_or("Missing epoch")?,
            r["parent"].as_str().map(str::to_string),
            record_path(rt, &r, &world)?,
            true,
        )
        .await?;
        result = upload(rt, &p).await?;
        for older in pending(rt, world)
            .into_iter()
            .filter(|old| !old.finished && old.epoch == p.epoch)
        {
            let _ = fs::remove_file(pending_dir(rt, &older));
        }
    }
    if result.is_null() {
        return Err("No pending world save".into());
    }
    save(
        &place(rt, world).join("last.json"),
        &json!({"status":"Saved","detail":result}),
    )?;
    Ok(result)
}
#[tauri::command]
pub async fn shared_world(
    rt: tauri::State<'_, Runtime>,
    app: tauri::AppHandle,
    op: String,
    args: Value,
) -> Result<Value> {
    let rt = rt.inner();
    let profile = args["profile"].as_str().unwrap_or("");
    if op == "list" {
        let mut value = api(rt, "list", json!({})).await?;
        let life = active().lock().unwrap().clone();
        let scope = social::collaboration_scope(rt).await?;
        for w in value["worlds"].as_array_mut().into_iter().flatten() {
            if let Some(world) = w["id"].as_str().map(str::to_owned) {
                let dir = place(rt, &world);
                if let Ok(source) = load::<Value>(&dir.join("source.json")) {
                    if source["profile"] == profile && source["scope"] == scope {w["sourceFolder"] = source["folder"].clone();}
                }
                w["allowHost"] = json!(load::<String>(&dir.join("host-consent.json")).ok().as_ref() == Some(&scope));
                let queue = pending(rt, &world);
                let record = host_record(rt, &world, &scope);
                let own =
                    load::<String>(&dir.join("save-scope.json")).ok().as_deref() == Some(&scope);
                w["retry"] = json!(
                    own && (!queue.is_empty()
                        || dir.join("capture.json").is_file()
                        || record.as_ref().is_some_and(|r| final_event(r, &world)))
                );
                let mut epochs: Vec<i64> = fs::read_dir(dir.join("retained"))
                    .into_iter()
                    .flatten()
                    .filter_map(|file| load::<Value>(&file.ok()?.path()).ok())
                    .filter(|r| r["scope"] == scope)
                    .filter_map(|r| r["epoch"].as_i64())
                    .collect();
                epochs.extend(record.as_ref().and_then(|r| r["epoch"].as_i64()));
                epochs.sort_unstable();
                epochs.dedup();
                w["localCopies"] = json!(epochs);
                w["review"] = json!(crate::collaboration::pending(
                    rt,
                    &scope,
                    &w["pack"]["addons"]
                ));
                w["last"] = if own {
                    load(&dir.join("last.json")).unwrap_or(Value::Null)
                } else {
                    Value::Null
                };
                if own
                    && w["retry"] == true
                    && life.is_none()
                    && record
                        .as_ref()
                        .is_some_and(|r| final_event(r, &world) && r["epoch"] == w["epoch"])
                {
                    static ATTEMPT: OnceLock<Mutex<BTreeMap<String, u64>>> = OnceLock::new();
                    let mut tried = ATTEMPT.get_or_init(Default::default).lock().unwrap();
                    if clock().saturating_sub(*tried.get(&world).unwrap_or(&0)) > 60_000 {
                        tried.insert(world.clone(), clock());
                        let rt = rt.clone();
                        let scope = scope.clone();
                        tokio::spawn(async move {
                            if let Err(e) = retry_pending(&rt, &world, &scope).await {
                                let _ = save(
                                    &place(&rt, &world).join("last.json"),
                                    &json!({"status":"Shared world paused","detail":e}),
                                );
                            }
                        });
                    }
                }
            }
        }
        if let Some(l) = life {
            let l = l.lock().unwrap();
            if l.session.scope == scope {
                value["local"] = json!({"world":l.session.world,"report":l.report});
            }
        }
        return Ok(value);
    }
    if op == "share" {
        if rt.job.lock().unwrap()["busy"] == true {
            return Err("Close Minecraft before sharing".into());
        }
        let name = field(&args, "folder")?;
        if name.starts_with('.') || name.contains('/') || !snapshot::portable(name) {
            return Err("Invalid world folder".into());
        }
        let source = profile_worlds::saves(rt, profile)?.join(name);
        {
            let _lock = snapshot::closed_world(&source)?;
            let meta = profile_worlds::details(&source.join("level.dat"))
                .ok_or("Cannot read the saved world")?;
            let account = crate::auth::restore_account(rt, &Value::Null)?;
            let owner = Uuid::parse_str(field(&account, "uuid")?).map_err(err)?;
            let owned = if let Some(words) = meta.owner {
                words
                    .iter()
                    .flat_map(|word| word.to_be_bytes())
                    .eq(owner.as_bytes().iter().copied())
            } else {
                ["players/data", "playerdata"]
                    .iter()
                    .any(|sub| source.join(sub).join(format!("{owner}.dat")).is_file())
            };
            if !owned {
                return Err("Share this world using its original player account".into());
            }
        }
        let (env, mut pack) = pack_identity(rt, profile)?;
        if pack["custom"] == true {
            pack["addons"] = crate::collaboration::prepare_snapshot(
                rt,
                &social::collaboration_scope(rt).await?,
                profile,
            )
            .await?;
            if pack_identity(rt, profile)?.0 != env {
                return Err("Profile changed during sharing. Retry.".into());
            }
        }
        let scope = social::collaboration_scope(rt).await?;
        let reference = crate::profile_dir(rt, profile)?
            .join(".unbox-share-attempts")
            .join(snapshot::digest(format!("{scope}/{name}").as_bytes()));
        let world = if let Ok(prior) = load::<String>(&reference) {
            id(&prior)?;
            prior
        } else {
            let w = Uuid::new_v4().to_string();
            save(&reference, &w)?;
            w
        };
        save(&place(rt,&world).join("source.json"), &json!({"profile":profile,"scope":scope,"folder":name}))?;
        if let Ok(initial) = load::<Value>(&place(rt, &world).join("initial-commit.json")) {
            return Ok(json!({"world":world,"head":initial["head"]}));
        }
        save(&place(rt, &world).join("save-scope.json"), &scope)?;
        let p = match pending(rt, &world)
            .into_iter()
            .find(|p| p.epoch == 1 && p.finished)
        {
            Some(p) => p,
            None => stage(rt, &world, profile, &env, 1, None, source, true).await?,
        };
        api(
            rt,
            "create",
            json!({"world":world,"environment":env,"name":name,"pack":pack}),
        )
        .await?;
        let result = upload(rt, &p).await?;
        return Ok(json!({"world":world,"head":result["head"]}));
    }
    let world = id(field(&args, "world")?)?.to_owned();
    match op.as_str() {
        "invite" => {
            api(
                rt,
                "invite",
                json!({"world":world,"person":args["person"],"canHost":args["canHost"]}),
            )
            .await
        }
        "deviceHost" => {
            let scope = social::collaboration_scope(rt).await?;
            let allowed = args["willing"].as_bool().ok_or("Choose a hosting preference")?;
            save(&place(rt, &world).join("host-consent.json"), &allowed.then_some(scope))?;
            Ok(json!({"allowHost":allowed}))
        }
        "enable-address" => {
            if rt.job.lock().unwrap()["busy"] == true {return Err("Close the current game before enabling Coreless".into());}
            let result=api(rt,"enable-address",json!({"world":world})).await?;
            start_session(rt,Some(app),profile,world,Some(true),None).await?;
            Ok(result)
        }
        "members" => api(rt, "members", json!({"world":world})).await,
        "removeMember" => {
            api(
                rt,
                "removeMember",
                json!({"world":world,"person":args["person"]}),
            )
            .await
        }
        "recover" => {
            api(
                rt,
                "recover",
                json!({"world":world,"parent":args["parent"],"revision":Uuid::new_v4()}),
            )
            .await
        }
        "localCopy" => {
            let scope = social::collaboration_scope(rt).await?;
            let epoch = args["epoch"].as_i64().ok_or("Choose a local session")?;
            let r = host_record(rt, &world, &scope)
                .filter(|r| r["epoch"] == epoch)
                .or_else(|| {
                    load::<Value>(&place(rt, &world).join("retained").join(epoch.to_string()))
                        .ok()
                        .filter(|r| r["scope"] == scope)
                })
                .ok_or("Local recovery data unavailable")?;
            let src = record_path(rt, &r, &world)?;
            let root = profile_worlds::saves(rt, profile)?;
            let env = field(&r, "environment")?.to_string();
            let cache = cache(rt);
            tokio::task::spawn_blocking(move || {
                let _lock = snapshot::closed_world(&src)?;
                let (m, _) = snapshot::capture(&src, &cache, &env, None, None)?;
                let name = format!("Recovered-{}", &Uuid::new_v4().to_string()[..8]);
                snapshot::restore(&cache, &m, &env, &root.join(&name))?;
                Ok(json!({"folder":name}))
            })
            .await
            .map_err(err)?
        }
        "retry" => {
            let scope = social::collaboration_scope(rt).await?;
            retry_pending(rt, &world, &scope).await
        }
        "retryGameSave" => {
            let scope = social::collaboration_scope(rt).await?;
            let live = active()
                .lock()
                .unwrap()
                .clone()
                .ok_or("Shared world session ended")?;
            let l = live.lock().unwrap();
            if l.session.world != world || l.session.scope != scope {
                return Err("World session changed".into());
            }
            save(
                &l.session.directory.join("retry.json"),
                &json!({"at":clock()}),
            )?;
            Ok(Value::Null)
        }
        "stop" => {
            if let Some(l) = active().lock().unwrap().as_ref() {
                let mut l = l.lock().unwrap();
                if l.session.world == world {
                    l.stop = true;
                }
            }
            Ok(Value::Null)
        }
        "play" => {
            if rt.job.lock().unwrap()["busy"] == true {
                return Err("Close the current game before joining a shared world".into());
            }
            start_session(rt,Some(app),profile,world,Some(args["willing"]==true),None).await?;
            Ok(Value::Null)
        }
        _ => Err("Unknown shared world action".into()),
    }
}

pub(crate) async fn join_address(rt: &Runtime, address: &str, game: &Path) -> Result<Value> {
    let (world, nonce) = address.split_once('/').ok_or("Invalid world address")?;
    id(nonce)?;
    let lookup = if let Some(number) = world.strip_prefix("w") {
        json!({"number":number.parse::<u64>().map_err(err)?})
    } else {
        json!({"world":id(world)?})
    };
    let route = api(rt, "resolve-address", lookup).await?;
    let world = id(field(&route, "world")?)?.to_owned();
    if route["phase"] == "recovery" {
        return Err("The owner must review recovery in Worlds".into());
    }
    if route["phase"] == "sleep" {
        let scope = social::collaboration_scope(rt).await?;
        let allowed = load::<String>(&place(rt, &world).join("host-consent.json")).ok();
        if route["canHost"] != true || allowed.as_ref() != Some(&scope) {
            return Err("World is asleep. An authorized member can enable Allow this device to host in Worlds and join again.".into());
        }
    }
    let job = rt.job.lock().unwrap().clone();
    let profile = field(&job, "profileId")?;
    if job["stage"] != "Playing" {
        return Err("Game session ended".into());
    }
    start_session(rt, None, profile, world, None, Some((game, nonce))).await?;
    Ok(json!({"ok":true}))
}
async fn start_session(
    rt: &Runtime,
    app: Option<tauri::AppHandle>,
    profile: &str,
    world: String,
    willing: Option<bool>,
    attached: Option<(&Path, &str)>,
) -> Result<()> {
    let scope = social::collaboration_scope(rt).await?;
    let (profile, env, stock, scope) = if attached.is_some() {
        let data = api(rt, "list", json!({})).await?;
        let row = data["worlds"]
            .as_array()
            .and_then(|rows| rows.iter().find(|r| r["id"] == world))
            .ok_or("World membership required")?;
        let (env, _) = pack_identity(rt, profile)?;
        if row["environment"] != env
            || !crate::collaboration::pending(rt, &scope, &row["pack"]["addons"]).is_empty()
        {
            return Err(
                "Open this world in Worlds to review and prepare its matching profile".into(),
            );
        }
        (
            profile.to_owned(),
            env,
            row["pack"]["custom"] != true,
            scope,
        )
    } else {
        playback_profile(rt, profile, &world).await?
    };
    let consent = place(rt, &world).join("host-consent.json");
    let willing = if let Some(allowed) = willing {
        save(&consent, &if allowed { Some(&scope) } else { None })?;
        allowed
    } else {
        load::<String>(&consent).ok().as_ref() == Some(&scope)
    };
    let dir = place(rt, &world)
        .join("sessions")
        .join(Uuid::new_v4().to_string());
    let s = Session {
        world: world.clone(),
        profile: profile.to_owned(),
        environment: env,
        scope,
        device: device(rt)?,
        willing,
        stock,
        directory: dir.clone(),
    };
    let l = Arc::new(Mutex::new(Live {
        session: s.clone(),
        report: json!({"status":"Preparing…"}),
        stop: false,
    }));
    {
        let mut slot = active().lock().unwrap();
        if slot.is_some() {
            return Err("Another shared world session is active".into());
        }
        if let Some((game, nonce)) = attached {
            save(
                &game.join("unbox-coreless-session.json"),
                &json!({"nonce":nonce,"directory":dir}),
            )?;
        }
        *slot = Some(l.clone());
    }
    let rt = rt.clone();
    tokio::spawn(async move {
        let result = play_loop(&rt, app, &l).await;
        if let Err(e) = result {
            if let Ok(control) = load::<Value>(&s.directory.join("control.json")) {
                if let Some(epoch) = control["epoch"].as_i64() {
                    let _ = api(&rt, "abort", json!({"world":world,"epoch":epoch})).await;
                }
            }
            report(&l, "Shared world paused", json!(e));
        }
        let last = l.lock().unwrap().report.clone();
        let _ = save(&place(&rt, &world).join("last.json"), &last);
        let _ = api(&rt, "leave", json!({"world":world})).await;
        active().lock().unwrap().take();
    });
    Ok(())
}

#[cfg(test)]
mod pack_tests {
    use super::*;
    use std::io::Write;
    struct Setup {
        _temp: tempfile::TempDir,
        rt: Runtime,
    }
    impl Setup {
        fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let rt = Runtime {
                root: temp.path().into(),
                resources: PathBuf::from(env!("CARGO_MANIFEST_DIR")),
                job: Default::default(),
                auth: Default::default(),
                social: Default::default(),
            };
            Self { _temp: temp, rt }
        }
        fn profile(&self, removed: &[&str]) -> (String, PathBuf) {
            let id = Uuid::new_v4().to_string();
            let path = crate::profile_dir(&self.rt, &id).unwrap();
            let p = json!({"id":id,"name":"Player profile","version":"26.3","loader":"fabric","channel":"beta","sharedWorldId":"fixture","removedOfficialMods":removed});
            save(&path.join("profile.json"), &p).unwrap();
            fs::create_dir(path.join("mods")).unwrap();
            (id, path)
        }
    }
    fn write_jar(path: &Path, name: &str) {
        let mut zip = zip::ZipWriter::new(fs::File::create(path).unwrap());
        zip.start_file("fabric.mod.json", zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(
            json!({"schemaVersion":1,"id":name,"name":name,"version":"1"})
                .to_string()
                .as_bytes(),
        )
        .unwrap();
        zip.finish().unwrap();
    }
    #[tokio::test]
    async fn approved_snapshot_uses_isolated_profile_and_retry_preserves_sources() {
        let f = Setup::new();
        let rt = &f.rt;
        let world = Uuid::new_v4().to_string();
        let (guest, guest_dir) = f.profile(&[]);
        let (host, host_dir) = f.profile(&["unbox-capes"]);
        let (stock, stock_info) = pack_identity(rt, &guest).unwrap();
        assert_eq!(stock_info["custom"], false);
        let official = guest_dir.join("mods/unbox-capes.jar");
        fs::copy(rt.resources.join("resources/unbox-capes.jar"), &official).unwrap();
        assert_eq!(pack_identity(rt, &guest).unwrap().0, stock);
        write_jar(&official, "replaced");
        assert!(pack_identity(rt, &guest)
            .unwrap_err()
            .contains("differs from its pinned version"));
        fs::remove_file(official).unwrap();
        let (removed, removal) = pack_identity(rt, &host).unwrap();
        assert_ne!(removed, stock);
        assert_eq!(removal["removed"], json!(["unbox-capes"]));
        let stale = host_dir.join("mods/old-official.jar");
        save(
            &host_dir.join("unbox-performance-lock.json"),
            &json!([{"filename":"old-official.jar"}]),
        )
        .unwrap();
        write_jar(&stale, "retired");
        assert!(pack_identity(rt, &host)
            .unwrap_err()
            .contains("previous official mod"));
        fs::remove_file(stale).unwrap();
        let jar = host_dir.join("mods/private.jar");
        write_jar(&jar, "private");
        let hash = catalog::hash(&jar).unwrap();
        let size = jar.metadata().unwrap().len();
        let (env, mut pack) = pack_identity(rt, &host).unwrap();
        assert_ne!(env, removed);
        assert_eq!(pack["custom"], true);
        pack["addons"] = json!({"mods":[],"external":[{"source":"unverified","name":"private.jar","sha512":hash,"size":size}]});
        let entry = json!({"id":world,"environment":env,"pack":pack,"name":"Cold world"});
        let pointer = place(rt, &world).join("playback-profile.json");
        assert!(resolve_playback(rt, "account-b", &host, &world, &entry)
            .await
            .unwrap_err()
            .contains("Review"));
        assert!(!pointer.exists()); // even an already installed identical mod requires approval
        save(
            &rt.root.join("collaboration-approvals-account-a.json"),
            &json!({hash.clone():true}),
        )
        .unwrap();
        assert!(resolve_playback(rt, "account-b", &guest, &world, &entry)
            .await
            .unwrap_err()
            .contains("Review"));
        let cache = rt.root.join("community-mod-cache");
        fs::create_dir_all(&cache).unwrap();
        fs::copy(&jar, cache.join(format!("{hash}.jar"))).unwrap();
        let mut malformed = entry.clone();
        malformed["environment"] = json!("f".repeat(64));
        assert!(
            resolve_playback(rt, "account-a", &guest, &world, &malformed)
                .await
                .unwrap_err()
                .contains("restore the pinned")
        );
        assert!(!pointer.exists());
        assert_eq!(fs::read_dir(rt.root.join("profiles")).unwrap().count(), 2);
        let (ready, actual, is_stock) = resolve_playback(rt, "account-a", &guest, &world, &entry)
            .await
            .unwrap();
        assert!(!is_stock);
        assert_eq!(actual, env);
        assert_ne!(ready, guest);
        assert_ne!(ready, host);
        assert_eq!(load::<String>(&pointer).unwrap(), ready);
        assert_eq!(
            fs::read(
                crate::profile_dir(rt, &ready)
                    .unwrap()
                    .join("mods/private.jar")
            )
            .unwrap(),
            fs::read(&jar).unwrap()
        );
        assert!(guest_dir.join("mods").read_dir().unwrap().next().is_none());
        assert_eq!(
            resolve_playback(rt, "account-a", &guest, &world, &entry)
                .await
                .unwrap()
                .0,
            ready
        );
        assert_eq!(
            resolve_playback(rt, "account-a", &host, &world, &entry)
                .await
                .unwrap()
                .0,
            host
        );
        let (_, info) = pack_identity(rt, &ready).unwrap();
        assert_eq!(info["removed"], removal["removed"]);
    }

    #[tokio::test]
    #[ignore = "Fetches pinned public Modrinth release through the native catalog"]
    async fn public_modrinth_world_restores_on_cold_device() {
        let host = Setup::new();
        let guest = Setup::new();
        let (h, _) = host.profile(&[]);
        let (g, _) = guest.profile(&[]);
        let w = Uuid::new_v4().to_string();
        let plan =
            catalog::make_plan_version(&host.rt, &h, "Mods", "EsAfCjCV", Some("PHjDtQay".into()))
                .await
                .unwrap();
        catalog::install(&host.rt, field(&plan, "token").unwrap())
            .await
            .unwrap();
        let (env, mut pack) = pack_identity(&host.rt, &h).unwrap();
        assert_eq!(pack["custom"], true);
        let addons = crate::collaboration::prepare_snapshot(&host.rt, "fixture", &h)
            .await
            .unwrap();
        assert!(addons["mods"]
            .as_array()
            .unwrap()
            .iter()
            .any(|e| e["versionId"] == "PHjDtQay"));
        assert!(crate::collaboration::pending(&guest.rt, "guest", &addons).is_empty());
        pack["addons"] = addons;
        let entry = json!({"id":w,"name":"Public pack","environment":env,"pack":pack});
        let (ready, pinned, _) = resolve_playback(&guest.rt, "guest", &g, &w, &entry)
            .await
            .unwrap();
        assert_ne!(ready, g);
        assert_eq!(pinned, env);
        assert_eq!(pack_identity(&guest.rt, &ready).unwrap().0, env);
    }
}
