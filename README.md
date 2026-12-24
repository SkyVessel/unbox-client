# Unbox Client

Unbox is a Minecraft Java launcher with profile management, mod browsing and an in-game HUD. This repository contains the desktop and in-game **community client**. Bug fixes, platform ports and performance improvements are welcome.

[Download the official client](https://unbox.hobing.link/) · [Review the code](TRANSPARENCY.md) · [Contribute](CONTRIBUTING.md)

## What you can build

The community edition is based on the 0.2.31 client sources. It uses its own app identity and local data directory. It starts without a studio account, official update feed, payment connection, or access to the hosted Unbox services. You can work on the desktop UI without installing Minecraft. A local build does not grant access to paid cosmetics or online services.

The official installers and this build differ. See [what is included and how to check a release](TRANSPARENCY.md) before comparing files. Older GitHub releases remain available to support the original updater. Their tags predate the community edition.

## Get started

Install Node.js 22, npm, a stable Rust toolchain and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. The development path below was tested on Apple Silicon macOS.

```sh
npm ci
npm run build
npm run dev
```

The browser preview uses local sample state. Stop the preview before running the desktop app on the same port.

```sh
npm run desktop
```

For the in-game Fabric 26.3 module, install JDK 25 and Python 3.11 or later. The build downloads verified dependencies. See [game build instructions](GAME_BUILD.md) for versions and limitations.

```sh
sh scripts/build-mod.sh
npm run tauri -- build --debug --no-sign --ci -- --locked
```

## Linux x86_64 AppImage (experimental)

On an x86_64 Linux build host, install the prerequisites above, the Fabric
26.3 build tools, Bash, curl, dpkg-deb and sha256sum. From the repository root
build the unsigned community client with the following commands.

```sh
npm ci
sh scripts/build-mod.sh
bash scripts/build-linux-appimage.sh
```

The output is under `src-tauri/target/release/bundle/appimage/`. The script
verifies Ubuntu's amd64 libflite1 2.2-3 package before staging the English
narrator libraries and their copyright file in `linux-flite/`. For a cached
package, set `FLITE_DEB` to its absolute path. The same hash check applies.

Run the AppImage as a regular desktop user with a default Secret Service
keyring. The first 26.3 launch needs network access and tar with gzip support
when a native Java 25 runtime is unavailable. Use a normal desktop audio
session for OpenAL. Minecraft 26.3 uses native SDL Wayland when WAYLAND_DISPLAY
points to a socket (relative to XDG_RUNTIME_DIR or absolute). This avoids
lost mouse look under XWayland. On mixed desktops with a missing socket,
the game uses X11 and GLX. To force X11 on a desktop with DISPLAY set,
run `SDL_VIDEO_DRIVER=x11 ./Unbox.AppImage`. Other explicit SDL driver
choices are preserved. Test horizontal and vertical camera motion in a
world, including after opening and closing the pause menu.

For a smoke test, create a disposable Fabric 26.3 profile and use Local play.
Launch Client Mods, FpsBoostOnly and YourOwnMods in turn. Check the game
menu, sound initialization and launcher restoration on exit. The two
alternative modes have separate mod folders under `launch-modes/` and share
the profile's saves. Use a disposable world when switching mod sets.

For a multi-version Linux build, run `npm ci`, activate JDK 25 and set
`JDK17_HOME` and `JDK21_HOME` to full JDK installations. Run
`bash scripts/build-linux-ports.sh` to package Fabric 1.20.1, 1.21.11,
26.3 and NeoForge 26.3. At play time the launcher can download and verify
Linux x64 Temurin runtimes for Java 17, 21 and 25.

The multi-version script runs `python3 scripts/linux-addons.py` before
packaging. It verifies the v0.2.27 beta-resources archive and checks six
JARs against this checkout's SHA-512 pins. Set UNBOX_ADDONS_ZIP to a
local copy for offline staging. The simple single-version build does not
fetch these extras. The multi-version package still omits Unbox Capes
and the 1.20.1 Colour Scroller build because those binaries are missing.

On Linux, select the graphics backend in Settings > Game for each 26.2 or
26.3 profile and mode. Default leaves the choice to the game. OpenGL and
software OpenGL are available in all modes. Software rendering requests
Mesa software acceleration for the game process only. Vulkan is limited
to YourOwnMods because bundled render mods can conflict with it.

With nonempty saves, switching modes requires confirmation and a complete
copy under `library/mode-backups/` in the launcher data directory. A
cancelled or failed copy leaves the mode unchanged. Keep enough disk space
for each copy. Backups are retained until manually removed.

On Linux, open Settings > Game > World backups. Choose a snapshot and
confirm Restore all worlds. This replaces the entire saves directory.
Shared snapshots affect all linked profiles. The old directory is kept
as a before-restore snapshot. The swap requires renameat2 exchange on
the same filesystem. Close other programs editing worlds first.
Earlier unscoped backups cannot be attributed to a profile safely.
To recover those manually, close both programs, set aside the current
saves and copy the snapshot contents back to the correct saves folder.

## Tests

```sh
npm test
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

Rust tests use OpenSSL and local loopback sockets. Some integration tests need game data or additional loaders and are skipped by default.

## License

Original community client code is licensed under [GPL-3.0-only](LICENSE). See [licensing and branding](LICENSING.md) and [third-party notices](THIRD_PARTY_NOTICES.md) for other materials. Unbox is an independent project, unaffiliated with Mojang or Microsoft.
