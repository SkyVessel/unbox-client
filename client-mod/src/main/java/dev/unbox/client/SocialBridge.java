package dev.unbox.client;

import com.google.gson.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.server.players.*;
import io.netty.channel.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/** Local launcher bridge; cloud credentials never enter the game directory. */
public final class SocialBridge {
 private static final Path ROOT=Platform.gameDir();
 private static final Gson JSON=new Gson();
 private static final ExecutorService IO=Executors.newSingleThreadExecutor(Thread.ofVirtual().name("unbox-friends-io",0).factory());
 public static volatile JsonObject view=new JsonObject();
 public static volatile String message="";
 private static volatile JsonObject room;
 private static volatile boolean guarded,privateAuthentication;
 private static UUID owner;
 private static final Set<UUID> INVITED=ConcurrentHashMap.newKeySet();
 public static boolean guarded(){return guarded;}
 public static boolean privateAuthentication(){return guarded&&privateAuthentication;}
 public static boolean hosting(){return room!=null;}
 public static boolean allowed(UUID id){return !guarded||INVITED.contains(id);}
 public static void stopSharing(){VoxLinkNetwork.stopHosting();SocialLogin.clearHost();INVITED.clear();if(owner!=null)INVITED.add(owner);kickUninvited();if(discovery!=null){discovery.close();discovery=null;}room=null;relay="";relayStarted=0;try{if(link.e4mc.E4mcClient.session!=null)link.e4mc.E4mcClient.session.stop();}catch(LinkageError ignored){}message="Sharing stopped. Reopen the world to host again.";}
 private static volatile String relay="",pendingJoin="";
 private static volatile boolean probing,joining;
 private static boolean directJoin,relayRetried;
 private static volatile long joinGeneration;private static Runnable switchAction;private static long switchAt;
 public static boolean joining(){return joining;}
 public static void cancelJoin(){directJoin=false;VoxLinkNetwork.cancelJoin();resumeId="";rejoined=true;IO.submit(()->{try{Files.deleteIfExists(ROOT.resolve("unbox-rejoin.json"));}catch(Exception ignored){}});JoinDecisionScreen.cancelPending();JoinDiagnostics.finish("cancelled");joinGeneration++;pendingJoin="";probing=false;joining=false;switchAction=null;EnvironmentSync.cancelPreparation();message="Join cancelled";}
 private static volatile DatagramSocket discovery;
 private static volatile ChannelHandler handler;private static volatile EventLoopGroup group;
 private static int ticks;private static volatile boolean queued;private static boolean wasWorld;
 private static volatile String pendingCommand="";private static volatile long commandAt;private static volatile boolean commandOk;
 public static boolean commandPending(){return !pendingCommand.isEmpty();}public static boolean commandSucceeded(){return commandOk;}
 private static String lastAction="",lastAck="";private static boolean rejoined,resumeLoaded;
 private static volatile String resumeId="",attemptId="",worldName="";private static long resumeUntil;
 private static final Set<String> seenInvites=ConcurrentHashMap.newKeySet();
 public static String worldName(){return worldName;}
 public static boolean resuming(){return !resumeId.isEmpty();}
 public static boolean busy(){return joining||resuming();}
 public static boolean notificationSeen(String id){id=InviteNotice.key(id,view);return seenInvites.contains(id)||rowsSeen().contains(id);}
 private static Set<String> rowsSeen(){Set<String> ids=new HashSet<>();if(view.has("seenInvites"))for(var i:view.getAsJsonArray("seenInvites"))ids.add(i.getAsString());return ids;}
 public static void seen(String id){seenInvites.add(InviteNotice.key(id,view));SocialNotifications.refresh();}
 public static List<JsonObject> availableWorlds(){return rows("invites").stream().filter(i->acceptedFriend(text(i,"sender"))&&text(i,"receiver").equals(self())&&i.get("expires").getAsLong()>System.currentTimeMillis()).toList();}
 public static void retryJoin(){String id=attemptId;cancelJoin();if(!id.isEmpty())join(id);}
 public static net.minecraft.client.gui.screens.Screen titleScreen(){restoreJoin(Minecraft.getInstance());return resuming()?new JoinProgressScreen(new UnboxHomeScreen(false)):new UnboxHomeScreen(false);}

 private static volatile long relayStarted,joinStarted;private static volatile boolean relayFailed;
 public static boolean relayFailed(){return room!=null&&relayFailed;}
 public static void retryRelay(){if(!relayFailed())return;try{if(link.e4mc.E4mcClient.session!=null)link.e4mc.E4mcClient.session.stop();}catch(LinkageError ignored){}relayStarted=0;relayFailed=false;relay="";startRelay();}
 public static void init(){JoinDiagnostics.init();SocialLogin.init();EnvironmentSync.init();try{link.e4mc.Config.INSTANCE.hostEnabled.setOverride(false);link.e4mc.Config.INSTANCE.dialtoneHostEnabled.setOverride(false);}catch(LinkageError e){message="Update the profile to enable world sharing";}}
 public static void handler(ChannelHandler h){handler=h;}public static void group(EventLoopGroup g){group=g;}
 public static void relayDomain(String domain){if(room==null||relayStarted==0){try{if(link.e4mc.E4mcClient.session!=null)link.e4mc.E4mcClient.session.stop();}catch(LinkageError ignored){}return;}if(room!=null&&relayStarted>0&&domain.matches("[a-z0-9.-]{1,200}\\.e4mc\\.link")){relay=domain;message="Internet sharing ready";}}
 public static String text(JsonObject v,String k){return v.has(k)&&!v.get(k).isJsonNull()?v.get(k).getAsString():"";}
 public static boolean flag(JsonObject v,String k){return v.has(k)&&!v.get(k).isJsonNull()&&v.get(k).getAsBoolean();}
 public static List<JsonObject> rows(String key){var out=new ArrayList<JsonObject>();if(view.has(key)&&view.get(key).isJsonArray())for(var v:view.getAsJsonArray(key))if(v.isJsonObject())out.add(v.getAsJsonObject());return out;}
 private static JsonObject read(String name){try{Path p=ROOT.resolve(name);if(Files.size(p)>200000)return new JsonObject();return JsonParser.parseString(Files.readString(p)).getAsJsonObject();}catch(Exception e){return new JsonObject();}}
 private static void write(String name,JsonObject value)throws Exception{Path p=ROOT.resolve(name),tmp=ROOT.resolve(".unbox-"+UUID.randomUUID()+".tmp");if(Files.getFileStore(ROOT).supportsFileAttributeView("posix"))Files.createFile(tmp,java.nio.file.attribute.PosixFilePermissions.asFileAttribute(java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")));else Files.createFile(tmp);Files.writeString(tmp,JSON.toJson(value));Files.move(tmp,p,StandardCopyOption.REPLACE_EXISTING);}
 public static boolean command(String op,String id){if(commandPending()){message="Wait for the previous request";return false;}commandOk=false;commandAt=System.currentTimeMillis();pendingCommand=UUID.randomUUID().toString();JsonObject c=new JsonObject();c.addProperty("requestId",pendingCommand);c.addProperty("op",op);c.addProperty("id",id);c.addProperty("at",System.currentTimeMillis());IO.submit(()->{try{write("unbox-social-command.json",c);}catch(Exception e){pendingCommand="";message="Could not contact launcher";}});return true;}
 // NeoForge constructs the mod before Minecraft's singleton exists. Restore only once the client is ready.
 private static void restoreJoin(Minecraft mc){
  if(resumeLoaded||mc==null||mc.getUser()==null)return;resumeLoaded=true;
  JsonObject resume=read("unbox-rejoin.json");
  try{
   long now=System.currentTimeMillis();
   if(!resume.has("at"))return;
   long expires=resume.has("expires")?resume.get("expires").getAsLong():resume.get("at").getAsLong()+180000;
   if(expires<=now||text(resume,"id").isEmpty())return;
   if(resume.has("accountUuid")&&!text(resume,"accountUuid").replace("-","").equals(mc.getUser().getProfileId().toString().replace("-","")))return;
   EnvironmentSync.restoreReview(resume);resumeUntil=expires;resumeId=text(resume,"id");attemptId=resumeId;seenInvites.add(resumeId);worldName=text(resume,"worldName");message="Connecting to friends and checking your invitation…";
  }catch(RuntimeException invalid){resumeId="";message="Previous invitation could not be restored. Please join again.";}
  finally{if(!resuming())try{Files.deleteIfExists(ROOT.resolve("unbox-rejoin.json"));}catch(java.io.IOException ignored){}}
 }
 public static void tick(Minecraft mc){
  restoreJoin(mc);
  JoinDiagnostics.tick(mc);
  VoxLinkNetwork.tick(room);
  if(resuming()&&System.currentTimeMillis()>resumeUntil){resumeId="";message="Invitation expired. Ask your friend for a new invitation.";}

  if(switchAction!=null&&System.currentTimeMillis()>=switchAt){var action=switchAction;switchAction=null;action.run();return;}
  if(joining&&pendingJoin.isEmpty()&&switchAction==null&&!(mc.screen instanceof JoinProgressScreen)&&!(mc.screen instanceof ConnectScreen)&&!(mc.screen instanceof JoinDecisionScreen)){
   if(mc.level!=null&&mc.player!=null&&mc.getConnection()!=null&&mc.getSingleplayerServer()==null){joining=false;seen(attemptId);JoinDiagnostics.finish("joined");message="";}
   else if(mc.screen instanceof net.minecraft.client.gui.screens.DisconnectedScreen screen){if(!retryThroughRelay(mc,screen)){joining=false;directJoin=false;JoinDiagnostics.finish("failed");message="Could not join. Retry the invitation when ready.";}}
   else if(mc.screen instanceof UnboxHomeScreen){cancelJoin();}
  }
  EnvironmentSync.tick(mc);if(commandPending()&&System.currentTimeMillis()-commandAt>20000){pendingCommand="";commandOk=false;message="Request timed out. Please retry.";}
  boolean inWorld=mc.getSingleplayerServer()!=null&&mc.level!=null;if(wasWorld&&!inWorld)stop();wasWorld=inWorld;
  if(++ticks%5!=0||queued)return;queued=true;
  JsonObject world=new JsonObject();world.add("routeSignals",VoxLinkNetwork.signals());world.addProperty("updated",System.currentTimeMillis());world.addProperty("accountName",mc.getUser().getName());world.addProperty("accountUuid",mc.getUser().getProfileId().toString().replace("-",""));world.addProperty("inWorld",inWorld);world.addProperty("canInvite",inWorld&&verifiedAccount());world.addProperty("error",message);world.addProperty("joining",busy());if(joining)world.addProperty("joiningInvite",attemptId);JsonArray seen=new JsonArray();seenInvites.forEach(seen::add);world.add("seenInvites",seen);JsonArray players=new JsonArray();var connection=mc.getConnection();if(connection!=null)connection.getOnlinePlayers().stream().map(p->p.getProfile().id()).distinct().sorted().limit(2048).forEach(id->players.add(id.toString().replace("-","")));world.add("players",players);if(room!=null){JsonObject r=room.deepCopy();if(!relay.isEmpty())r.addProperty("relay",relay);world.add("room",r);world.add("grants",SocialLogin.secrets());world.add("grantExpirations",SocialLogin.expirations());}
  IO.submit(()->{try{write("unbox-world.json",world);JsonObject next=read("unbox-social-view.json");if(next.has("updated")&&System.currentTimeMillis()-next.get("updated").getAsLong()<60000){view=next;if(flag(next,"connected")&&message.equals("Launcher disconnected"))message="";mc.execute(()->{if(guarded&&flag(next,"connected")){Set<UUID> accepted=new HashSet<>();if(owner!=null)accepted.add(owner);for(var f:rows("friends"))if(f.get("accepted").getAsInt()==1)try{accepted.add(UUID.fromString(text(f,"uuid").replaceFirst("(........)(....)(....)(....)(............)","$1-$2-$3-$4-$5")));}catch(IllegalArgumentException ignored){}INVITED.retainAll(accepted);SocialLogin.retain(INVITED);kickUninvited();}});}else{JsonObject cached=view.deepCopy();cached.addProperty("connected",false);cached.add("invites",new JsonArray());if(cached.has("friends"))for(var f:cached.getAsJsonArray("friends"))f.getAsJsonObject().addProperty("online",false);view=cached;}
   if(!rejoined&&resuming()&&flag(view,"connected")){String resume=resumeId;if(findInvite(resume)!=null)mc.execute(()->{
    // Initial resource loading can replace the title screen after login has begun.
    // Start only once the startup overlay is gone; otherwise that replacement cancels
    // the authenticated file handshake and appears as an incompatible Unbox client.
    if(!rejoined&&resume.equals(resumeId)&&mc.getOverlay()==null&&(mc.screen instanceof JoinProgressScreen||mc.screen instanceof UnboxHomeScreen)){
     rejoined=true;resumeId="";IO.submit(()->{try{Files.deleteIfExists(ROOT.resolve("unbox-rejoin.json"));}catch(java.io.IOException ignored){}});join(resume);
    }
   });}

   JsonObject action=read("unbox-social-action.json");String id=text(action,"requestId");if(!id.isEmpty()&&!id.equals(lastAction)&&action.has("at")&&System.currentTimeMillis()-action.get("at").getAsLong()<15000){lastAction=id;mc.execute(()->{if(text(action,"op").equals("invite"))invite(text(action,"id"));else if(text(action,"op").equals("join"))join(text(action,"id"));});}
   JsonObject ack=read("unbox-social-ack.json");String aid=text(ack,"requestId");if(!aid.isEmpty()&&!aid.equals(lastAck)){lastAck=aid;if(aid.equals(pendingCommand)){commandOk=flag(ack,"ok");pendingCommand="";}if(!joining||!flag(ack,"ok"))message=flag(ack,"ok")?"Invitation updated":text(ack,"error");}
   if(room!=null&&rows("invites").stream().anyMatch(SocialBridge::relayRequested))mc.execute(SocialBridge::startRelay);
   if(!pendingJoin.isEmpty()&&System.currentTimeMillis()-joinStarted>75000){pendingJoin="";joining=false;JoinDiagnostics.finish("route_timeout");message="Connection timed out. Ask your friend to retry the relay.";}
   if(!pendingJoin.isEmpty()&&!probing&&flag(view,"connected")){var invitation=findInvite(pendingJoin);if(invitation==null){pendingJoin="";joining=false;JoinDiagnostics.finish("expired");message="Invitation expired";}else{String address=text(invitation.getAsJsonObject("room"),"relay");if(!address.isEmpty()){String relayInvite=pendingJoin;long generation=joinGeneration;mc.execute(()->{if(joining&&generation==joinGeneration&&pendingJoin.equals(relayInvite)){pendingJoin="";connect(address);}});}}}
  }catch(Exception e){message="Could not synchronize friends";}finally{queued=false;}});
 }
 private static String self(){return view.has("self")?text(view.getAsJsonObject("self"),"id"):"";}
 private static boolean verifiedAccount(){return flag(view,"connected")&&view.has("self")&&Set.of("microsoft","local").contains(text(view.getAsJsonObject("self"),"kind"));}
 public static void invite(String id){
  var mc=Minecraft.getInstance();var server=mc.getSingleplayerServer();if(server==null||mc.level==null){message="Open a singleplayer world first";return;}
  var friend=rows("friends").stream().filter(f->text(f,"id").equals(id)&&f.get("accepted").getAsInt()==1).findFirst().orElse(null);
  if(friend==null||!flag(view,"connected")){message="Friend is unavailable";return;}if(!verifiedAccount()||!Set.of("microsoft","local").contains(text(friend,"kind"))){message="Sign in with Microsoft or local play";return;}
  try{
   UUID peer=UUID.fromString(text(friend,"uuid").replaceFirst("(........)(....)(....)(....)(............)","$1-$2-$3-$4-$5"));
   if(room==null&&server.isPublished()){message="Reopen this world before using private invites";return;}
   if(room==null){
    privateAuthentication=view.has("protocol")&&view.get("protocol").getAsInt()>=2;
    if(!privateAuthentication&&(!text(view.getAsJsonObject("self"),"kind").equals("microsoft")||!text(friend,"kind").equals("microsoft"))){message="Account service update is required for Unbox invitations";return;}
    // Keep vanilla encryption; remote peers must prove an Unbox invitation before admission.
    INVITED.clear();owner=mc.getUser().getProfileId();INVITED.add(owner);guarded=true;server.setUsesAuthentication(true);
    int port;try(var s=new java.net.ServerSocket(0)){port=s.getLocalPort();}
    if(!server.publishServer(server.getDefaultGameType(),false,port)){message="World could not be opened";return;}
    JsonObject r=new JsonObject();r.addProperty("id",UUID.randomUUID().toString());r.addProperty("protocol",privateAuthentication?2:1);r.addProperty("loader",Platform.loader());r.addProperty("minecraft",net.minecraft.SharedConstants.getCurrentVersion().id());r.addProperty("name",server.getWorldData().getLevelName());r.addProperty("port",server.getPort());r.addProperty("probeToken",UUID.randomUUID().toString().replace("-","")+UUID.randomUUID().toString().replace("-",""));JsonArray lan=new JsonArray();
    for(var ni:Collections.list(NetworkInterface.getNetworkInterfaces()))if(ni.isUp()&&!ni.isLoopback())for(var a:Collections.list(ni.getInetAddresses()))if(a instanceof Inet4Address&&a.isSiteLocalAddress()&&lan.size()<8)lan.add(a.getHostAddress());r.add("lan",lan);
    discovery=new DatagramSocket(0);r.addProperty("probePort",discovery.getLocalPort());r.addProperty("network",VoxLinkNetwork.VERSION);room=r;relay="";relayFailed=false;startDiscovery(discovery,text(r,"probeToken"));
   }
   if(privateAuthentication)SocialLogin.grant(id,peer,text(friend,"name"),text(room,"id"));INVITED.add(peer);
   JsonObject world=new JsonObject();world.addProperty("updated",System.currentTimeMillis());world.addProperty("accountName",mc.getUser().getName());world.addProperty("accountUuid",mc.getUser().getProfileId().toString().replace("-",""));JsonObject current=room.deepCopy();if(!relay.isEmpty())current.addProperty("relay",relay);world.add("room",current);world.add("grants",SocialLogin.secrets());world.add("grantExpirations",SocialLogin.expirations());world.addProperty("inWorld",true);world.addProperty("canInvite",true);message="Sending invitation…";
   IO.submit(()->{try{write("unbox-world.json",world);command("send",id);}catch(Exception e){message="Could not send invitation";}});
  }catch(Exception e){message="Could not prepare world invitation";}
 }
 private static void startDiscovery(DatagramSocket socket,String token){Thread.ofVirtual().name("unbox-lan-discovery").start(()->{byte[] expected=("UNBOX?"+token).getBytes(StandardCharsets.US_ASCII),answer=("UNBOX!"+token).getBytes(StandardCharsets.US_ASCII);while(!socket.isClosed()){try{byte[] b=new byte[128];var p=new DatagramPacket(b,b.length);socket.receive(p);if(p.getAddress().isSiteLocalAddress()&&Arrays.equals(Arrays.copyOf(b,p.getLength()),expected))socket.send(new DatagramPacket(answer,answer.length,p.getSocketAddress()));}catch(Exception e){break;}}});}
 static boolean acceptedFriend(String id){
  return FriendConnection.accepted(rows("friends"),id);
 }
 private static boolean relayRequested(JsonObject invite){
  return flag(view,"connected")&&FriendConnection.requested(invite,room,self(),rows("friends"),System.currentTimeMillis());
 }
 private static JsonObject findInvite(String id){return availableWorlds().stream().filter(i->text(i,"id").equals(id)).findFirst().orElse(null);}
 public static void join(String id){if(joining)return;directJoin=false;relayRetried=false;JsonObject invite=findInvite(id);if(invite==null){message="Invitation expired";return;}if(!verifiedAccount()){message="Sign in with Microsoft or local play before joining";return;}seen(id);attemptId=id;worldName=text(invite.getAsJsonObject("room"),"name");JoinDiagnostics.begin();try{var mc=Minecraft.getInstance();var r=invite.getAsJsonObject("room");if(r.has("loader")&&(!text(r,"loader").equals(Platform.loader())||!text(r,"minecraft").equals(net.minecraft.SharedConstants.getCurrentVersion().id()))){JsonObject request=new JsonObject();request.addProperty("id",id);request.addProperty("accountUuid",mc.getUser().getProfileId().toString());request.addProperty("at",System.currentTimeMillis());joining=true;joinGeneration++;message="Switching to "+text(r,"minecraft")+" / "+text(r,"loader")+" to join…";var parent=mc.screen;mc.setScreen(new JoinDecisionScreen(parent,"Switch game version?",List.of("Your friend uses Minecraft "+text(r,"minecraft")+" / "+text(r,"loader")+".","Restart with the matching profile and join automatically?"),()->{mc.setScreen(new JoinProgressScreen(parent));switchAt=System.currentTimeMillis()+200;switchAction=()->{try{write("unbox-switch-request.json",request);JoinDiagnostics.finish("version_restart");mc.stop();}catch(Exception e){joining=false;message="Could not prepare version switch. Please retry.";}};},()->{cancelJoin();mc.setScreen(parent);}));return;}if(r.has("protocol")&&r.get("protocol").getAsInt()==2){EnvironmentSync.prepare(invite);SocialLogin.prepareJoin(invite,mc.getUser().getProfileId(),mc.getUser().getName());}else if(!text(view.getAsJsonObject("self"),"kind").equals("microsoft")||mc.getUser().getAccessToken().length()<20)throw new IllegalArgumentException();}catch(Exception e){message="Ask your friend for a new invitation from the latest Unbox";return;}JsonObject r=invite.getAsJsonObject("room");joining=true;long generation=++joinGeneration;joinStarted=System.currentTimeMillis();probing=true;message="Finding the fastest available connection…";JoinDiagnostics.stage("route_search");pendingJoin=id;Minecraft.getInstance().setScreen(new JoinProgressScreen(Minecraft.getInstance().screen));
  Thread.ofVirtual().name("unbox-lan-probe").start(()->{String address=probe(r);Minecraft.getInstance().execute(()->{if(!joining||generation!=joinGeneration||!pendingJoin.equals(id))return;if(address==null){VoxLinkNetwork.join(invite).whenComplete((route,error)->Minecraft.getInstance().execute(()->{if(!joining||generation!=joinGeneration||!pendingJoin.equals(id))return;probing=false;if(route==null||error!=null){VoxLinkNetwork.cancelJoin();joinStarted=System.currentTimeMillis();addressReady(r,id);}else{pendingJoin="";JoinDiagnostics.route("voxlink_"+route.kind());directJoin=true;connect(route.address());}}));}else{probing=false;pendingJoin="";JoinDiagnostics.route("lan");directJoin=true;connect(address);}});});
 }
 // Retry a broken direct login once; server rejection, user cancellation and completed joins stay final.
 static boolean networkFailure(net.minecraft.network.chat.Component reason){
  if(!(reason.getContents() instanceof net.minecraft.network.chat.contents.TranslatableContents text))return false;
  return switch(text.getKey()){
   case "disconnect.endOfStream","disconnect.timeout","multiplayer.disconnect.generic" -> true;
   case "disconnect.genericReason" -> reason.getString().matches("(?s).*(?:IOException|SocketException|ConnectException|ClosedChannelException|ReadTimeoutException|SocketTimeoutException|Connection reset|Connection refused|Network is unreachable|No route to host|Broken pipe).*");
   default -> false;
  };
 }
 private static boolean retryThroughRelay(Minecraft mc,net.minecraft.client.gui.screens.DisconnectedScreen screen){
  var reason=((dev.unbox.client.mixin.DisconnectedScreenAccess)screen).unboxDetails().reason();
  if(reason.getContents() instanceof net.minecraft.network.chat.contents.TranslatableContents text)JoinDiagnostics.stage("disconnect:"+text.getKey());
  if(FriendConnection.DIRECT_ONLY||!directJoin||relayRetried||!networkFailure(reason))return false;
  var invite=findInvite(attemptId);if(invite==null||!verifiedAccount())return false;
  relayRetried=true;directJoin=false;joinGeneration++;VoxLinkNetwork.cancelJoin();
  // A completed private handshake consumed its pending grant. Recreate it for this new connection.
  try{EnvironmentSync.prepare(invite);SocialLogin.prepareJoin(invite,mc.getUser().getProfileId(),mc.getUser().getName());}
  catch(RuntimeException invalid){return false;}
  pendingJoin=attemptId;probing=false;joinStarted=System.currentTimeMillis();
  JoinDiagnostics.stage("direct_connection_failed");message="Direct connection interrupted. Switching to relay…";
  mc.setScreen(new JoinProgressScreen(new UnboxHomeScreen(false)));
  addressReady(invite.getAsJsonObject("room"),attemptId);return true;
 }
 private static void addressReady(JsonObject room,String id){
  if(FriendConnection.DIRECT_ONLY){cancelJoin();message="Direct connection failed. Relay is disabled in Multiplayer settings.";return;}
  if(findInvite(id)==null){cancelJoin();message="Friend invitation expired";return;}
  directJoin=false;JoinDiagnostics.route("relay");String address=text(room,"relay");if(!address.isEmpty()){pendingJoin="";connect(address);}else{message="Waiting for your friend’s internet connection…";if(!command("relay",id)){joining=false;pendingJoin="";}}}
 public static String probe(JsonObject r){
  try(var socket=new DatagramSocket()){socket.setSoTimeout(350);String token=text(r,"probeToken");if(!token.matches("[a-f0-9]{64}"))return null;byte[] q=("UNBOX?"+token).getBytes(StandardCharsets.US_ASCII),expected=("UNBOX!"+token).getBytes(StandardCharsets.US_ASCII);List<InetAddress> addresses=new ArrayList<>();
   for(var ip:r.getAsJsonArray("lan")){String host=ip.getAsString();if(!host.matches("\\d{1,3}(\\.\\d{1,3}){3}"))continue;InetAddress a=InetAddress.getByName(host);if(a instanceof Inet4Address&&a.isSiteLocalAddress()&&sameSubnet(a))addresses.add(a);}
   int port=r.get("probePort").getAsInt();for(int attempt=0;attempt<3;attempt++){for(var a:addresses)socket.send(new DatagramPacket(q,q.length,a,port));long until=System.currentTimeMillis()+400;while(System.currentTimeMillis()<until&&!addresses.isEmpty()){try{var p=new DatagramPacket(new byte[128],128);socket.receive(p);if(addresses.contains(p.getAddress())&&p.getPort()==port&&Arrays.equals(Arrays.copyOf(p.getData(),p.getLength()),expected))return p.getAddress().getHostAddress()+":"+r.get("port").getAsInt();}catch(SocketTimeoutException timeout){break;}}}
  }catch(Exception e){return null;}return null;
 }
 private static boolean sameSubnet(InetAddress remote)throws Exception{int r=java.nio.ByteBuffer.wrap(remote.getAddress()).getInt();for(var ni:Collections.list(NetworkInterface.getNetworkInterfaces()))if(ni.isUp())for(var a:ni.getInterfaceAddresses())if(a.getAddress() instanceof Inet4Address){int bits=a.getNetworkPrefixLength();if(bits<1||bits>32)continue;int mask=(int)(0xffffffffL<<(32-bits));if((java.nio.ByteBuffer.wrap(a.getAddress().getAddress()).getInt()&mask)==(r&mask))return true;}return false;}
 private static void connect(String address){if(!address.matches("(?:[a-z0-9.-]+\\.e4mc\\.link|\\d{1,3}(?:\\.\\d{1,3}){3}:\\d{1,5})")){joining=false;message="Invalid connection address";return;}var mc=Minecraft.getInstance();
  var current=findInvite(attemptId);if(current!=null&&flag(view,"connected")&&current.getAsJsonObject("room").has("protocol")&&current.getAsJsonObject("room").get("protocol").getAsInt()==2)SocialLogin.prepareJoin(current,mc.getUser().getProfileId(),mc.getUser().getName());
  message="Connecting and checking shared files…";JoinDiagnostics.stage("connecting");ConnectScreen.startConnecting(new UnboxHomeScreen(false),mc,ServerAddress.parseString(address),new ServerData("Friend's world",address,ServerData.Type.OTHER),false,null);}
 private static void startRelay(){if(FriendConnection.DIRECT_ONLY||room==null||relayFailed)return;if(relayStarted>0){try{var session=link.e4mc.E4mcClient.session;if(session==null||session.state==link.e4mc.QuiclimeSession.State.STOPPED||session.failureCause!=null||(relay.isEmpty()&&System.currentTimeMillis()-relayStarted>60000)){relay="";relayFailed=true;message="Relay unavailable. Retry relay.";}}catch(LinkageError e){relayFailed=true;}return;}if(handler==null||group==null){message="Open the world again to enable internet sharing";return;}try{relayStarted=System.currentTimeMillis();message="Starting free relay…";link.e4mc.E4mcClient.session=new link.e4mc.QuiclimeSession(handler,group);link.e4mc.E4mcClient.session.startAsync();}catch(Throwable e){message="Relay failed to start";relayStarted=0;relayFailed=true;}}
 private static void kickUninvited(){var server=Minecraft.getInstance().getSingleplayerServer();if(server!=null)server.execute(()->{for(var player:new ArrayList<>(server.getPlayerList().getPlayers()))if(!allowed(player.getUUID()))player.connection.disconnect(net.minecraft.network.chat.Component.literal("World sharing ended."));});}
 public static void stop(){VoxLinkNetwork.stopHosting();SocialLogin.clearHost();guarded=false;owner=null;INVITED.clear();room=null;relay="";relayStarted=0;if(!joining)pendingJoin="";if(discovery!=null){discovery.close();discovery=null;}handler=null;group=null;try{if(link.e4mc.E4mcClient.session!=null)link.e4mc.E4mcClient.session.stop();}catch(LinkageError ignored){}if(!joining)message="";}
}
