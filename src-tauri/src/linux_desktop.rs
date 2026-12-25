//! Desktop integration for modern Minecraft processes on Linux.
use crate::Runtime;
use gtk::prelude::{GtkWindowExt, WidgetExt};
use std::{env, path::Path};

pub fn game_command(rt: &Runtime, java: &Path, version: &str) -> tokio::process::Command {
    let mut cmd = crate::process::async_command(java);
    // XWayland can deliver raw motion while 26.3 fails to turn the camera.
    // Pin SDL to native Wayland when possible. Keep LWJGL on GLX for X11.
    match video_driver(
        version,
        env::var_os("SDL_VIDEO_DRIVER").as_deref(),
        env::var_os("WAYLAND_DISPLAY").as_deref(),
        env::var_os("XDG_RUNTIME_DIR").as_deref().map(Path::new),
        env::var_os("DISPLAY").is_some_and(|v| !v.is_empty()),
    ) {
        Some("wayland") => {
            cmd.env("SDL_VIDEO_DRIVER", "wayland");
        }
        Some("x11") => {
            cmd.env_remove("WAYLAND_DISPLAY")
                .env("XDG_SESSION_TYPE", "x11")
                .env("SDL_VIDEO_DRIVER", "x11");
        }
        _ => {}
    }
    let flite = rt.resources.join("linux-flite");
    if flite.is_dir() {
        // JNA loads the narrator by soname. Its voice has native dependencies too.
        let inherited = env::var_os("LD_LIBRARY_PATH");
        let paths = std::iter::once(flite).chain(inherited.iter().flat_map(env::split_paths));
        if let Ok(value) = env::join_paths(paths) {
            cmd.env("LD_LIBRARY_PATH", value);
        }
    }
    cmd
}

pub fn restore(window: tauri::WebviewWindow) {
    let native = window.clone();
    // On GNOME, deiconify alone can leave a minimized launcher hidden.
    if window
        .run_on_main_thread(move || match native.gtk_window() {
            Ok(gtk) => {
                gtk.hide();
                gtk.deiconify();
                gtk.show();
                gtk.present();
            }
            Err(_) => {
                let _ = native.unminimize();
            }
        })
        .is_err()
    {
        let _ = window.unminimize();
    }
}

fn video_driver(
    version: &str,
    driver: Option<&std::ffi::OsStr>,
    wayland: Option<&std::ffi::OsStr>,
    runtime: Option<&Path>,
    x11: bool,
) -> Option<&'static str> {
    use std::os::unix::fs::FileTypeExt;
    if version != "26.3" {
        return None;
    }
    let display = Path::new(wayland.filter(|name| !name.is_empty())?);
    if let Some(explicit) = driver.filter(|name| !name.is_empty()) {
        // Preserve overrides, including user-supplied driver lists.
        return (explicit == "x11" && x11).then_some("x11");
    }
    let socket = if display.is_absolute() {
        Some(display.to_owned())
    } else {
        runtime
            .filter(|dir| dir.is_absolute())
            .map(|dir| dir.join(display))
    };
    if socket.is_some_and(|p| p.metadata().is_ok_and(|m| m.file_type().is_socket())) {
        Some("wayland")
    } else {
        x11.then_some("x11")
    }
}

#[cfg(test)]
mod tests {
    use super::video_driver;
    use std::{ffi::OsStr, os::unix::net::UnixListener};

    #[test]
    fn prefer_native_wayland_for_mouse_look() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("wayland-1");
        let _listener = UnixListener::bind(&path).unwrap();
        for x11 in [true, false] {
            assert_eq!(
                video_driver("26.3", None, path.file_name(), Some(dir.path()), x11),
                Some("wayland")
            );
            assert_eq!(
                video_driver(
                    "26.3",
                    Some(OsStr::new("")),
                    Some(path.as_os_str()),
                    None,
                    x11
                ),
                Some("wayland")
            );
        }
        for driver in ["wayland", "x11,wayland", "custom"] {
            assert_eq!(
                video_driver(
                    "26.3",
                    Some(OsStr::new(driver)),
                    path.file_name(),
                    Some(dir.path()),
                    true
                ),
                None
            );
        }
        assert_eq!(
            video_driver(
                "26.3",
                Some(OsStr::new("x11")),
                path.file_name(),
                Some(dir.path()),
                true
            ),
            Some("x11")
        );
        assert_eq!(
            video_driver("1.21.11", None, path.file_name(), Some(dir.path()), true),
            None
        );
    }

    #[test]
    fn stale_wayland_display_does_not_force_wayland() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("wayland-0");
        let choose = |x11| video_driver("26.3", None, path.file_name(), Some(dir.path()), x11);
        assert_eq!(choose(true), Some("x11"));
        assert_eq!(choose(false), None);
        std::fs::write(&path, b"not a socket").unwrap();
        assert_eq!(choose(true), Some("x11"));
        assert_eq!(video_driver("26.3", None, None, None, true), None);
        assert_eq!(
            video_driver("26.3", None, path.file_name(), None, true),
            Some("x11")
        );
    }
}
