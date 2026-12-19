package dev.unbox.client.mixin;
import dev.unbox.client.SharedWorldSession;
import dev.unbox.client.SocialBridge;
import net.minecraft.network.chat.Component;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.players.*;
import net.minecraft.world.level.storage.PlayerDataStorage;
import org.spongepowered.asm.mixin.*;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.*;
import java.net.SocketAddress;
import java.util.Optional;
import java.io.*;

@Mixin(PlayerList.class)
abstract class SharedPlayersMixin {
    @Shadow @Final private MinecraftServer server;
    @Shadow @Final private PlayerDataStorage playerIo;
    @Shadow @Final private ServerOpList ops;
    @Inject(method="loadPlayerData",at=@At("HEAD"),cancellable=true)
    private void ownInventory(NameAndId player,CallbackInfoReturnable<Optional<CompoundTag>> ci) {
        if (SharedWorldSession.owner(server)!=null) ci.setReturnValue(playerIo.load(player));
    }
    @ModifyArg(method="<init>",at=@At(value="INVOKE",target="Lnet/minecraft/server/players/ServerOpList;<init>(Ljava/io/File;Lnet/minecraft/server/notifications/NotificationService;)V"),index=0)
    private File worldOperators(File original) { return SharedWorldSession.ops(original); }
    @Inject(method="<init>",at=@At("RETURN"))
    private void restoreOperators(CallbackInfo ci) throws IOException {
        if (SharedWorldSession.owner(server)!=null && ops.getFile().isFile()) ops.load();
    }
    @Inject(method="canPlayerLogin",at=@At("HEAD"),cancellable=true)
    private void privateWorld(SocketAddress address,NameAndId player,CallbackInfoReturnable<Component> ci) {
        if (SharedWorldSession.owner(server)!=null && !(address instanceof io.netty.channel.local.LocalAddress) &&
            (!SharedWorldSession.isMember(player.id()) || !SocialBridge.privateAuthentication() || !SocialBridge.allowed(player.id())))
            ci.setReturnValue(Component.literal("A shared world invitation is required."));
    }
}
