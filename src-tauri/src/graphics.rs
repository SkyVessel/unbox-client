use crate::{atomic, catalog, launch_modes, profile_dir, Runtime};
use serde_json::Value;
use std::{fs, io::ErrorKind};

fn selectable(p: &Value) -> bool {
    let v = p["version"].as_str().unwrap_or("");
    (matches!(v, "26.2" | "26.3") || v.starts_with("26.4-snapshot-"))
        && matches!(
            launch_modes::selected(p),
            launch_modes::OWN | launch_modes::FPS
        )
}

fn preference(game: &std::path::Path) -> Result<String, String> {
    let value = match fs::read_to_string(game.join("unbox-graphics-backend.txt")) {
        Ok(s) => s,
        Err(e) if e.kind() == ErrorKind::NotFound => "default".into(),
        Err(e) => return Err(e.to_string()),
    };
    if matches!(value.as_str(), "default" | "opengl" | "vulkan") {
        Ok(value)
    } else {
        Err("Invalid saved graphics API".into())
    }
}

pub fn launch_args(p: &Value, game: &std::path::Path) -> Result<Vec<String>, String> {
    if !cfg!(windows) || !selectable(p) {
        return Ok(Vec::new());
    }
    Ok(arguments(&preference(game)?))
}
fn arguments(choice: &str) -> Vec<String> {
    if choice == "default" {
        Vec::new()
    } else {
        vec!["--graphicsBackend".into(), choice.to_ascii_uppercase()]
    }
}

#[tauri::command]
pub fn graphics_api(
    rt: tauri::State<Runtime>,
    id: String,
    mode: String,
    choice: Option<String>,
) -> Result<Option<String>, String> {
    if !cfg!(windows) {
        return Ok(None);
    }
    let job = rt.job.lock().unwrap();
    let p = catalog::profile(&rt, &id)?;
    if !selectable(&p) || launch_modes::selected(&p) != mode {
        return Ok(None);
    }
    let root = profile_dir(&rt, &id)?;
    let game = launch_modes::directory(&root, &p)?;
    if let Some(choice) = choice {
        if job["busy"] == true {
            return Err("Close Minecraft before changing the graphics API".into());
        }
        if !matches!(choice.as_str(), "default" | "opengl" | "vulkan") {
            return Err("Unsupported graphics API".into());
        }
        atomic(&game.join("unbox-graphics-backend.txt"), choice.as_bytes())?;
        return Ok(Some(choice));
    }
    Ok(Some(preference(&game)?))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn native_renderer_argument_is_optional() {
        assert!(arguments("default").is_empty());
        assert_eq!(arguments("vulkan"), ["--graphicsBackend", "VULKAN"]);
        assert_eq!(arguments("opengl"), ["--graphicsBackend", "OPENGL"]);
    }
}
