package dev.unbox.client.mixin;
import dev.unbox.client.SharedWorldSession;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import java.util.List;
import java.util.concurrent.CompletableFuture;

@Mixin(targets="dev.unbox.client.WorldReviewScreen",remap=false)
abstract class SharedReviewMixin {
    @Inject(method="show",at=@At("HEAD"),cancellable=true)
    private static void reviewedBefore(List<?> files, CompletableFuture<?> answer, CallbackInfo ci) {
        if (SharedWorldSession.confirmed(files,answer)) ci.cancel();
    }
}
