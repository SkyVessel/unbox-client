package dev.unbox.client.mixin;

import dev.unbox.client.ModOptions;
import dev.unbox.client.OfficialFeatures;
import java.util.List;
import java.util.stream.Collectors;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(targets="dev.unbox.client.ModOptions", remap=false)
abstract class OfficialCatalogMixin {
    @Shadow @Final @Mutable public static List<ModOptions.Mod> MODS;

    @Unique private static List<ModOptions.Mod> unboxAllModules;

    @Inject(method="<clinit>", at=@At("TAIL"))
    private static void unboxFilterCatalog(CallbackInfo ci) {
        unboxAllModules = MODS;
        MODS = MODS.stream().filter(mod -> !OfficialFeatures.removed(mod.id())).collect(Collectors.toUnmodifiableList());
    }

    // Internal lookups (e.g. saved HUD positions) can still resolve a hidden module.
    @Inject(method="mod", at=@At("HEAD"), cancellable=true)
    private static void unboxFindHidden(String id, CallbackInfoReturnable<ModOptions.Mod> result) {
        if (OfficialFeatures.removed(id)) {
            for (ModOptions.Mod mod : unboxAllModules) {
                if (mod.id().equals(id)) { result.setReturnValue(mod); return; }
            }
        }
    }
}
