package dev.unbox.client;

import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.network.chat.Component;

public final class CorelessServerStatus {
    private CorelessServerStatus() {}

    public static void apply(ServerData server, String key) {
        var view = SocialBridge.view;
        String phase = "checking";
        if (SocialBridge.flag(view, "connected") && view.has("corelessWorlds") && view.get("corelessWorlds").isJsonArray()) {
            phase = "denied";
            for (var item : view.getAsJsonArray("corelessWorlds")) {
                var row = item.getAsJsonObject();
                if (key.equals(SocialBridge.text(row, "id")) || key.equals("w" + SocialBridge.text(row, "number"))) {
                    phase = SocialBridge.text(row, "phase");
                    if ("open".equals(phase) && "1".equals(SocialBridge.text(row, "starting"))) phase = "starting";
                    break;
                }
            }
        } else if (view.has("self") && view.get("self").isJsonObject() && !SocialBridge.flag(view, "connected")) {
            phase = "unavailable";
        }
        String label = switch (phase) {
            case "open" -> "Online";
            case "starting" -> "Host is starting";
            case "sleep" -> "Ready to wake";
            case "recovery" -> "Owner recovery required";
            case "denied" -> "Access required";
            case "unavailable" -> "Friends service unavailable";
            default -> "Checking world…";
        };
        server.motd = Component.literal("Coreless · " + label);
        server.status = Component.empty();
        server.setState(switch (phase) {
            case "open", "sleep", "starting" -> ServerData.State.SUCCESSFUL;
            case "checking" -> ServerData.State.PINGING;
            default -> ServerData.State.UNREACHABLE;
        });
    }
}
