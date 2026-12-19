package dev.unbox.client;
import java.util.*;
import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.network.RegistryFriendlyByteBuf;
import net.minecraft.network.codec.StreamCodec;
import net.minecraft.network.protocol.common.custom.CustomPacketPayload;
import net.minecraft.resources.Identifier;
import net.minecraft.network.chat.*;
import net.minecraft.server.MinecraftServer;
/** Optional, server-observed capability. Vanilla players never receive a badge by name alone. */
public final class NameBadges {
 public record Packet(List<UUID> players) implements CustomPacketPayload {
  public static final Type<Packet> TYPE=new Type<>(Identifier.fromNamespaceAndPath("unbox","name_badges"));
  public static final StreamCodec<RegistryFriendlyByteBuf,Packet> CODEC=CustomPacketPayload.codec((p,b)->{if(p.players.size()>2048)throw new IllegalArgumentException("Invalid badge roster");b.writeVarInt(p.players.size());for(var id:p.players)b.writeUUID(id);},b->{int n=b.readVarInt();if(n<0||n>2048)throw new IllegalArgumentException("Invalid badge roster");var ids=new ArrayList<UUID>();for(int i=0;i<n;i++)ids.add(b.readUUID());return new Packet(ids);});
  public Type<Packet> type(){return TYPE;}
 }
 private static Set<UUID> players=Set.of();private static Set<UUID> cloud=Set.of();private static Object connection;private static List<UUID> sent=List.of();private static MinecraftServer server;private static int ticks,lastSent;
 // Cache only the decorated text. A player's visibility and logo can change between frames.
 private static final Map<UUID,Label> labels=new LinkedHashMap<>(128,.75f,true){
  protected boolean removeEldestEntry(Map.Entry<UUID,Label> eldest){return size()>512;}
 };
 private static final class Label {
  final String key;
  String logo;
  Component name,decorated;
  Label(UUID id){key=id.toString().replace("-","");}
 }
 private static UUID viewer;
 private static String dashedViewer,compactViewer;
 private static void connectionChanged(Object active){
  if(connection==active)return;
  connection=active;players=Set.of();cloud=Set.of();labels.clear();
 }
 public static void receive(Packet packet){connectionChanged(Minecraft.getInstance().getConnection());players=Set.copyOf(packet.players());}
 public static boolean known(UUID id){var mc=Minecraft.getInstance();if(mc.player!=null&&id.equals(mc.player.getUUID()))return true;return connection==mc.getConnection()&&(players.contains(id)||cloud.contains(id));}
 public static boolean currentView(){return currentView(SocialBridge.view);}
 private static boolean currentView(JsonObject view){
  var updated=view.get("updated");
  if(updated==null||!SocialBridge.flag(view,"connected")||System.currentTimeMillis()-updated.getAsLong()>=60000||!view.has("self"))return false;
  UUID account=Minecraft.getInstance().getUser().getProfileId();
  if(!account.equals(viewer)){
   viewer=account;dashedViewer=account.toString();compactViewer=dashedViewer.replace("-","");
  }
  String self=SocialBridge.text(view.getAsJsonObject("self"),"uuid");
  return self.equalsIgnoreCase(compactViewer)||self.equalsIgnoreCase(dashedViewer);
 }
 public static String bundledLogo(JsonObject logo){String id=logo==null?"":SocialBridge.text(logo,"id");return "unbox-creator-crown".equals(id)||"unbox-fluttering-cash".equals(id)?id:"badge";}
 public static String friendLogo(JsonObject friend){return SocialBridge.text(friend,"kind").equals("microsoft")&&friend.has("logo")&&friend.get("logo").isJsonObject()?bundledLogo(friend.getAsJsonObject("logo")):"badge";}
 public static String logo(UUID id){return logo(labels.computeIfAbsent(id,Label::new));}
 private static String logo(Label label){
  var view=SocialBridge.view;
  var logos=view.get("playerLogos");
  if(logos==null||!logos.isJsonObject()||!currentView(view))return "badge";
  var selected=logos.getAsJsonObject().get(label.key);
  return selected!=null&&selected.isJsonObject()?bundledLogo(selected.getAsJsonObject()):"badge";
 }
 // Team prefixes and suffixes can be mutated in place. Preserve styles and translations.
 private static Component snapshot(Component source){
  var copy=source.plainCopy().setStyle(source.getStyle());
  for(var child:source.getSiblings())copy.append(snapshot(child));
  return copy;
 }
 public static Component prefix(UUID id,Component name){
  Label label=labels.computeIfAbsent(id,Label::new);
  String logo=logo(label);
  if(logo.equals(label.logo)&&name.equals(label.name))return label.decorated;
  String glyph=switch(logo){case "unbox-creator-crown"->"\ue001";case "unbox-fluttering-cash"->"\ue002";default->"\ue000";};
  label.name=snapshot(name);
  label.logo=logo;
  label.decorated=Component.empty().append(Component.literal(glyph).withStyle(Style.EMPTY.withFont(new FontDescription.Resource(Identifier.fromNamespaceAndPath("unbox","name_badge"))).withColor(0xffffff))).append(Component.literal(" ")).append(label.name);
  return label.decorated;
 }
 public static void tick(){var mc=Minecraft.getInstance();connectionChanged(mc.getConnection());if(++ticks%20!=0)return;var ids=new HashSet<UUID>();var view=SocialBridge.view;boolean current=currentView(view);if(current&&view.has("badges")&&view.get("badges").isJsonArray())for(var value:view.getAsJsonArray("badges"))try{ids.add(UUID.fromString(value.getAsString().replaceFirst("(........)(....)(....)(....)(............)","$1-$2-$3-$4-$5")));}catch(Exception ignored){}cloud=Set.copyOf(ids);var s=mc.getSingleplayerServer();if(s!=server){server=s;sent=List.of();lastSent=0;}if(s==null)return;
  s.execute(()->{var roster=s.getPlayerList().getPlayers().stream().filter(MapTransport::badgeCapable).map(p->p.getUUID()).distinct().sorted().limit(2048).toList();if(roster.equals(sent)&&ticks-lastSent<200)return;sent=roster;lastSent=ticks;var packet=new Packet(roster);for(var p:s.getPlayerList().getPlayers())if(MapTransport.badgeCapable(p))MapTransport.sendBadge(p,packet);});
 }
}
