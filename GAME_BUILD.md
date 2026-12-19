# Building the in-game modules

The desktop app and the in-game module build separately. Run the commands below from the repository root before bundling the desktop app to include your local module. You can develop the desktop UI without downloading a game runtime.

## Fabric 26.x

Use a JDK 25 installation with `java`, `javac` and `jar` on PATH, Python 3.11 or newer, and a POSIX shell. On macOS, select your JDK with `export JAVA_HOME=$(/usr/libexec/java_home -v 25)` if needed. The first build requires network access to Mojang, Fabric and Modrinth.

```sh
sh scripts/build-mod.sh
```

The default target is Minecraft Java 26.3. The script verifies the Mojang game metadata and library downloads, prepares Fabric Loader and API, FreeLook and e4mc, compiles the bundled VoxLink source, and then compiles the game module. It keeps downloaded game files under `.cache/` and generates the following resources locally.

- `src-tauri/resources/unbox-client-26.3-beta.jar` contains the in-game UI, controls and world integrations.
- `src-tauri/resources/unbox-friends-26.3-fabric.jar` is a separate entry point for the lightweight profile.
- `src-tauri/resources/voxlink-sources.zip` contains the corresponding VoxLink source and notices.

For another supported Fabric target, run one command at a time. Builds share intermediate directories.

```sh
UNBOX_MINECRAFT_VERSION=26.1 sh scripts/build-mod.sh
UNBOX_MINECRAFT_VERSION=26.1.2 sh scripts/build-mod.sh
```

Use `client-mod/src/main/java` for shared gameplay and `client-mod/src/fabric/java` for Fabric entry points. Version and loader overrides are selected by `scripts/prepare-version-sources.py`. Edit source files directly. The next build replaces generated files in `client-mod/build/`. After editing the shared mod options, build Fabric 26.3 first and run `python3 scripts/export-mod-options.py` to update the desktop catalogue.

## Other targets

These development paths are included for port contributors. The compile checks for this community snapshot cover Fabric 26.1, 26.1.2 and 26.3 on macOS. Gameplay, cloud features and these additional loader targets require separate testing.

- **NeoForge 26.3** — Run `python3 scripts/prepare-game-runtime.py 26.3 --compile-only --neoforge` to download and run the pinned upstream installer inside the project cache. Then run `python3 scripts/build-neoforge-mod.py`.
- **Fabric 1.21.11 or 1.20.1** — Run `python3 scripts/prepare-backport-deps.py 1.21.11` followed by `(cd client-mod && ./gradlew -Pminecraft=1.21.11 remapJar)`. Substitute 1.20.1 for both commands to select that port.
- **Forge 1.8.9** — Use `python3 scripts/build-unpvp.py` followed by `python3 scripts/build-unpvp-pvp.py`. These scripts prepare the legacy toolchain. The community tree excludes the noncommercial Patcher port and its model occlusion feature.

## Distribution

Unbox's original module code is covered by [GPL-3.0-only](LICENSE). Third-party code, artwork and fonts retain their respective terms. See [third-party notices](THIRD_PARTY_NOTICES.md), [VoxLink](ports/voxlink/README.md), [the legacy networking notices](ports/unpvp-network/UPSTREAM.json) and [the PvP port notices](ports/pvp-independent/README.md).

Keep game downloads, local build outputs and player data out of commits. Minecraft itself is distributed by Mojang. A local module build does not provide a Minecraft account or access to official Unbox cloud services.
