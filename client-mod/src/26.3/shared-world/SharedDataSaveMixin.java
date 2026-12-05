package dev.unbox.client.mixin;

import dev.unbox.client.SharedWorldSession;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.world.level.saveddata.SavedDataType;
import net.minecraft.world.level.storage.SavedDataStorage;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(SavedDataStorage.class)
abstract class SharedDataSaveMixin {
    @Inject(method="tryWrite",at=@At(value="INVOKE",target="Lorg/slf4j/Logger;error(Ljava/lang/String;Ljava/lang/Object;Ljava/lang/Object;)V"))
    private void retryData(SavedDataType<?> type,CompoundTag data,CallbackInfo ci) {
        var store=(SavedDataStorage)(Object)this;
        // Vanilla clears dirty before the asynchronous write. Re-serialize the live value on retry.
        SharedWorldSession.retryWrite(store,type,()->store.get(type).setDirty(),"Minecraft could not save world data.");
    }
}
