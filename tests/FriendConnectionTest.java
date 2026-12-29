import com.google.gson.JsonObject;
import dev.unbox.client.FriendConnection;
import java.util.Collections;

public final class FriendConnectionTest {
    private static void check(boolean ok) {
        if (!ok) throw new AssertionError();
    }

    public static void main(String[] args) {
        JsonObject room = new JsonObject();
        room.addProperty("id", "current");
        JsonObject friend = new JsonObject();
        friend.addProperty("id", "guest");
        friend.addProperty("accepted", 1);
        JsonObject invite = new JsonObject();
        invite.addProperty("sender", "host");
        invite.addProperty("receiver", "guest");
        invite.addProperty("expires", 200);
        invite.add("room", room);
        java.util.List<JsonObject> friends = Collections.singletonList(friend);

        check(FriendConnection.accepted(friends, "guest"));
        check(!FriendConnection.accepted(friends, "unknown"));
        check(!FriendConnection.requested(invite, room, "host", friends, 100));
        invite.addProperty("relay_requested", 1);
        check(FriendConnection.requested(invite, room, "host", friends, 100) == args[0].equals("auto"));
        check(!FriendConnection.requested(invite, room, "host", friends, 200));
        check(!FriendConnection.requested(invite, room, "other", friends, 100));
        JsonObject stale = new JsonObject();
        stale.addProperty("id", "previous");
        check(!FriendConnection.requested(invite, stale, "host", friends, 100));
        friend.addProperty("accepted", 0);
        check(!FriendConnection.accepted(friends, "guest"));
        check(!FriendConnection.requested(invite, room, "host", friends, 100));
        check(!FriendConnection.requested(invite, room, "host", Collections.<JsonObject>emptyList(), 100));
    }
}
