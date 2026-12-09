package dev.unbox.client.mixin;

import dev.unbox.client.SharedWorldSession;
import dev.unbox.client.CorelessServerStatus;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.ServerStatusPinger;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.server.network.EventLoopGroupHolder;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ServerStatusPinger.class)
abstract class CorelessStatusMixin {
    @Inject(method="pingServer",at=@At("HEAD"),cancellable=true)
    private void corelessStatus(ServerData data,Runnable iconChanged,Runnable pingFinished,EventLoopGroupHolder group,CallbackInfo ci){
        String world=SharedWorldSession.corelessId(ServerAddress.parseString(data.ip));
        if(world.isEmpty())return;
        CorelessServerStatus.apply(data, world);
        ci.cancel();
    }
}
