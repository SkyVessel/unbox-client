use crate::{atomic, catalog, launch_modes, profile_dir, Runtime};
use serde_json::{json, Value};
use std::{fs, io::ErrorKind, path::Path};

fn selectable(p: &Value) -> bool {
    let v = p["version"].as_str().unwrap_or("");
    if cfg!(target_os = "linux") {
        return matches!(v, "26.2" | "26.3");
    }
    cfg!(windows)
        && (matches!(v, "26.2" | "26.3") || v.starts_with("26.4-snapshot-"))
        && matches!(
            launch_modes::selected(p),
            launch_modes::OWN | launch_modes::FPS
        )
}

fn vulkan(p: &Value) -> bool {
    // The curated packs can initialize OpenGL-only mods such as Iris.
    !cfg!(target_os = "linux") || launch_modes::selected(p) == launch_modes::OWN
}

fn valid(p: &Value, choice: &str) -> bool {
    matches!(choice, "default" | "opengl")
        || (choice == "vulkan" && vulkan(p))
        || (choice == "software" && cfg!(target_os = "linux"))
}

const API: &str = "unbox-graphics-backend.txt";
fn preference(game: &Path) -> Result<String, String> {
    match fs::read_to_string(game.join(API)) {
        Ok(s) => Ok(s),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok("default".into()),
        Err(e) => Err(e.to_string()),
    }
}

pub fn launch_choice(p: &Value, game: &Path) -> Result<String, String> {
    if !selectable(p) {
        return Ok("default".into());
    }
    let choice = preference(game)?;
    if !valid(p, &choice) {
        return Err("Invalid graphics API. Reset it in Settings > Game.".into());
    }
    Ok(choice)
}

pub fn arguments(choice: &str) -> Vec<String> {
    let backend = match choice {
        "opengl" | "software" => "OPENGL",
        "vulkan" => "VULKAN",
        _ => return vec![],
    };
    vec!["--graphicsBackend".into(), backend.into()]
}

#[tauri::command]
pub fn graphics_api(
    rt: tauri::State<Runtime>,
    id: String,
    mode: String,
    choice: Option<String>,
) -> Result<Option<Value>, String> {
    let job = rt.job.lock().unwrap();
    let p = catalog::profile(&rt, &id)?;
    if !selectable(&p) || launch_modes::selected(&p) != mode {
        return Ok(None);
    }
    let game = launch_modes::directory(&profile_dir(&rt, &id)?, &p)?;
    if let Some(choice) = choice {
        if job["busy"] == true {
            return Err("Close Minecraft before changing the graphics API".into());
        }
        if !valid(&p, &choice) {
            return Err("Unsupported graphics API for this mode".into());
        }
        atomic(&game.join(API), choice.as_bytes())?;
    }
    let raw = preference(&game)?;
    Ok(Some(
        json!({"choice":if valid(&p,&raw){&raw}else{"invalid"},"linux":cfg!(target_os="linux"),"vulkan":vulkan(&p)}),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_renderer_argument_is_optional() {
        assert!(arguments("default").is_empty());
        assert_eq!(arguments("vulkan"), ["--graphicsBackend", "VULKAN"]);
        assert_eq!(arguments("opengl"), ["--graphicsBackend", "OPENGL"]);
        assert_eq!(arguments("software"), arguments("opengl"));
    }
    #[test]
    #[cfg(target_os = "linux")]
    fn linux_backends_are_mode_scoped() {
        let t = tempfile::tempdir().unwrap();
        let mut p = json!({"version":"26.3","loader":"fabric","channel":"beta","launchMode":"own"});
        let own = launch_modes::prepare_directory(t.path(), &p).unwrap();
        atomic(&own.join(API), b"vulkan").unwrap();
        assert_eq!(launch_choice(&p, &own).unwrap(), "vulkan");
        for mode in ["fps", "client"] {
            p["launchMode"] = json!(mode);
            let game = launch_modes::prepare_directory(t.path(), &p).unwrap();
            assert_eq!(launch_choice(&p, &game).unwrap(), "default");
            atomic(&game.join(API), b"vulkan").unwrap();
            assert!(launch_choice(&p, &game).is_err());
            atomic(&game.join(API), b"software").unwrap();
            assert_eq!(launch_choice(&p, &game).unwrap(), "software");
        }
        atomic(&own.join(API), b"garbage").unwrap();
        assert!(launch_choice(&p, &own).is_err());
        p["version"] = json!("1.21.11");
        assert_eq!(launch_choice(&p, &own).unwrap(), "default");
    }
}
