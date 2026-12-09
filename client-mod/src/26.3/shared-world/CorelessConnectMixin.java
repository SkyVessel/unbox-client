package dev.unbox.client.mixin;

import dev.unbox.client.SharedWorldSession;
import dev.unbox.client.SocialLogin;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.AlertScreen;
import net.minecraft.network.chat.Component;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.TransferState;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(ConnectScreen.class)
abstract class CorelessConnectMixin {
    @Inject(method="startConnecting",at=@At("HEAD"),cancellable=true)
    private static void corelessAddress(Screen parent,Minecraft mc,ServerAddress dest,ServerData data,
                                        boolean quick,TransferState transfer,CallbackInfo ci){
        if(SocialLogin.hasPendingInvitation())return;
        if(SharedWorldSession.connectAddress(parent,mc,dest)){
            ci.cancel();
        }else if("local".equals(System.getProperty("unbox.accountKind","microsoft"))){
            mc.gui.setScreen(new AlertScreen(()->mc.gui.setScreen(parent), Component.literal("Microsoft sign-in required"),
                Component.literal("Sign in with Microsoft to join a public server, or choose a shared Coreless world.")));
            ci.cancel();
        }
    }
}
