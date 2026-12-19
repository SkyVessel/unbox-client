package dev.unbox.client.mixin;

import dev.unbox.client.ParticleLightCache;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.particle.ParticleEngine;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ParticleEngine.class)
public class ParticleLightPassMixin {
    @Shadow protected ClientLevel level;

    @Inject(method = "extract", at = @At("HEAD"))
    private void unbox$beginParticleLight(CallbackInfo ci) {
        ParticleLightCache.begin(level);
    }

    @Inject(method = "extract", at = @At("RETURN"))
    private void unbox$endParticleLight(CallbackInfo ci) {
        ParticleLightCache.end();
    }
}
