package dev.unbox.capes.mixin;
import dev.unbox.capes.CapeRenderer;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.resources.ResourceLocation;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(AbstractClientPlayer.class)
abstract class PlayerCapeMixin {
 @Inject(method="getCloakTextureLocation",at=@At("RETURN"),cancellable=true)
 private void unboxCape(CallbackInfoReturnable<ResourceLocation> result) {
  ResourceLocation cape=CapeRenderer.get((AbstractClientPlayer)(Object)this);
  if(cape!=null)result.setReturnValue(cape);
 }
}
