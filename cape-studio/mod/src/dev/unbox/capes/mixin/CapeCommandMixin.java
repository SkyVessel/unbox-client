package dev.unbox.capes.mixin;

import dev.unbox.capes.CapeUpload;

import net.minecraft.client.multiplayer.ClientPacketListener;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ClientPacketListener.class)
abstract class CapeCommandMixin {
    @Inject(method="sendCommand", at=@At("HEAD"), cancellable=true)
    private void unboxCapes$command(String command, CallbackInfo ci) {
        if (!command.equals("unboxcape") && !command.startsWith("unboxcape ")) return;
        ci.cancel();
        CapeUpload.command(command.strip());
    }
}
