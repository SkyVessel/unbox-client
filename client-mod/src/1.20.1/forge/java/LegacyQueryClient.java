package dev.unbox.client.mixin;
import dev.unbox.client.LoginTransport;
import net.minecraft.client.multiplayer.ClientHandshakePacketListenerImpl;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.login.ClientboundCustomQueryPacket;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
@Mixin(ClientHandshakePacketListenerImpl.class)
public class LegacyQueryClient {
 @Inject(method="handleCustomQuery",at=@At("HEAD"),cancellable=true)
 private void unboxQuery(ClientboundCustomQueryPacket p,CallbackInfo ci){if(LoginTransport.ours(p.getIdentifier())){LoginTransport.query((ClientHandshakePacketListenerImpl)(Object)this,p);ci.cancel();}}
 @Inject(method="onDisconnect",at=@At("HEAD"))
 private void unboxClose(Component d,CallbackInfo ci){LoginTransport.close((ClientHandshakePacketListenerImpl)(Object)this);}
}
