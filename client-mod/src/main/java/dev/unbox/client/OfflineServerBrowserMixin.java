package dev.unbox.client.mixin;

import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Update the prebuilt clients' browser without changing their private connection gate. */
@Mixin(targets="dev.unbox.client.MultiplayerHubScreen", remap=false)
abstract class OfflineServerBrowserMixin {
    @Inject(method="publicAllowed()Z", at=@At("HEAD"), cancellable=true)
    private void browseOffline(CallbackInfoReturnable<Boolean> result) {
        if ("local".equals(System.getProperty("unbox.accountKind"))) result.setReturnValue(true);
    }
}
