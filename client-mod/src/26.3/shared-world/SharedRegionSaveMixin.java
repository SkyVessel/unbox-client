package dev.unbox.client.mixin;

import dev.unbox.client.SharedWorldSession;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.chunk.storage.IOWorker;
import net.minecraft.world.level.chunk.storage.RegionFileStorage;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import java.io.IOException;

@Mixin(IOWorker.class)
abstract class SharedRegionSaveMixin {
    @Redirect(method="runStore",at=@At(value="INVOKE",target="Lnet/minecraft/world/level/chunk/storage/RegionFileStorage;write(Lnet/minecraft/world/level/ChunkPos;Lnet/minecraft/nbt/CompoundTag;)V"))
    private void rememberChunk(RegionFileStorage store,ChunkPos pos,CompoundTag data) throws IOException {
        try {
            store.write(pos,data);
            SharedWorldSession.didWrite(store,pos);
        } catch(IOException e) {
            var worker=(IOWorker)(Object)this;
            SharedWorldSession.retryWrite(store,pos,()->worker.store(pos,data).thenCompose(v->worker.synchronize(true)).join(),"Minecraft could not save a region file.");
            throw e;
        }
    }
}
