package dev.unbox.client.mixin;

import dev.unbox.client.ModOptions;
import dev.unbox.client.OfficialFeatures;
import java.util.List;
import java.util.stream.Collectors;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(targets="dev.unbox.client.PvpModules", remap=false)
abstract class OfficialPvpCatalogMixin {
    @Inject(method="entries", at=@At("RETURN"), cancellable=true)
    private static void unboxFilterPvp(CallbackInfoReturnable<List<ModOptions.Mod>> result) {
        result.setReturnValue(result.getReturnValue().stream().filter(m -> !OfficialFeatures.removed(m.id()))
            .collect(Collectors.toUnmodifiableList()));
    }
}
