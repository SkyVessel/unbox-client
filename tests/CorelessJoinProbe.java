package dev.unbox.qa;

import com.google.gson.*;
import dev.unbox.client.MultiplayerHubScreen;
import dev.unbox.client.SocialBridge;
import java.nio.file.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.*;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.ServerList;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Minecraft.class)
abstract class CorelessJoinProbe {
    private static final String ID = "8564c956-f89b-43f7-a962-3ea54aa55680";
    private static final String SHORT = "w7.coreless.localhost:25565";
    private static final String[] LABELS = {"Checking world…", "Host is starting", "Online", "Owner recovery required", "Ready to wake", "Access required"};
    private static int step = -1;
    private static ServerData saved;
    private static long stepAt;

    private static void fixture() throws Exception {
        var view = new JsonObject();
        view.addProperty("updated", System.currentTimeMillis());
        view.addProperty("connected", step > 0);
        var worlds = new JsonArray();
        if (step >= 1 && step <= 4) {
            var row = new JsonObject();
            row.addProperty("id", ID);
            row.addProperty("number", 7);
            row.addProperty("phase", step <= 2 ? "open" : step == 3 ? "recovery" : "sleep");
            row.addProperty("starting", step == 1 ? 1 : 0);
            worlds.add(row);
        }
        view.add("corelessWorlds", worlds);
        Files.writeString(Path.of("unbox-social-view.json"), view.toString());
        SocialBridge.view = view;
        stepAt = System.currentTimeMillis();
    }

    @Inject(method="tick", at=@At("TAIL"))
    private void corelessProbe(CallbackInfo ci) throws Exception {
        var mc = (Minecraft)(Object)this;
        if (mc.gui.overlay()!=null || mc.gui.screen()==null) return;
        if (step == -1) {
            var hub = new MultiplayerHubScreen(mc.gui.screen());
            if (!hub.publicAllowed()) throw new AssertionError("Offline browser disabled");
            String publicHost = "public.invalid";
            ConnectScreen.startConnecting(mc.gui.screen(),mc,ServerAddress.parseString(publicHost),new ServerData("Public", publicHost, ServerData.Type.OTHER),false,null);
            if (!(mc.gui.screen() instanceof AlertScreen)) throw new AssertionError("Missing sign-in notice");
            var list = new ServerList(mc);
            list.add(new ServerData("Saved world", SHORT, ServerData.Type.OTHER), false);
            list.save();
            step = 0;
            fixture();
            mc.gui.setScreen(hub);
            saved = hub.getServers().get(SHORT);
        } else if (step < LABELS.length) {
            if (saved.motd == null || !saved.motd.getString().endsWith(LABELS[step])) {
                if (System.currentTimeMillis()-stepAt > 12000) throw new AssertionError("Expected "+LABELS[step]+" on the visible row, got "+saved.motd);
                return;
            }
            if (step == 2) {
                var old = new ServerData("Legacy", ID+".coreless.invalid:25565", ServerData.Type.OTHER);
                new net.minecraft.client.multiplayer.ServerStatusPinger().pingServer(old,()->{},()->{},null);
                if (!old.motd.getString().endsWith("Online")) throw new AssertionError("Old address missed live status");
            }
            step++;
            if (step < LABELS.length) fixture();
            else {
                ConnectScreen.startConnecting(mc.gui.screen(),mc,ServerAddress.parseString(SHORT),saved,false,null);
                if (!(mc.gui.screen() instanceof GenericMessageScreen)) throw new AssertionError("Short address did not dispatch");
            }
        } else if (step == LABELS.length && Files.exists(Path.of("unbox-social-command.json"))) {
            Files.copy(Path.of("unbox-social-command.json"),Path.of("probe-result.json"));
            step++;
            mc.stop();
        }
    }
}
