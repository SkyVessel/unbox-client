# Unbox Client

Unbox is a Minecraft Java launcher with profile management, mod browsing and an in-game HUD. This repository contains the desktop and in-game **community client**. Bug fixes, platform ports and performance improvements are welcome.

[Download the official client](https://unboxclient.com/) · [Review the code](TRANSPARENCY.md) · [Contribute](CONTRIBUTING.md)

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

## Friend world connections

Open **Settings → Multiplayer → Friend world connection** and restart Minecraft after changing it.
For a private friend world, both players must be accepted friends and the host must send an invitation.
Keep Unbox open while sharing.

- **P2P first (default)** tries the local network, then direct P2P. If the direct route fails, Unbox can use the existing e4mc relay when both players allow it.
- **Direct only** prevents this client from hosting or joining through the relay. Choose it to avoid relay traffic. If the host disables relaying, a guest using the default may time out waiting for a relay.

Both settings can reveal your public IP to your friend. They apply to friend-world connections, not ordinary Minecraft servers. The friends service must enforce membership and invitation permissions independently.

## Tests

```sh
npm test
cargo test --manifest-path src-tauri/Cargo.toml --locked
```

Rust tests use OpenSSL and local loopback sockets. Some integration tests need game data or additional loaders and are skipped by default.

After building Fabric 26.3, run the friend-world policy checks with the cached Gson dependency.

```sh
gson=$(find .cache/runtime-26.3/libraries -name 'gson-*.jar' | head -1)
mkdir -p client-mod/build/friend-tests
javac --release 8 -cp "$gson" -d client-mod/build/friend-tests client-mod/src/main/java/dev/unbox/client/FriendConnection.java tests/FriendConnectionTest.java
java -cp "client-mod/build/friend-tests:$gson" FriendConnectionTest auto
java -Dunbox.friendDirectOnly=true -cp "client-mod/build/friend-tests:$gson" FriendConnectionTest direct
```

## License

Original community client code is licensed under [GPL-3.0-only](LICENSE). See [licensing and branding](LICENSING.md) and [third-party notices](THIRD_PARTY_NOTICES.md) for other materials. Unbox is an independent project, unaffiliated with Mojang or Microsoft.
