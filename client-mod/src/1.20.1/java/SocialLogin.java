package dev.unbox.client;

import com.google.gson.JsonObject;
import com.mojang.authlib.GameProfile;
import dev.unbox.client.mixin.SocialLoginAccess;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.network.ServerLoginPacketListenerImpl;
import net.minecraft.client.multiplayer.ClientHandshakePacketListenerImpl;
import io.netty.buffer.Unpooled;
import java.nio.charset.StandardCharsets;
import java.security.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.util.*;
import java.util.concurrent.*;

/** Per-room challenge response inside Minecraft's encrypted login connection. */
public final class SocialLogin {
 private static final Identifier CHANNEL=Identifier.fromNamespaceAndPath("unbox","private_login_v2");
 public record Grant(String person,UUID uuid,String name,String secret,String room,long expires){}
 private record Pending(Grant grant,String nonce,String keyHash){}
 private static final Map<String,Grant> GRANTS=new ConcurrentHashMap<>();
 private static final Map<ServerLoginPacketListenerImpl,Pending> QUERIES=Collections.synchronizedMap(new WeakHashMap<>());
 private static final Map<ServerLoginPacketListenerImpl,Grant> VERIFIED=Collections.synchronizedMap(new WeakHashMap<>());
 private record Lease(String invite,long until){}
 private static final Map<Grant,Lease> leases=new ConcurrentHashMap<>();
 static void syncProgress(ServerLoginPacketListenerImpl h){
  Grant g=VERIFIED.get(h);long now=System.currentTimeMillis();
  if(g==null||GRANTS.get(g.person)!=g)return;
  Lease current=leases.get(g);
  if(current!=null && current.until>now+570000)return;
  for(JsonObject invite:SocialBridge.rows("invites")){
   String id=SocialBridge.text(invite,"id");
   if((current==null||current.invite.equals(id)) && g.person.equals(SocialBridge.text(invite,"receiver"))
      && g.secret.equals(SocialBridge.text(invite,"join_secret")) && invite.has("room")
      && g.room.equals(SocialBridge.text(invite.getAsJsonObject("room"),"id")) && invite.get("expires").getAsLong()>now){
    leases.put(g,new Lease(id,now+600000));return;
   }
  }
 }
 private static final Map<ServerLoginPacketListenerImpl,UUID> CLAIMS=Collections.synchronizedMap(new WeakHashMap<>());
 public static void claim(ServerLoginPacketListenerImpl h,UUID id){CLAIMS.put(h,id);}
 private static final Map<ClientHandshakePacketListenerImpl,String> KEYS=Collections.synchronizedMap(new WeakHashMap<>());
 private static volatile Grant joining;
 private static volatile boolean trustedClientSession;
 private static final Set<ClientHandshakePacketListenerImpl> TRUSTED=Collections.newSetFromMap(Collections.synchronizedMap(new WeakHashMap<>()));
 public static boolean trustedHost(ClientHandshakePacketListenerImpl h){return TRUSTED.contains(h);}
 /** True only after the current remote server completed the Unbox v2 room proof. */
 public static boolean hasPendingInvitation(){return joining!=null&&joining.expires>System.currentTimeMillis();}
 public static boolean trustedClientSession(){return trustedClientSession;}
 public static String keyHash(PublicKey key)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(key.getEncoded()));}
 public static byte[] proof(String secret,String side,String room,String person,String nonce,String key)throws Exception{Mac m=Mac.getInstance("HmacSHA256");m.init(new SecretKeySpec(HexFormat.of().parseHex(secret),"HmacSHA256"));return m.doFinal(("unbox-v2|"+side+"|"+room+"|"+person+"|"+nonce+"|"+key).getBytes(StandardCharsets.UTF_8));}
 public static void captureKey(ClientHandshakePacketListenerImpl handler,PublicKey key)throws Exception{KEYS.put(handler,keyHash(key));}
 public static boolean verified(ServerLoginPacketListenerImpl h){return VERIFIED.containsKey(h);}
 // Only a live mailbox claim can extend the initial five-minute host authorization.
 private static long authorizedUntil(Grant grant){
  if(System.currentTimeMillis()<grant.expires)return grant.expires;
  for(JsonObject invite:SocialBridge.rows("invites")){
   if(grant.person.equals(SocialBridge.text(invite,"receiver")) && grant.secret.equals(SocialBridge.text(invite,"join_secret"))
      && invite.has("room") && grant.room.equals(SocialBridge.text(invite.getAsJsonObject("room"),"id"))){
    Lease lease=leases.get(grant);
    if(lease!=null&&!lease.invite.equals(SocialBridge.text(invite,"id")))continue;
    return Math.min(Math.max(grant.expires+600000,lease==null?0:lease.until),invite.get("expires").getAsLong());
   }
  }
  return grant.expires;
 }
 public static String grant(String person,UUID uuid,String name,String room){
  if(!person.matches("[a-f0-9-]{36}")||!name.matches("[A-Za-z0-9_]{1,16}"))throw new IllegalArgumentException();
  long now=System.currentTimeMillis();
  // Keep the actual Grant instance: pending login queries verify its identity as well as its secret.
  return GRANTS.compute(person,(ignored,old)->{
   if(old!=null&&authorizedUntil(old)>now&&old.uuid.equals(uuid)&&old.name.equals(name)&&old.room.equals(room))return old;
   String secret=UUID.randomUUID().toString().replace("-","")+UUID.randomUUID().toString().replace("-","");
   return new Grant(person,uuid,name,secret,room,now+300000);
  }).secret;
 }
 public static JsonObject secrets(){JsonObject o=new JsonObject();for(var g:GRANTS.values())o.addProperty(g.person,g.secret);return o;}
 public static JsonObject expirations(){JsonObject o=new JsonObject();for(var g:GRANTS.values()){Lease lease=leases.get(g);o.addProperty(g.person,Math.max(g.expires+600000,lease==null?0:lease.until));}return o;}
 public static void retain(Set<UUID> ids){GRANTS.values().removeIf(g->!ids.contains(g.uuid));leases.keySet().removeIf(g->GRANTS.get(g.person)!=g);}
 public static void clearHost(){GRANTS.clear();leases.clear();QUERIES.clear();VERIFIED.clear();CLAIMS.clear();}
 public static void prepareJoin(JsonObject invite,UUID uuid,String name){JsonObject room=invite.getAsJsonObject("room");String secret=SocialBridge.text(invite,"join_secret");if(!secret.matches("[a-f0-9]{64}")||!room.has("protocol")||room.get("protocol").getAsInt()!=2)throw new IllegalArgumentException("Update Unbox on both computers");joining=new Grant(SocialBridge.text(invite,"receiver"),uuid,name,secret,SocialBridge.text(room,"id"),invite.get("expires").getAsLong());}
 public static void init(){
  LoginTransport.onStart((h,server,sender,sync)->{
   if(!SocialBridge.privateAuthentication()||((SocialLoginAccess)h).unboxConnection().isMemoryConnection())return;
   try{UUID claimed=CLAIMS.remove(h);Grant g=GRANTS.values().stream().filter(x->x.uuid.equals(claimed)&&authorizedUntil(x)>System.currentTimeMillis()).findFirst().orElse(null);if(g==null){h.disconnect(Component.literal("Ask your friend for a new Unbox invitation."));return;}
    String nonce=UUID.randomUUID().toString(),key=keyHash(server.getKeyPair().getPublic());QUERIES.put(h,new Pending(g,nonce,key));FriendlyByteBuf out=new FriendlyByteBuf(Unpooled.buffer());out.writeUtf(g.room,40);out.writeUtf(g.person,40);out.writeUtf(nonce,40);out.writeByteArray(proof(g.secret,"host",g.room,g.person,nonce,key));sender.sendPacket(CHANNEL,out);
   }catch(Exception e){h.disconnect(Component.literal("Private world verification failed."));}
  });
  LoginTransport.server(CHANNEL,(server,h,understood,buf,sync,sender)->{
   Pending q=QUERIES.remove(h);try{if(q==null||!understood||authorizedUntil(q.grant)<=System.currentTimeMillis()||GRANTS.get(q.grant.person)!=q.grant||!MessageDigest.isEqual(buf.readByteArray(32),proof(q.grant.secret,"guest",q.grant.room,q.grant.person,q.nonce,q.keyHash)) )throw new IllegalArgumentException();
    String actualName=buf.isReadable()?buf.readUtf(16):q.grant.name;if(!actualName.matches("[A-Za-z0-9_]{1,16}")||(!q.grant.name.equals("OfflinePlayer")&&!q.grant.name.equals(actualName))||buf.isReadable())throw new IllegalArgumentException();
    ((SocialLoginAccess)h).unboxProfile(new GameProfile(q.grant.uuid,actualName));VERIFIED.put(h,q.grant);
    if(q.grant.name.equals("OfflinePlayer")){EnvironmentSync.begin(h,sync);return;}
    // Invitation proves identity; retrieve signed textures for that exact UUID separately.
    // This runs outside the render/server tick and is awaited before login completes.
    sync.waitFor(CompletableFuture.supplyAsync(()->{
     try{return server.getSessionService().fillProfileProperties(new GameProfile(q.grant.uuid,actualName),true);}
     catch(Exception ignored){return null;}
    }).completeOnTimeout(null,8,TimeUnit.SECONDS).thenAccept(result->{
     if(result!=null&&q.grant.uuid.equals(result.getId()))
      {var profile=new GameProfile(q.grant.uuid,actualName);profile.getProperties().putAll(result.getProperties());((SocialLoginAccess)h).unboxProfile(profile);}
    }));EnvironmentSync.begin(h,sync);
   }catch(Exception e){h.disconnect(Component.literal("Invalid or expired Unbox invitation."));}
  });
  LoginTransport.client(CHANNEL,(mc,h,buf,listener)->{
   try{Grant g=joining;String room=buf.readUtf(40),person=buf.readUtf(40),nonce=buf.readUtf(40),key=KEYS.get(h);byte[] signed=buf.readByteArray(32);
    if(g==null||key==null||g.expires<=System.currentTimeMillis()||!g.room.equals(room)||!g.person.equals(person)||!g.uuid.equals(mc.getUser().getProfileId())||!g.name.equals(mc.getUser().getName())||buf.isReadable()||!MessageDigest.isEqual(signed,proof(g.secret,"host",room,person,nonce,key)))return CompletableFuture.completedFuture(null);
    FriendlyByteBuf out=new FriendlyByteBuf(Unpooled.buffer());out.writeByteArray(proof(g.secret,"guest",room,person,nonce,key));out.writeUtf(mc.getUser().getName(),16);joining=null;KEYS.remove(h);TRUSTED.add(h);trustedClientSession=true;return CompletableFuture.completedFuture(out);
   }catch(Exception e){return CompletableFuture.completedFuture(null);}
  });
  LoginTransport.onServerDisconnect((h,server)->{QUERIES.remove(h);VERIFIED.remove(h);CLAIMS.remove(h);});
  LoginTransport.onClientDisconnect((h,mc)->{TRUSTED.remove(h);KEYS.remove(h);trustedClientSession=false;GraveKeeper.clearClientHost();});
 }
}
