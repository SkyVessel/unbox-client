package dev.unbox.client.mixin;
import dev.unbox.client.LoginTransport;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.network.ServerLoginPacketListenerImpl;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.login.ServerboundCustomQueryPacket;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
@Mixin(ServerLoginPacketListenerImpl.class)
public class LegacyQueryServer {
 @Shadow @Final private MinecraftServer server;
 @Inject(method="handleCustomQueryPacket",at=@At("HEAD"),cancellable=true)
 private void unboxAnswer(ServerboundCustomQueryPacket p,CallbackInfo ci){if(LoginTransport.ours(p.getTransactionId())){LoginTransport.answer((ServerLoginPacketListenerImpl)(Object)this,server,p);ci.cancel();}}
 @Inject(method="placeNewPlayer",at=@At("RETURN"))
 private void unboxFinish(net.minecraft.server.level.ServerPlayer p,CallbackInfo ci){LoginTransport.finish((ServerLoginPacketListenerImpl)(Object)this);}
 @Inject(method="onDisconnect",at=@At("HEAD"))
 private void unboxClose(Component d,CallbackInfo ci){LoginTransport.close((ServerLoginPacketListenerImpl)(Object)this,server);}
}
