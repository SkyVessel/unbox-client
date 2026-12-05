package dev.unbox.client.mixin;
import dev.unbox.client.SharedWorldSession;
import net.minecraft.world.level.storage.LevelStorageSource;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(LevelStorageSource.LevelStorageAccess.class)
abstract class SharedLevelSaveMixin {
    @Inject(method="saveLevelData(Lnet/minecraft/nbt/CompoundTag;)V",at=@At(value="INVOKE",target="Lorg/slf4j/Logger;error(Ljava/lang/String;Ljava/lang/Object;Ljava/lang/Object;)V"))
    private void levelSaveFailed(CallbackInfo ci) { SharedWorldSession.storageFailure("Minecraft could not save level.dat."); }
}
