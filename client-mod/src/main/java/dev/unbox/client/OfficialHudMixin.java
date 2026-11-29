package dev.unbox.client.mixin;

import dev.unbox.client.OfficialFeatures;
import java.util.List;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(targets="dev.unbox.client.ClientHud", remap=false)
abstract class OfficialHudMixin {
    @Shadow @Final @Mutable public static List<String> IDS;

    @Inject(method="<clinit>", at=@At("TAIL"))
    private static void unboxFilterHud(CallbackInfo ci) {
        IDS = List.copyOf(OfficialFeatures.visibleIds(IDS));
    }
}
