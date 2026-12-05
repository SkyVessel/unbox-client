package dev.unbox.capes.mixin;

import dev.unbox.capes.CapeTextures;

import net.minecraft.client.multiplayer.PlayerInfo;
import net.minecraft.core.ClientAsset;
import net.minecraft.world.entity.player.PlayerSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(PlayerInfo.class)
abstract class PlayerCapeMixin {
    @Inject(method="getSkin", at=@At("RETURN"), cancellable=true)
    private void unboxCapes$skin(CallbackInfoReturnable<PlayerSkin> result) {
        var player = (PlayerInfo)(Object)this;
        var cape = CapeTextures.get(player.getProfile().id());
        if (cape == null) return;
        var skin = result.getReturnValue();
        result.setReturnValue(new PlayerSkin(skin.body(), cape, skin.elytra(), skin.model(), skin.secure()));
    }
}
