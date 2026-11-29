package dev.unbox.client.mixin;

import dev.unbox.client.OfficialFeatures;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(targets={"dev.unbox.client.UnboxClient", "dev.unbox.client.ClientFeaturePolicy"}, remap=false)
abstract class OfficialSettingsMixin {
    @Inject(method="configured(Ljava/lang/String;)Z", at=@At("HEAD"), cancellable=true)
    private static void unboxRemovedSetting(String key, CallbackInfoReturnable<Boolean> result) {
        if (OfficialFeatures.removed(key)) result.setReturnValue(false);
    }
}
