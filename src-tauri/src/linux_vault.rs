//! Linux desktop keyring. Never unlock interactively during startup.
use secret_service::{EncryptionType, SecretService};
use std::{collections::HashMap, time::Duration};

const UNAVAILABLE: &str = "Cannot access secure storage. Start a Secret Service keyring, set a default keyring and retry.";
const LOCKED: &str = "Unlock your desktop keyring, then retry secure storage.";
const WRITE_FAILED: &str = "Could not save credentials. Check your desktop keyring and retry.";

pub fn read(service: &str, name: &str) -> Result<Option<Vec<u8>>, String> {
    crate::credential_cache::read(service, name, || access(service, name, None))
}

pub fn write(service: &str, name: &str, bytes: &[u8]) -> Result<(), String> {
    crate::credential_cache::write(service, name, bytes, || {
        access(service, name, Some(bytes)).map(|_| ())
    })
}

// Auth also calls us from synchronous code inside Tauri's async runtime.
// Run the D-Bus client on its own thread so a nested block_on cannot panic.
fn access(service: &str, name: &str, data: Option<&[u8]>) -> Result<Option<Vec<u8>>, String> {
    std::thread::scope(|scope| {
        std::thread::Builder::new()
            .spawn_scoped(scope, || {
                let runtime = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                    .map_err(|_| UNAVAILABLE)?;
                runtime.block_on(async {
                    tokio::time::timeout(Duration::from_secs(4), exchange(service, name, data))
                        .await
                        .map_err(|_| "Desktop keyring timed out. Check secure storage and retry.")?
                })
            })
            .map_err(|_| UNAVAILABLE)?
            .join()
            .map_err(|_| UNAVAILABLE)?
    })
    .map_err(str::to_owned)
}

async fn exchange(
    service: &str,
    name: &str,
    data: Option<&[u8]>,
) -> Result<Option<Vec<u8>>, &'static str> {
    let bus = SecretService::connect(EncryptionType::Dh)
        .await
        .map_err(|_| UNAVAILABLE)?;
    let attributes = HashMap::from([("service", service), ("account", name)]);
    // Search all collections so changing the default cannot hide existing credentials.
    let matches = bus
        .search_items(attributes.clone())
        .await
        .map_err(|_| UNAVAILABLE)?;
    if !matches.locked.is_empty() {
        return Err(LOCKED);
    }
    match matches.unlocked.as_slice() {
        [item] => {
            if let Some(bytes) = data {
                item.set_secret(bytes, "application/json")
                    .await
                    .map_err(|_| WRITE_FAILED)?;
                Ok(None)
            } else {
                item.get_secret().await.map(Some).map_err(|_| UNAVAILABLE)
            }
        }
        [] => {
            let collection = bus
                .get_default_collection()
                .await
                .map_err(|_| UNAVAILABLE)?;
            if collection.is_locked().await.map_err(|_| UNAVAILABLE)? {
                return Err(LOCKED);
            }
            if let Some(bytes) = data {
                collection
                    .create_item("Unbox", attributes, bytes, false, "application/json")
                    .await
                    .map_err(|_| WRITE_FAILED)?;
            }
            Ok(None)
        }
        _ => Err(
            "Multiple matching Unbox credentials. Resolve duplicates in your keyring and retry.",
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    #[ignore = "requires a disposable isolated Secret Service session"]
    async fn isolated_keyring() {
        let mode = std::env::var("UNBOX_TEST_KEYRING").unwrap();
        let id = "dev.unbox.test.linux";
        let key = "test-only";
        match mode.as_str() {
            "empty" => {
                assert_eq!(read(id, key).unwrap(), None);
                write(id, key, b"first").unwrap();
                assert_eq!(read(id, key).unwrap().unwrap(), b"first");
                assert!(read(id, "other").unwrap().is_none());
                assert!(read("dev.unbox.test.social", key).unwrap().is_none());
                write(id, key, b"second").unwrap();
            }
            "locked" | "unavailable" => {
                let err = read(id, key).unwrap_err();
                assert_eq!(
                    err,
                    if mode == "locked" {
                        LOCKED
                    } else {
                        UNAVAILABLE
                    }
                );
                assert!(write(id, key, b"unwanted").is_err());
                return;
            }
            "reopened" => (),
            _ => panic!("unknown test mode"),
        }
        assert_eq!(read(id, key).unwrap().unwrap(), b"second");
    }
}
