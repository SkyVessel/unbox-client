package dev.unbox.client.mixin;
import dev.unbox.client.SharedWorldSession;
import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Minecraft.class)
abstract class SharedExitMixin {
    // Catch the window close button, Pause > Save and Quit and launcher's Stop.
    @Inject(method={"stop","disconnectWithSavingScreen","disconnectFromWorld"},at=@At("HEAD"),cancellable=true)
    private void saveBeforeExit(CallbackInfo ci) { if(SharedWorldSession.requestExit()) ci.cancel(); }
    @Inject(method="disconnect(Lnet/minecraft/client/gui/screens/Screen;ZZ)V",at=@At("HEAD"),cancellable=true)
    private void saveBeforeDisconnect(CallbackInfo ci) { if(SharedWorldSession.requestExit()) ci.cancel(); }
}
