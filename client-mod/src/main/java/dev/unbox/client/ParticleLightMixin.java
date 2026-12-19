package dev.unbox.client.mixin;

import dev.unbox.client.ParticleLightCache;
import net.minecraft.client.particle.Particle;
import net.minecraft.core.BlockPos;
import net.minecraft.world.level.BlockAndLightGetter;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Redirect;

// The original chunk check and any per-particle brightness adjustment stay in place.
@Mixin(value = Particle.class, priority = 900)
public class ParticleLightMixin {
    @Redirect(method = "getLightCoords", at = @At(value = "INVOKE",
        target = "Lnet/minecraft/util/LightCoordsUtil;getLightCoords(Lnet/minecraft/world/level/BlockAndLightGetter;Lnet/minecraft/core/BlockPos;)I"), require = 0)
    private int unbox$blockLight(BlockAndLightGetter level, BlockPos pos) {
        return ParticleLightCache.light(level, pos);
    }
}
