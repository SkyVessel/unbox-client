package dev.unbox.client.mixin;
import com.google.gson.JsonObject;
import dev.unbox.client.SharedWorldSession;
import dev.unbox.client.SocialBridge;
import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.*;
import java.util.List;

@Mixin(value=SocialBridge.class,remap=false)
abstract class SharedSocialMixin {
    @Shadow private static volatile JsonObject room;
    @Shadow private static volatile String relay;
    @Inject(method="tick",at=@At("HEAD"))
    private static void sharedTick(Minecraft mc,CallbackInfo ci) { SharedWorldSession.tick(mc,room,relay); }
    @Redirect(method={"invite","acceptedFriend","relayRequested","lambda$tick$3"},at=@At(value="INVOKE",target="Ldev/unbox/client/SocialBridge;rows(Ljava/lang/String;)Ljava/util/List;"))
    private static List<JsonObject> sharedPeers(String key) { return SharedWorldSession.active()?SharedWorldSession.members():SocialBridge.rows(key); }
    @Inject(method="verifiedAccount",at=@At("HEAD"),cancellable=true)
    private static void registeredAccount(CallbackInfoReturnable<Boolean> ci) {
        var v=SocialBridge.view;
        if (SharedWorldSession.active() && SocialBridge.flag(v,"connected") && v.has("self") &&
            "unbox".equals(SocialBridge.text(v.getAsJsonObject("self"),"kind"))) ci.setReturnValue(true);
    }
    @Inject(method="join",at=@At("HEAD"),cancellable=true)
    private static void onlySharedRoom(String id,CallbackInfo ci) {
        if (SharedWorldSession.active() && SocialBridge.availableWorlds().stream().noneMatch(i->id.equals(SocialBridge.text(i,"id")) && SharedWorldSession.expected(i))) ci.cancel();
    }
}
