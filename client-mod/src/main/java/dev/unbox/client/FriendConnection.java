package dev.unbox.client;

import com.google.gson.JsonObject;

/** Shared by the modern and Java 8 friend-world bridges. */
public final class FriendConnection {
    private FriendConnection() {}

    public static final boolean DIRECT_ONLY = Boolean.getBoolean("unbox.friendDirectOnly");

    public static boolean accepted(Iterable<JsonObject> friends, String id) {
        if (id == null || id.isEmpty()) return false;
        for (JsonObject friend : friends) {
            if (friend.has("id") && friend.get("id").isJsonPrimitive()
                && id.equals(friend.get("id").getAsString()) && friend.has("accepted")
                && friend.get("accepted").isJsonPrimitive() && "1".equals(friend.get("accepted").getAsString())) return true;
        }
        return false;
    }

    public static boolean requested(JsonObject invite, JsonObject room, String self, Iterable<JsonObject> friends, long now) {
        if (DIRECT_ONLY || room == null || self.isEmpty() || !invite.has("relay_requested")) return false;
        try {
            return invite.get("relay_requested").getAsInt() == 1
                && self.equals(invite.get("sender").getAsString())
                && invite.get("expires").getAsLong() > now
                && room.get("id").getAsString().equals(invite.getAsJsonObject("room").get("id").getAsString())
                && accepted(friends, invite.get("receiver").getAsString());
        } catch (RuntimeException invalidInvitation) {
            return false;
        }
    }
}
