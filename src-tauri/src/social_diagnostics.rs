// Only allowlisted metadata reaches this local, size-bounded log. Never serialize a request body.
use serde_json::{json, Value};
use std::{fs, io::Write, path::Path, sync::Mutex, time::{SystemTime, UNIX_EPOCH}};
static WRITE: Mutex<()> = Mutex::new(());
fn id(v: &Value) -> Value {
    v.as_str().and_then(|s| uuid::Uuid::parse_str(s).ok()).map(|v| json!(v.to_string())).unwrap_or(Value::Null)
}
pub(crate) fn offer(v: &Value) -> Value {
    let rows=v["candidates"].as_array();
    json!({"present":v.is_object(),"count":rows.map(Vec::len),
        "udp":rows.map(|r|r.iter().filter(|c|c["kind"]=="udp").count()),
        "tcp":rows.map(|r|r.iter().filter(|c|c["kind"]=="tcp").count()),
        "tcpPunch":rows.map(|r|r.iter().filter(|c|c["kind"]=="tcp-punch").count())})
}
pub(crate) fn request(path: &str, body: &Value) -> Value {
    let mut event=json!({"event":"request","endpoint":path,"request":uuid::Uuid::new_v4().to_string()});
    if matches!(path,"invites/transport"|"invites/relay"|"invites/dismiss") {event["invite"]=id(&body["id"]);}
    if path=="invites/transport" {
        event["attempt"]=id(&body["attempt"]);
        event["side"]=match body["side"].as_str(){Some("host")=>json!("host"),Some("guest")=>json!("guest"),_=>Value::Null};
        event["offer"]=offer(&body["offer"]);
    }
    if matches!(path,"room"|"invites/send") {event["room"]=id(&body["room"]["id"]);event["closingRoom"]=json!(body["room"].is_null());}
    event
}
pub(crate) fn server_error(value: &Value) -> &'static str {
    match value["error"].as_str().unwrap_or("") {
        "Invitation expired"=>"invitation_expired",
        "Invitation grant expired"=>"grant_expired",
        "Connection attempt expired"=>"attempt_expired",
        "Transport unavailable"=>"transport_unavailable",
        "Invalid transport offer"=>"invalid_offer",
        "Invalid transport candidate"=>"invalid_candidate",
        "Invalid transport address"|"Invalid transport IPv4"|"Invalid transport IPv6"=>"invalid_address",
        "Sign in to Unbox friends again"=>"authentication_required",
        "Only accepted friends can be invited"=>"friendship_required",
        _=>"http_error"
    }
}
pub(crate) fn mailbox(result: &Value, world: &Value, bridge: &'static str) -> Value {
    let mut invites:Vec<Value>=result["invites"].as_array().into_iter().flatten().take(128).map(|i|{
        let t=&i["room"]["transport"];
        json!({"invite":id(&i["id"]),"room":id(&i["room"]["id"]),"expires":i["expires"].as_u64(),
            "attempt":id(&t["attempt"]),"created":t["created"].as_u64(),"guest":offer(&t["guest"]),"host":offer(&t["host"]),"relayRequested":i["relay_requested"]==1})
    }).collect();
    invites.sort_by_key(|v|v["invite"].as_str().unwrap_or("").to_owned());
    json!({"event":"mailbox","bridge":bridge,"hosting":world["room"].is_object(),"invites":invites})
}
pub(crate) fn append(root: &Path, mut event: Value) {
    let Ok(_guard)=WRITE.lock() else{return};
    let dir=root.join("logs");if fs::create_dir_all(&dir).is_err(){return}
    let file=dir.join("unbox-signaling.jsonl");
    if fs::metadata(&file).map(|m|m.len()>=1_048_576).unwrap_or(false){
        let previous=dir.join("unbox-signaling.previous.jsonl");let _=fs::remove_file(&previous);
        if fs::rename(&file,&previous).is_err(){return}
    }
    event["schema"]=json!(1);event["clientVersion"]=json!(env!("CARGO_PKG_VERSION"));event["diagnosticsRevision"]=json!("signaling-1");
    event["at"]=json!(SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis() as u64);
    let mut options=fs::OpenOptions::new();options.create(true).append(true);
    #[cfg(unix)]{use std::os::unix::fs::OpenOptionsExt;options.mode(0o600);}
    if let Ok(mut f)=options.open(file){let _=writeln!(f,"{event}");}
}
#[cfg(test)]
mod tests {
 use super::*;
 #[test] fn metadata_does_not_include_secrets_or_addresses(){
  let b=json!({"id":uuid::Uuid::new_v4().to_string(),"attempt":uuid::Uuid::new_v4().to_string(),"side":"guest","joinSecret":"DO_NOT_LOG","token":"DO_NOT_LOG","offer":{"candidates":[{"kind":"udp","host":"203.0.113.5","port":54321,"slot":0,"range":0}]}});
  let v=request("invites/transport",&b);assert_eq!(v["offer"]["count"],1);
  for private in ["DO_NOT_LOG","203.0.113.5","54321"]{assert!(!v.to_string().contains(private));}
  assert_eq!(server_error(&json!({"error":"DO_NOT_LOG"})),"http_error");
  let m=mailbox(&json!({"invites":[{"id":b["id"],"join_secret":"DO_NOT_LOG","room":{"name":"DO_NOT_LOG","transport":{"guest":b["offer"]}}}]}),&Value::Null,"stale");
  assert!(!m.to_string().contains("DO_NOT_LOG"));assert!(!m.to_string().contains("203.0.113.5"));
 }
 #[test] fn rotation_keeps_only_two_bounded_logs(){
  let root=std::env::temp_dir().join(format!("unbox-signal-test-{}",uuid::Uuid::new_v4()));fs::create_dir_all(root.join("logs")).unwrap();
  fs::write(root.join("logs/unbox-signaling.jsonl"),vec![b' ';1_048_576]).unwrap();
  append(&root,json!({"event":"test"}));assert!(root.join("logs/unbox-signaling.previous.jsonl").exists());
  assert!(fs::metadata(root.join("logs/unbox-signaling.jsonl")).unwrap().len()<512);fs::remove_dir_all(root).unwrap();
 }
}
