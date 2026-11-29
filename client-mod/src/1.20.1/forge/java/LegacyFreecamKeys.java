package dev.unbox.client.mixin;

import dev.unbox.client.FreecamController;
import dev.unbox.client.UnboxClient;
import net.minecraft.client.Minecraft;
import net.minecraftforge.event.TickEvent;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Pseudo;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Pseudo
@Mixin(targets = "net.xolt.freecam.event.ClientEvents$ClientForgeEvents", remap = false)
public abstract class LegacyFreecamKeys {
    @Inject(method = "clientTick", at = @At("HEAD"), cancellable = true, remap = false)
    private static void beforeKeys(TickEvent.ClientTickEvent event, CallbackInfo callback) {
        Minecraft game = Minecraft.getInstance();
        boolean enabled = UnboxClient.enabled("freecam");
        if (enabled && game.screen == null) return;
        if (!enabled) FreecamController.stop();
        for (var key : game.options.keyMappings) {
            if (key.getName().startsWith("key.freecam.")) while (key.consumeClick()) {}
        }
        callback.cancel();
    }
}
