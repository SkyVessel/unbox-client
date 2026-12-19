package dev.unbox.client.mixin;
import dev.unbox.client.SharedWorldSession;
import net.minecraft.world.level.storage.PlayerDataStorage;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(PlayerDataStorage.class)
abstract class SharedPlayerSaveMixin {
    @Inject(method="save",at=@At(value="INVOKE",target="Lorg/slf4j/Logger;warn(Ljava/lang/String;Ljava/lang/Object;)V"))
    private void playerSaveFailed(net.minecraft.world.entity.player.Player player,CallbackInfo ci) {
        var store=(PlayerDataStorage)(Object)this;
        SharedWorldSession.retryWrite(store,player.getUUID(),()->store.save(player),"Minecraft could not save player data.");
    }
}
