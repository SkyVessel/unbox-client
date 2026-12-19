package dev.unbox.client;

import java.util.Arrays;
import net.minecraft.core.BlockPos;
import net.minecraft.util.LightCoordsUtil;
import net.minecraft.world.level.BlockAndLightGetter;

/** Share block lighting only within one particle extraction on the same thread and level. */
public final class ParticleLightCache {
    private static final ThreadLocal<ParticleLightCache> LOCAL = ThreadLocal.withInitial(ParticleLightCache::new);
    private final BlockPos[] positions = new BlockPos[256];
    private final int[] lights = new int[positions.length];
    private BlockAndLightGetter level;

    public static void begin(BlockAndLightGetter level) {
        ParticleLightCache cache = LOCAL.get();
        Arrays.fill(cache.positions, null);
        cache.level = level;
    }

    public static void end() {
        LOCAL.get().level = null;
    }

    public static int light(BlockAndLightGetter level, BlockPos pos) {
        ParticleLightCache cache = LOCAL.get();
        if (cache.level != level) return LightCoordsUtil.getLightCoords(level, pos);
        int slot = pos.hashCode() & (cache.positions.length - 1);
        if (pos.equals(cache.positions[slot])) return cache.lights[slot];
        int value = LightCoordsUtil.getLightCoords(level, pos);
        cache.positions[slot] = pos.immutable();
        cache.lights[slot] = value;
        return value;
    }
}
