package dev.unbox.client.mixin;
import dev.unbox.client.SharedWorldSession;
import net.minecraft.client.server.IntegratedServer;
import net.minecraft.server.players.NameAndId;
import net.minecraft.server.permissions.LevelBasedPermissionSet;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.chunk.storage.RegionStorageInfo;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.*;
import java.util.function.BooleanSupplier;

@Mixin(IntegratedServer.class)
abstract class SharedServerMixin {
    private IntegratedServer sharedServer() { return (IntegratedServer)(Object)this; }
    @Inject(method="getProfilePermissions",at=@At("HEAD"),cancellable=true)
    private void guestPermissions(NameAndId player,CallbackInfoReturnable<LevelBasedPermissionSet> ci) {
        var owner=SharedWorldSession.owner(sharedServer());
        if (owner!=null && !owner.equals(player.id())) {
            var op=sharedServer().getPlayerList().getOps().get(player);
            ci.setReturnValue(op==null?LevelBasedPermissionSet.ALL:op.permissions());
        }
    }
    @Inject(method="processPacketsAndTick",at=@At("HEAD"),cancellable=true)
    private void checkLease(boolean heartbeat,CallbackInfo ci) { if (SharedWorldSession.fence(sharedServer())) ci.cancel(); }
    @Inject(method="tickServer",at=@At("TAIL"))
    private void checkpoint(BooleanSupplier wait,CallbackInfo ci) { SharedWorldSession.checkpoint(sharedServer()); }
    @Inject(method="halt",at=@At("HEAD"))
    private void orderly(boolean wait,CallbackInfo ci) { SharedWorldSession.halt(sharedServer()); }
    @Inject(method="stopServer",at=@At("HEAD"))
    private void stopping(CallbackInfo ci) { SharedWorldSession.stopping(sharedServer()); }
    @Inject(method="stopServer",at=@At("RETURN"))
    private void closed(CallbackInfo ci) { SharedWorldSession.closed(sharedServer()); }
    @Inject(method="reportChunkSaveFailure",at=@At("HEAD"))
    private void saveFailure(Throwable failure,RegionStorageInfo region,ChunkPos pos,CallbackInfo ci) { SharedWorldSession.saveFailed(sharedServer()); }
}
