// Test adapter for the production WebRTC transport. Each simulated launcher has its own process.
#[path = "../src/party_rtc.rs"]
mod party_rtc;
use serde_json::{json, Value};
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, BufReader};
#[tokio::main]
async fn main() {
    let _game = std::env::var_os("UNBOX_TEST_GAME_LOG").zip(std::env::var("UNBOX_TEST_GAME_PID").ok().and_then(|s|s.parse().ok())).map(|(path,pid)|party_rtc::lan::monitor(std::path::Path::new(&path),pid));
    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let Ok(v) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        let key = v["key"].as_str().unwrap_or_default().to_owned();
        let id = v["id"].clone();
        let callback = key.clone();
        let events: party_rtc::Events =
            Arc::new(move |event| println!("{}", json!({"key":callback,"event":event})));
        let result = party_rtc::dispatch(
            v["op"].as_str().unwrap_or_default(),
            &key,
            v["data"].as_str().map(str::to_string),
            Some(events),
        )
        .await;
        println!(
            "{}",
            match result {
                Ok(value) => json!({"id":id,"value":value}),
                Err(error) => json!({"id":id,"error":error}),
            }
        );
    }
}
