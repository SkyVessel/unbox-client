package dev.unbox.client.mixin;
import dev.unbox.client.SharedWorldSession;
import net.minecraft.server.MinecraftServer;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.*;
import java.util.UUID;

@Mixin(MinecraftServer.class)
abstract class SharedSaveMixin {
    @ModifyArg(method="saveAllChunks",at=@At(value="INVOKE",target="Lnet/minecraft/world/level/storage/LevelStorageSource$LevelStorageAccess;saveDataTag(Lnet/minecraft/world/level/storage/WorldData;Ljava/util/UUID;)V"),index=1)
    private UUID originalOwner(UUID localPlayer) {
        UUID owner=SharedWorldSession.owner((MinecraftServer)(Object)this);
        return owner==null?localPlayer:owner;
    }
    @Inject(method="saveAllChunks",at=@At("RETURN"))
    private void flushed(boolean quiet,boolean flush,boolean force,CallbackInfoReturnable<Boolean> ci) {
        if(flush) SharedWorldSession.saveResult((MinecraftServer)(Object)this,ci.getReturnValue());
    }
}
