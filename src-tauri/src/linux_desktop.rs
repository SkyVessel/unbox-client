//! Desktop integration for modern Minecraft processes on Linux.
use crate::Runtime;
use gtk::prelude::{GtkWindowExt, WidgetExt};
use std::{env, path::Path};

pub fn game_command(rt: &Runtime, java: &Path, version: &str) -> tokio::process::Command {
    let mut cmd = crate::process::async_command(java);
    // SDL may fall back to X11 while LWJGL still selects EGL from the
    // Wayland session. Keep both on GLX for 26.3 if XWayland is available.
    let driver = env::var("SDL_VIDEO_DRIVER").ok();
    if use_x11(
        version,
        env::var("DISPLAY").is_ok_and(|v| !v.is_empty()),
        env::var_os("WAYLAND_DISPLAY").is_some(),
        driver.as_deref(),
    ) {
        cmd.env_remove("WAYLAND_DISPLAY")
            .env("XDG_SESSION_TYPE", "x11")
            .env("SDL_VIDEO_DRIVER", "x11");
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

fn use_x11(version: &str, display: bool, wayland: bool, driver: Option<&str>) -> bool {
    version == "26.3" && display && wayland && matches!(driver, None | Some("x11"))
}

#[test]
fn only_bridge_mixed_26_3_sessions() {
    assert!(use_x11("26.3", true, true, None));
    assert!(use_x11("26.3", true, true, Some("x11")));
    assert!(!use_x11("26.3", true, true, Some("wayland")));
    assert!(!use_x11("26.3", false, true, None));
    assert!(!use_x11("26.3", true, false, None));
    assert!(!use_x11("1.21.1", true, true, None));
}
