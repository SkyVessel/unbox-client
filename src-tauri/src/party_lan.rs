//! Advertise the host's integrated server to the guest's vanilla LAN detector.
use std::{
    net::{Ipv4Addr, Ipv6Addr, SocketAddr},
    path::Path,
    sync::{Arc, OnceLock},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::{TcpListener, TcpStream, UdpSocket},
    sync::{mpsc, watch, Semaphore},
    task::JoinHandle,
};
use webrtc::{
    data_channel::{data_channel_state::RTCDataChannelState, RTCDataChannel},
    peer_connection::RTCPeerConnection,
};

pub const STREAM: &str = "unbox-minecraft-lan-v1";
const CONTROL: &[u8] = b"unbox-lan-v1:";
const CHUNK: usize = 8192;
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct World {
    pid: u32,
    port: u16,
}
static WORLD: OnceLock<watch::Sender<Option<World>>> = OnceLock::new();
fn worlds() -> &'static watch::Sender<Option<World>> {
    WORLD.get_or_init(|| watch::channel(None).0)
}

// These messages are emitted by the integrated server, independent of the player's language.
fn world_change(line: &str) -> Option<Option<u16>> {
    let trimmed = line.trim();
    let message = if let Some(text) = trimmed
        .strip_prefix("<log4j:Message><![CDATA[")
        .and_then(|s| s.strip_suffix("]]></log4j:Message>"))
    {
        text
    } else {
        let (prefix, msg) = line.split_once("]: ")?;
        if !prefix.contains("/INFO") {
            return None;
        }
        msg
    };
    if let Some(port) = ["Started serving on ", "Published LAN server on port "]
        .iter()
        .find_map(|prefix| message.trim().strip_prefix(prefix))
    {
        return port.parse::<u16>().ok().filter(|n| *n > 0).map(Some);
    }
    if message
        .trim()
        .starts_with("Unpublishing integrated server (was on port ")
    {
        return Some(None);
    }
    matches!(
        message.trim(),
        "Stopping server" | "Stopping integrated server" | "Stopping!"
    )
    .then_some(None)
}
pub struct GameLog(JoinHandle<()>);
impl Drop for GameLog {
    fn drop(&mut self) {
        self.0.abort();
        worlds().send_replace(None);
    }
}
pub fn monitor(path: &Path, pid: u32) -> GameLog {
    let path = path.to_owned();
    worlds().send_replace(None);
    GameLog(tokio::spawn(async move {
        let Ok(mut f) = tokio::fs::File::open(path).await else {
            return;
        };
        let mut line = Vec::new();
        let mut overflow = false;
        let mut buf = [0; 8192];
        loop {
            match f.read(&mut buf).await {
                Ok(0) => tokio::time::sleep(Duration::from_millis(450)).await,
                Ok(n) => {
                    for &b in &buf[..n] {
                        if b == b'\n' {
                            if !overflow {
                                if let Some(port) = world_change(&String::from_utf8_lossy(&line)) {
                                    worlds().send_replace(port.map(|port| World { pid, port }));
                                }
                            }
                            line.clear();
                            overflow = false;
                        } else if line.len() < 8192 {
                            line.push(b)
                        } else {
                            overflow = true;
                        }
                    }
                }
                Err(_) => break,
            }
        }
    }))
}

// Never forward to a port that was reclaimed by another program after the world closed.
async fn listeners(w: World) -> Vec<SocketAddr> {
    #[cfg(windows)]
    let output = {
        use std::os::windows::process::CommandExt;
        let mut cmd = std::process::Command::new(
            std::path::Path::new(
                &std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into()),
            )
            .join("System32/netstat.exe"),
        );
        // Include dual-stack Java listeners (netstat lists these under TCPv6).
        cmd.creation_flags(0x08000000).arg("-ano");
        tokio::process::Command::from(cmd).output().await
    };
    #[cfg(not(windows))]
    let output = tokio::process::Command::new(if cfg!(target_os = "macos") {
        "/usr/sbin/lsof"
    } else {
        "lsof"
    })
    .args([
        "-nP",
        "-a",
        "-p",
        &w.pid.to_string(),
        "-iTCP",
        "-sTCP:LISTEN",
        "-Fnt",
    ])
    .output()
    .await;
    let Ok(out) = output else { return Vec::new() };
    let text = String::from_utf8_lossy(&out.stdout);
    #[cfg(windows)]
    {
        let children = tokio::task::spawn_blocking(move || windows_java_children(w.pid))
            .await
            .unwrap_or_default();
        windows_listeners(&text, w, &children)
    }
    #[cfg(not(windows))]
    {
        let mut ipv6 = false;
        let mut endpoints = Vec::new();
        for line in text.lines() {
            match line {
                "tIPv4" => ipv6 = false,
                "tIPv6" => ipv6 = true,
                _ => {
                    if let Some(addr) = line.strip_prefix('n') {
                        let socket = if let Some(port) =
                            addr.strip_prefix("*:").and_then(|p| p.parse().ok())
                        {
                            Some(if ipv6 {
                                SocketAddr::from((Ipv6Addr::LOCALHOST, port))
                            } else {
                                SocketAddr::from((Ipv4Addr::LOCALHOST, port))
                            })
                        } else {
                            addr.parse().ok()
                        };
                        endpoints.extend(socket.filter(|s| s.port() == w.port));
                    }
                }
            }
        }
        endpoints
    }
}
// Some Windows Java installations keep the java.exe we launched alive as a
// wrapper. Only its direct JVM child may own the game's published listener.
#[cfg(any(windows, test))]
fn direct_java_child(launched: u32, parent: u32, image: &str) -> bool {
    parent == launched
        && (image.eq_ignore_ascii_case("java.exe") || image.eq_ignore_ascii_case("javaw.exe"))
}

#[cfg(windows)]
fn windows_java_children(launched: u32) -> Vec<u32> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows_sys::Win32::{
        Foundation::INVALID_HANDLE_VALUE,
        System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        },
    };
    // SAFETY: the snapshot takes no pointers, and a successful handle is owned here.
    let raw = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
    if raw == INVALID_HANDLE_VALUE {
        return Vec::new();
    }
    let snapshot = unsafe { OwnedHandle::from_raw_handle(raw) };
    let mut entry = PROCESSENTRY32W {
        dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
        ..Default::default()
    };
    let mut children = Vec::new();
    // SAFETY: entry has the size Windows requires and the snapshot stays live throughout.
    let mut found = unsafe { Process32FirstW(snapshot.as_raw_handle(), &mut entry) };
    while found != 0 {
        if entry.th32ParentProcessID == launched {
            let end = entry
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.szExeFile.len());
            let image = String::from_utf16_lossy(&entry.szExeFile[..end]);
            if direct_java_child(launched, entry.th32ParentProcessID, &image) {
                children.push(entry.th32ProcessID);
            }
        }
        found = unsafe { Process32NextW(snapshot.as_raw_handle(), &mut entry) };
    }
    children
}

#[cfg(any(windows, test))]
fn windows_listeners(text: &str, w: World, java_children: &[u32]) -> Vec<SocketAddr> {
    text.lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace();
            if fields.next() != Some("TCP") {
                return None;
            }
            let addr = fields.next()?.parse::<SocketAddr>().ok()?;
            let remote = fields.next()?;
            fields.next()?; // TCP state is localized on Windows. A listener has no remote endpoint.
            let owner = fields.next()?.parse::<u32>().ok()?;
            if (owner != w.pid && java_children != [owner])
                || !remote.ends_with(":0")
                || addr.port() != w.port
            {
                return None;
            }
            Some(match addr {
                SocketAddr::V6(a) if a.ip().is_unspecified() => {
                    SocketAddr::from((Ipv6Addr::LOCALHOST, w.port))
                }
                SocketAddr::V4(a) if a.ip().is_unspecified() => {
                    SocketAddr::from((Ipv4Addr::LOCALHOST, w.port))
                }
                bound => bound,
            })
        })
        .collect()
}

pub struct Link {
    guest: bool,
    remote: watch::Sender<bool>,
    closed: watch::Sender<bool>,
    slots: Arc<Semaphore>,
}
impl Link {
    pub fn new(guest: bool) -> Arc<Self> {
        Arc::new(Self {
            guest,
            remote: watch::channel(false).0,
            closed: watch::channel(false).0,
            slots: Arc::new(Semaphore::new(4)),
        })
    }
    pub fn close(&self) {
        self.closed.send_replace(true);
    }
    pub fn control(&self, bytes: &[u8]) {
        if self.guest {
            if let Some(&[enabled]) = bytes.strip_prefix(CONTROL) {
                self.remote.send_if_modified(|r| {
                    let v = enabled == 1;
                    if *r == v {
                        return false;
                    }
                    *r = v;
                    true
                });
            }
        }
    }
    pub async fn run(
        self: Arc<Self>,
        control: Arc<RTCDataChannel>,
        pc: std::sync::Weak<RTCPeerConnection>,
    ) {
        let mut stop = self.closed.subscribe();
        if *stop.borrow() {
            return;
        }
        if self.guest {
            let mut world = self.remote.subscribe();
            loop {
                if *world.borrow_and_update() {
                    tokio::select! {_=stop.changed()=>return,_=world.changed()=>{},_=self.serve(&pc)=>{tokio::time::sleep(Duration::from_secs(1)).await;}}
                } else {
                    tokio::select! {_=stop.changed()=>return,_=world.changed()=>{}}
                }
            }
        } else {
            let mut world = worlds().subscribe();
            loop {
                let on = world.borrow_and_update().is_some();
                if control
                    .send(&[CONTROL, &[on as u8]].concat().into())
                    .await
                    .is_err()
                {
                    return;
                }
                tokio::select! {_=world.changed()=>{},_=stop.changed()=>return}
            }
        }
    }
    async fn serve(
        self: &Arc<Self>,
        pc: &std::sync::Weak<RTCPeerConnection>,
    ) -> std::io::Result<()> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
        let udp = UdpSocket::bind((Ipv4Addr::LOCALHOST, 0)).await?;
        let advert = format!(
            "[MOTD]Unbox Party[/MOTD][AD]{}[/AD]",
            listener.local_addr()?.port()
        );
        let mut tick = tokio::time::interval(Duration::from_millis(1400));
        loop {
            tokio::select! {
                _=tick.tick()=>{udp.send_to(advert.as_bytes(),(Ipv4Addr::LOCALHOST,4445)).await?;}
                accepted=listener.accept()=>{
                    let (socket,_)=accepted?;let Ok(permit)=self.slots.clone().try_acquire_owned() else{continue};
                    let Some(pc)=pc.upgrade() else{return Ok(())};
                    let Ok(dc)=pc.create_data_channel(STREAM,None).await else{continue};
                    self.bridge(dc,socket,permit,None).await;
                }
            }
        }
    }
    pub async fn incoming(self: &Arc<Self>, dc: Arc<RTCDataChannel>) {
        let world = *worlds().borrow();
        if !self.guest && dc.label() == STREAM {
            if let (Some(w), Ok(permit)) = (world, self.slots.clone().try_acquire_owned()) {
                for endpoint in listeners(w).await {
                    if Some(w) != *worlds().borrow() {
                        break;
                    }
                    if let Ok(Ok(socket)) =
                        tokio::time::timeout(Duration::from_secs(2), TcpStream::connect(endpoint))
                            .await
                    {
                        self.bridge(dc, socket, permit, Some(w)).await;
                        return;
                    }
                }
            }
        }
        // webrtc-rs binds the SCTP stream after this callback returns. Closing
        // here before on_open would leave the guest waiting on an orphaned stream.
        let rejected = dc.clone();
        dc.on_open(Box::new(move || {
            Box::pin(async move {
                let _ = rejected.close().await;
            })
        }));
    }
    async fn bridge(
        &self,
        dc: Arc<RTCDataChannel>,
        socket: TcpStream,
        permit: tokio::sync::OwnedSemaphorePermit,
        host: Option<World>,
    ) {
        let (tx, mut rx) = mpsc::channel(16);
        let (ended, mut end) = watch::channel(false);
        let failed = ended.clone();
        dc.on_message(Box::new(move |msg| {
            let tx = tx.clone();
            let failed = failed.clone();
            Box::pin(async move {
                if msg.is_string && &msg.data[..] == b"EOF" {
                    let _ = tx.send(Default::default()).await;
                } else if msg.is_string || msg.data.is_empty() || msg.data.len() > CHUNK {
                    failed.send_replace(true);
                } else {
                    let _ = tx.send(msg.data).await;
                }
            })
        }));
        dc.on_close(Box::new(move || {
            ended.send_replace(true);
            Box::pin(async {})
        }));
        let mut closed = self.closed.subscribe();
        let mut worlds = worlds().subscribe();
        let mut remote = self.remote.subscribe();
        tokio::spawn(async move {
            let _permit = permit;
            let transfer = async {
                while dc.ready_state() != RTCDataChannelState::Open {
                    if matches!(
                        dc.ready_state(),
                        RTCDataChannelState::Closed | RTCDataChannelState::Closing
                    ) {
                        return;
                    }
                    tokio::time::sleep(Duration::from_millis(10)).await;
                }
                let _ = socket.set_nodelay(true);
                let (mut input, mut output) = socket.into_split();
                let outgoing = async {
                    let mut buf = [0; CHUNK];
                    loop {
                        let n = input.read(&mut buf).await?;
                        if n == 0 {
                            dc.send_text("EOF").await.map_err(std::io::Error::other)?;
                            return Ok::<(), std::io::Error>(());
                        }
                        while dc.buffered_amount().await > 256 * 1024 {
                            tokio::time::sleep(Duration::from_millis(3)).await;
                        }
                        dc.send(&buf[..n].to_vec().into())
                            .await
                            .map_err(std::io::Error::other)?;
                    }
                };
                let incoming = async {
                    while let Some(bytes) = rx.recv().await {
                        if bytes.is_empty() {
                            break;
                        }
                        output.write_all(&bytes).await?;
                    }
                    output.shutdown().await
                };
                let _ = tokio::try_join!(outgoing, incoming);
            };
            let retired = async {
                if let Some(w) = host {
                    while *worlds.borrow_and_update() == Some(w) {
                        if worlds.changed().await.is_err() {
                            break;
                        }
                    }
                } else {
                    while *remote.borrow_and_update() {
                        if remote.changed().await.is_err() {
                            break;
                        }
                    }
                }
            };
            if !*closed.borrow() && !*end.borrow() {
                tokio::select! {_=transfer=>{},_=closed.changed()=>{},_=end.changed()=>{},_=retired=>{}}
            }
            let _ = dc.close().await;
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn windows_wrapped_jvm_owns_published_lan_port() {
        let world = World {
            pid: 43524,
            port: 53415,
        };
        let processes = [
            (43524, 39940, "java.exe"),
            (33556, 43524, "JAVA.EXE"),
            (11111, 43524, "other.exe"),
            (22222, 39940, "javaw.exe"),
        ];
        let children: Vec<_> = processes
            .into_iter()
            .filter(|(_, parent, name)| direct_java_child(world.pid, *parent, name))
            .map(|(pid, _, _)| pid)
            .collect();
        assert_eq!(children, [33556]);
        let table = "TCP  0.0.0.0:53415  0.0.0.0:0  LISTENING  33556\nTCP  [::]:53415  [::]:0  LISTENING  33556\nTCP  127.0.0.2:53415  0.0.0.0:0  LISTENING  11111\nTCP  127.0.0.3:53415  0.0.0.0:0  LISTENING  22222";
        assert_eq!(
            windows_listeners(table, world, &children),
            [
                SocketAddr::from((Ipv4Addr::LOCALHOST, world.port)),
                SocketAddr::from((Ipv6Addr::LOCALHOST, world.port)),
            ]
        );
        assert!(windows_listeners(table, world, &[]).is_empty());
        assert!(windows_listeners(table, world, &[33556, 55555]).is_empty());
    }

    #[test]
    fn windows_preserves_listener_family_and_process_ownership() {
        let world = World {
            pid: 3100,
            port: 65308,
        };
        let output="TCP  0.0.0.0:65308  0.0.0.0:0  LISTENING  1234\nTCP  [::]:65308  [::]:0  侦听  3100\nTCP  [::1]:65308  [::1]:51544 ESTABLISHED 3100";
        assert_eq!(
            windows_listeners(output, world, &[]),
            [SocketAddr::from((Ipv6Addr::LOCALHOST, world.port))]
        );
        assert_eq!(
            windows_listeners("TCP  0.0.0.0:65308  0.0.0.0:0 LISTENING 3100", world, &[]),
            [SocketAddr::from((Ipv4Addr::LOCALHOST, world.port))]
        );
    }
}
