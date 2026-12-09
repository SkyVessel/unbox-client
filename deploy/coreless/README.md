# Coreless in Unbox

The friends Worker resolves a saved address such as `w1.coreless.localhost:25565`. The numeric ID is permanently assigned to the world. Older clients keep receiving their UUID address, which updated clients can also use. Both forms require world membership. Unbox handles the address before Minecraft performs DNS resolution. Multiplayer server status uses the member's authenticated world list. On join, the launcher checks membership again, attaches the game to the world session, and follows the current host through the existing direct connection and e4mc fallback.

Apply the additive `cloudflare/shared-worlds.sql` schema to the friends D1 database before deploying with `cloudflare/social-community-wrangler.jsonc`. The Worker uses its existing D1 and R2 bindings. The public TCP relay from the local prototype is no longer part of the deployment. The client integration targets 26.3 Fabric Beta in Client Mods mode.

Run `node --test tests/coreless.test.mjs` for address, permission and host-change checks. Run `python3 scripts/test-shared-world-game.py address --context colima-unbox-linux` in the prepared game environment to exercise server-list status and join.
