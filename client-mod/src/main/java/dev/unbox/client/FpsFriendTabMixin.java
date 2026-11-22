package dev.unbox.client.mixin;

import dev.unbox.client.FpsFriendWorlds;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(JoinMultiplayerScreen.class)
abstract class FpsFriendTabMixin extends Screen {
 protected FpsFriendTabMixin(Component title){super(title);}
 @Inject(method="init",at=@At("TAIL"))
 private void unboxFriendTab(CallbackInfo callback){
  addRenderableWidget(Button.builder(Component.literal("Servers"),b->{}).bounds(5,2,48,16).build()).active=false;
  addRenderableWidget(Button.builder(Component.literal("Friend worlds"),b->minecraft.setScreen(new FpsFriendWorlds(this))).bounds(55,2,78,16).build());
 }
}
