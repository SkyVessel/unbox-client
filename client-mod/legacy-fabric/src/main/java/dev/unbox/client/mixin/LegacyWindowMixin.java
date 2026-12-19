package dev.unbox.client.mixin;
import com.mojang.blaze3d.platform.Window;
import java.io.InputStream;
import org.lwjgl.system.Platform;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
@Mixin(Window.class)
abstract class LegacyWindowMixin {
    // Cocoa does not support GLFW window icons. The old game shows a fatal modal on this error.
    @Inject(method="setIcon", at=@At("HEAD"), cancellable=true)
    private void unboxUseApplicationIcon(InputStream small, InputStream large, CallbackInfo callback) {
        if (Platform.get() == Platform.MACOSX) callback.cancel();
    }
}
