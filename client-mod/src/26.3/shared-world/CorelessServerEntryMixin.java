package dev.unbox.client.mixin;

import dev.unbox.client.CorelessServerStatus;
import dev.unbox.client.SharedWorldSession;
import net.minecraft.client.gui.screens.multiplayer.ServerSelectionList;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ServerSelectionList.OnlineServerEntry.class)
abstract class CorelessServerEntryMixin {
    @Shadow @Final private ServerData serverData;
    @Shadow private Component statusIconTooltip;
    @Shadow protected abstract void refreshStatus();
    @Unique private long unboxNextStatusRead;

    @Inject(method="extractContent", at=@At("HEAD"))
    private void unboxRefreshWorld(CallbackInfo ci) {
        long now = net.minecraft.util.Util.getMillis();
        if (now < unboxNextStatusRead) return;
        unboxNextStatusRead = now + 1000;
        String key = SharedWorldSession.corelessId(ServerAddress.parseString(serverData.ip));
        if (key.isEmpty()) return;
        CorelessServerStatus.apply(serverData, key);
        refreshStatus();
        statusIconTooltip = serverData.motd;
    }
}
