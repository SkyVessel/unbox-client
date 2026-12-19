package dev.unbox.client;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

/** Only a manual resend gets a fresh notification. The invitation ID stays stable for login and relay. */
public final class InviteNotice {
    private InviteNotice() {}

    public static String key(JsonObject invite) {
        String id = invite.get("id").getAsString();
        JsonObject room = invite.getAsJsonObject("room");
        JsonElement value = room == null ? null : room.get("renotifyAt");
        long revision = value == null || value.isJsonNull() ? 0 : value.getAsLong();
        return revision > 0 ? id + ":" + revision : id;
    }

    public static String key(String id, JsonObject view) {
        if (view.has("invites") && view.get("invites").isJsonArray()) {
            for (JsonElement row : view.getAsJsonArray("invites")) {
                JsonObject invite = row.getAsJsonObject();
                if (id.equals(invite.get("id").getAsString())) return key(invite);
            }
        }
        return id;
    }
}
