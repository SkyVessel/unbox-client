//! Native ICE discovers all usable interfaces even when the webview is routed through a VPN.
#[path = "party_lan.rs"]
pub mod lan;
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Arc, OnceLock},
    time::Duration,
};
use tokio::sync::Mutex;
use webrtc::{
    api::APIBuilder,
    data_channel::RTCDataChannel,
    ice_transport::ice_server::RTCIceServer,
    peer_connection::{
        configuration::RTCConfiguration, sdp::session_description::RTCSessionDescription,
        RTCPeerConnection,
    },
};
pub type Events = Arc<dyn Fn(Value) + Send + Sync>;
struct Peer {
    pc: Arc<RTCPeerConnection>,
    lan: Arc<lan::Link>,
    channel: Arc<Mutex<Option<Arc<RTCDataChannel>>>>,
}
static PEERS: OnceLock<Mutex<HashMap<String, Arc<Peer>>>> = OnceLock::new();
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

async fn wire(
    dc: Arc<RTCDataChannel>,
    slot: Arc<Mutex<Option<Arc<RTCDataChannel>>>>,
    events: Events,
    lan: Arc<lan::Link>,
    pc: std::sync::Weak<RTCPeerConnection>,
) {
    if dc.label() != "unbox-party" || slot.lock().await.is_some() {
        let _ = dc.close().await;
        return;
    }
    *slot.lock().await = Some(dc.clone());
    let opened = events.clone();
    let bridge = lan.clone();
    let active = dc.clone();
    dc.on_open(Box::new(move || {
        Box::pin(async move {
            tokio::spawn(bridge.run(active, pc));
            opened(json!({"type":"open"}));
        })
    }));
    let closed = events.clone();
    let end = lan.clone();
    dc.on_close(Box::new(move || {
        end.close();
        let closed = closed.clone();
        Box::pin(async move {
            closed(json!({"type":"close"}));
        })
    }));
    dc.on_message(Box::new(move |msg| {
        let sink = events.clone();
        let lan = lan.clone();
        Box::pin(async move {
            if !msg.is_string {
                lan.control(&msg.data);
                return;
            }
            if msg.is_string && msg.data.len() <= 65000 {
                if let Ok(s) = std::str::from_utf8(&msg.data) {
                    sink(json!({"type":"message","data":s}));
                }
            }
        })
    }));
}
impl Peer {
    async fn describe(&self, remote: Option<&str>, events: Events) -> Result<String, String> {
        let slot = self.channel.clone();
        let bridge = self.lan.clone();
        let pc = Arc::downgrade(&self.pc);
        let local = if let Some(sdp) = remote {
            self.pc.on_data_channel(Box::new(move |dc| {
                let slot = slot.clone();
                let sink = events.clone();
                let bridge = bridge.clone();
                let pc = pc.clone();
                Box::pin(async move {
                    if dc.label() == lan::STREAM {
                        bridge.incoming(dc).await
                    } else {
                        wire(dc, slot, sink, bridge, pc).await
                    }
                })
            }));
            self.pc
                .set_remote_description(RTCSessionDescription::offer(sdp.to_string()).map_err(err)?)
                .await
                .map_err(err)?;
            self.pc.create_answer(None).await.map_err(err)?
        } else {
            wire(
                self.pc
                    .create_data_channel("unbox-party", None)
                    .await
                    .map_err(err)?,
                slot,
                events,
                bridge,
                pc,
            )
            .await;
            self.pc.create_offer(None).await.map_err(err)?
        };
        let mut done = self.pc.gathering_complete_promise().await;
        self.pc.set_local_description(local).await.map_err(err)?;
        let _ = tokio::time::timeout(Duration::from_secs(6), done.recv()).await;
        self.pc
            .local_description()
            .await
            .map(|d| d.sdp)
            .ok_or_else(|| "No local ICE description".into())
    }
}
pub async fn dispatch(
    op: &str,
    key: &str,
    data: Option<String>,
    events: Option<Events>,
) -> Result<String, String> {
    uuid::Uuid::parse_str(key).map_err(err)?;
    let peers = PEERS.get_or_init(Default::default);
    if op == "open" {
        let events = events.ok_or("Missing party listener")?;
        let pc = APIBuilder::new()
            .build()
            .new_peer_connection(RTCConfiguration {
                ice_servers: vec![RTCIceServer {
                    urls: vec!["stun:stun.l.google.com:19302".into()],
                    ..Default::default()
                }],
                ..Default::default()
            })
            .await
            .map_err(err)?;
        let peer = Arc::new(Peer {
            pc: Arc::new(pc),
            lan: lan::Link::new(data.is_none()),
            channel: Default::default(),
        });
        {
            let mut active = peers.lock().await;
            if active.len() >= 12 || active.contains_key(key) {
                drop(active);
                let _ = peer.pc.close().await;
                return Err("Too many party connections".into());
            }
            active.insert(key.to_string(), peer.clone());
        }
        let result = peer.describe(data.as_deref(), events).await;
        if result.is_err() {
            peers.lock().await.remove(key);
            let _ = peer.pc.close().await;
        }
        return result;
    }
    if op == "close" {
        let peer = peers.lock().await.remove(key);
        if let Some(peer) = peer {
            peer.lan.close();
            peer.pc.close().await.map_err(err)?;
        }
        return Ok(String::new());
    }
    let p = peers
        .lock()
        .await
        .get(key)
        .cloned()
        .ok_or("Party connection closed")?;
    let data = data.ok_or("Missing party data")?;
    match op {
        "answer" => {
            p.pc.set_remote_description(RTCSessionDescription::answer(data).map_err(err)?)
                .await
                .map_err(err)?
        }
        "send" if data.len() <= 65000 => {
            let dc = p
                .channel
                .lock()
                .await
                .clone()
                .ok_or("Party channel closed")?;
            dc.send_text(data).await.map_err(err)?;
        }
        _ => return Err("Invalid party operation".into()),
    }
    Ok(String::new())
}
#[tauri::command]
pub async fn party_rtc_open(
    key: String,
    data: Option<String>,
    events: tauri::ipc::Channel<Value>,
) -> Result<String, String> {
    dispatch(
        "open",
        &key,
        data,
        Some(Arc::new(move |v| {
            let _ = events.send(v);
        })),
    )
    .await
}
#[tauri::command]
pub async fn party_rtc(op: String, key: String, data: Option<String>) -> Result<String, String> {
    dispatch(&op, &key, data, None).await
}
