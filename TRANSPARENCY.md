# Reviewing Unbox Client

## What to inspect

| Concern | Client code |
| --- | --- |
| Microsoft device sign-in, token handling and account changes | [auth.rs](src-tauri/src/auth.rs), [credential_cache.rs](src-tauri/src/credential_cache.rs), [Windows vault](src-tauri/src/windows_vault.rs) |
| Game files, process arguments and verified downloads | [launcher.rs](src-tauri/src/launcher.rs), [process.rs](src-tauri/src/process.rs), [Java runtime](src-tauri/src/java_runtime.rs) |
| Mods and profile changes | [catalog.rs](src-tauri/src/catalog.rs), [content.rs](src-tauri/src/content.rs), [sharing.rs](src-tauri/src/sharing.rs) |
| Invites, network requests and peer connections | [social.rs](src-tauri/src/social.rs), [party_rtc.rs](src-tauri/src/party_rtc.rs), [in-game code](client-mod/src/main/java/dev/unbox/client) |
| Updates and signature checks | [updates.rs](src-tauri/src/updates.rs), [Tauri settings](src-tauri/tauri.conf.json) |
| Desktop permissions and commands | [capabilities](src-tauri/capabilities/main.json), [command registry](src-tauri/src/main.rs), [React UI](app/src) |

## Community and official builds

The public tree is derived from the 0.2.31 desktop and game client sources. Community builds use a separate application identifier and credential namespace. The default build has no beta roster, studio service origin, Microsoft application registration, signing key or checkout. Game libraries, news, mod browsing, skin lookup and multiplayer may still use third-party networks. Mod JARs run code. Only install files from sources you trust.

Developers can supply their own public Microsoft application ID via `UNBOX_MICROSOFT_CLIENT_ID` and compatible HTTPS origin via `UNBOX_SOCIAL_ORIGIN` at compile time. Optional updates require both `UNBOX_UPDATE_BASE` (HTTPS directory ending in a slash) and `UNBOX_UPDATE_PUBLIC_KEY` (public verification key). The private signing key belongs outside the checkout. No private credentials are needed for a local build.

The public build compiles Fabric modules locally. The official release also includes prebuilt loader variants, optional ports, cosmetic modules and release-specific patches. The community code omits the hosted services, private account lists, commercial art previews, some noncommercial add-ons and production build settings. The in-game crown and supporter texture slots use the standard badge. See [GAME_BUILD.md](GAME_BUILD.md).

Historical build resources for 0.2.23 through 0.2.27 omit the hosted service configuration. Use the updated checksums attached to the corresponding release and supply your own service configuration when rebuilding these versions. This change does not affect installed clients.

## Checking a download

For the official 0.2.31 release compare the downloaded file with the [published SHA-256 list](https://unboxclient.com/unbox/releases/v0.2.31/SHA256SUMS.txt). On macOS use `shasum -a 256 FILE`. On Windows use `Get-FileHash -Algorithm SHA256 FILE`.

A matching digest checks the download against the published artifact. The official updater also verifies package signatures. Neither check establishes that an executable was built from a particular commit. A byte-for-byte reproduction of the official installers from this tree has not been demonstrated. Build locally to run the code you inspect.
