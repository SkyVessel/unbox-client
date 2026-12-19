package dev.unbox.client.mixin;

import dev.unbox.client.SharedWorldSession;
import dev.unbox.client.SocialBridge;
import net.minecraft.client.server.IntegratedServer;
import net.minecraft.server.players.NameAndId;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(IntegratedServer.class)
abstract class SocialOwnerMixin {
    @Inject(method="isSingleplayerOwner",at=@At("HEAD"),cancellable=true)
    private void unboxOwnerId(NameAndId player,CallbackInfoReturnable<Boolean> ci) {
        var server=(IntegratedServer)(Object)this;
        var owner=SharedWorldSession.owner(server);
        if(owner!=null) {
            ci.setReturnValue(owner.equals(player.id()));
        } else if(SocialBridge.privateAuthentication()) {
            var local=server.getSingleplayerProfile();
            ci.setReturnValue(local!=null && local.id().equals(player.id()));
        }
    }
}
