package dev.unbox.client;
import java.util.Optional;
import java.util.function.Consumer;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.server.level.ServerPlayer;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.client.event.ClientPlayerNetworkEvent;
import net.minecraftforge.event.GameShuttingDownEvent;
import net.minecraftforge.event.server.*;
import net.minecraftforge.event.entity.player.PlayerEvent;
import net.minecraftforge.event.entity.living.LivingDeathEvent;
import net.minecraftforge.network.*;
import net.minecraftforge.network.simple.SimpleChannel;
final class MapTransport {
 private static final SimpleChannel CHANNEL=NetworkRegistry.newSimpleChannel(new ResourceLocation("unbox","world"),()->"1",NetworkRegistry.acceptMissingOr("1"), NetworkRegistry.acceptMissingOr("1"));
 private static <T> void register(int index,Class<T> type,LegacyCodec<FriendlyByteBuf,T> codec,Consumer<T> receiver){
  CHANNEL.registerMessage(index,type,codec.writer(),codec.reader(),(packet,context)->{
   var ctx=context.get();ctx.enqueueWork(()->receiver.accept(packet));ctx.setPacketHandled(true);
  },Optional.of(NetworkDirection.PLAY_TO_CLIENT));
 }
 static void init(){
  register(0,MapSharing.WorldPacket.class,MapSharing.WorldPacket.CODEC,WorldMap::receiveWorld);
  register(1,NameBadges.Packet.class,NameBadges.Packet.CODEC,NameBadges::receive);
  register(2,SurvivalHostMods.HostState.class,SurvivalHostMods.HostState.CODEC,SurvivalHostMods::receive);
  register(3,GraveKeeper.HostState.class,GraveKeeper.HostState.CODEC,GraveKeeper::receive);
  register(4,MapSharing.DeathPacket.class,MapSharing.DeathPacket.CODEC,p->WorldMap.death(p.death()));
  var bus=MinecraftForge.EVENT_BUS;
  bus.addListener((ServerStartedEvent e)->MapSharing.started(e.getServer()));
  bus.addListener((ServerStoppedEvent e)->MapSharing.stopped(e.getServer()));
  bus.addListener((PlayerEvent.PlayerLoggedInEvent e)->{if(e.getEntity() instanceof ServerPlayer p)MapSharing.joined(p,p.server);});
  bus.addListener((LivingDeathEvent e)->{if(e.getEntity() instanceof ServerPlayer p)MapSharing.died(p);});
  bus.addListener((ClientPlayerNetworkEvent.LoggingOut e)->{WorldMap.disconnected();SurvivalHostMods.clearClientHost();});
  bus.addListener((GameShuttingDownEvent e)->{WorldMap.shutdown();WorldFeatures.shutdown();JoinDiagnostics.shutdown();});
 }
 static boolean canSend(ServerPlayer p){return CHANNEL.isRemotePresent(p.connection.connection);}
 static boolean canSendWorld(ServerPlayer p){return canSend(p);}
 static boolean badgeCapable(ServerPlayer p){return canSend(p);}
 static boolean canSendSurvivalHostState(ServerPlayer p){return canSend(p);}
 static boolean canSendHostState(ServerPlayer p){return canSend(p);}
 static void send(ServerPlayer p,MapSharing.DeathPacket d){to(p,d);}
 static void sendWorld(ServerPlayer p,MapSharing.WorldPacket d){to(p,d);}
 static void sendBadge(ServerPlayer p,NameBadges.Packet d){to(p,d);}
 static void sendHostState(ServerPlayer p,GraveKeeper.HostState d){to(p,d);}
 static void sendSurvivalHostState(ServerPlayer p,SurvivalHostMods.HostState d){to(p,d);}
 private static void to(ServerPlayer p,Object packet){CHANNEL.send(PacketDistributor.PLAYER.with(()->p),packet);}
}
