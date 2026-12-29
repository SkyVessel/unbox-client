package dev.unbox.client;

import com.google.gson.*;
import java.util.*;
import java.util.concurrent.*;

/** Adapts VoxLink to Unbox's existing private invitation mailbox, without changing its UI. */
final class VoxLinkNetwork {
 static final String VERSION="voxlink-v1";
 private static final Map<String,VoxLinkTransport.Session> hosts=new ConcurrentHashMap<>();
 private static final Map<String,String> attempts=new ConcurrentHashMap<>();
 private static final Map<String,JsonObject> offers=new ConcurrentHashMap<>();
 private static volatile VoxLinkTransport.Session guest;
 private static final org.slf4j.Logger LOG=org.slf4j.LoggerFactory.getLogger("UnboxSignaling");
 private static final Map<String,String> states=new ConcurrentHashMap<>();
 private static String safeId(String id){try{return UUID.fromString(id).toString();}catch(Exception ignored){return "invalid";}}
 private static void note(String id,String attempt,boolean host,String event){
  LOG.info("side={} invite={} attempt={} stage={}",host?"host":"guest",safeId(id),safeId(attempt),event);
  if(host)SyncFeedback.event(event,"host",0,0,"",null);
 }
 private static void state(String id,String attempt,boolean host,String event){
  String key=(host?"host:":"guest:")+id,value=attempt+":"+event;
  if(!value.equals(states.put(key,value))){note(id,attempt,host,event);if(!host)SyncFeedback.event(event,"guest",0,0,"",null);}
 }
 static JsonArray signals(){JsonArray array=new JsonArray();offers.values().stream().limit(16).forEach(v->array.add(v.deepCopy()));return array;}
 private static void publish(String id,String attempt,boolean host,JsonObject offer){JsonObject signal=new JsonObject();signal.addProperty("id",id);signal.addProperty("attempt",attempt);signal.addProperty("side",host?"host":"guest");signal.add("offer",offer);offers.compute(id,(ignored,previous)->{var session=host?hosts.get(id):guest;return session!=null&&session.invite.equals(id)&&session.attempt.equals(attempt)&&session.negotiating()?signal:previous;});}
 private static JsonObject remote(String id,String attempt,String side){
  boolean host=side.equals("guest");
  for(var invite:SocialBridge.rows("invites"))if(SocialBridge.text(invite,"id").equals(id)){
   var room=invite.getAsJsonObject("room");
   if(room.has("transport")&&room.get("transport").isJsonObject()){
    var t=room.getAsJsonObject("transport");
    if(!SocialBridge.text(t,"attempt").equals(attempt)){state(id,attempt,host,"mailbox_attempt_mismatch");return null;}
    if(t.has(side)&&t.get(side).isJsonObject()){state(id,attempt,host,"peer_offer_received");return t.getAsJsonObject(side).deepCopy();}
    state(id,attempt,host,"waiting_peer_offer");return null;
   }
   state(id,attempt,host,"waiting_signal_echo");return null;
  }
  state(id,attempt,host,"invitation_missing_from_mailbox");return null;
 }
 static CompletableFuture<VoxLinkTransport.Route> join(JsonObject invite){cancelJoin();var room=invite.getAsJsonObject("room");if(!VERSION.equals(SocialBridge.text(room,"network")))return CompletableFuture.completedFuture(null);
  String id=SocialBridge.text(invite,"id"),attempt=UUID.randomUUID().toString();
  var session=session(id,attempt,SocialBridge.text(invite,"join_secret"),false,0,()->remote(id,attempt,"host"),offer->publish(id,attempt,false,offer),event->{var current=guest;if(current!=null&&current.attempt.equals(attempt)){note(id,attempt,false,event);JoinDiagnostics.stage(event);}});
  guest=session;session.start();return session.result;
 }
 private static VoxLinkTransport.Session session(String id,String attempt,String secret,boolean host,int port,java.util.function.Supplier<JsonObject> remote,java.util.function.Consumer<JsonObject> publish,java.util.function.Consumer<String> diagnostic){
  // Existing isolated game fixtures may exercise the entire bridge without depending on the test machine's NAT.
  if(Boolean.getBoolean("unbox.voxlinkFixture")&&!System.getProperty("unbox.privateSmoke","").isEmpty())return new VoxLinkTransport.Session(id,attempt,secret,host,port,remote,publish,diagnostic,true,List.of());
  return new VoxLinkTransport.Session(id,attempt,secret,host,port,remote,publish,diagnostic);
 }
 static void tick(JsonObject ownRoom){
  hosts.entrySet().removeIf(e->{if(e.getValue().idle()){e.getValue().close();offers.remove(e.getKey());return true;}return false;});
  var current=guest;if(current!=null&&current.idle()){guest=null;current.close();offers.remove(current.invite);}
  if(ownRoom==null)return;
  var secrets=SocialLogin.secrets();long now=System.currentTimeMillis();Set<String> live=new HashSet<>(),seen=new HashSet<>();
  for(var invite:SocialBridge.rows("invites"))try{
   if(!SocialBridge.acceptedFriend(SocialBridge.text(invite,"receiver"))||!SocialBridge.text(invite,"sender").equals(SocialBridge.text(SocialBridge.view.getAsJsonObject("self"),"id"))||invite.get("expires").getAsLong()<=now)continue;
   String id=SocialBridge.text(invite,"id"),person=SocialBridge.text(invite,"receiver");var room=invite.getAsJsonObject("room");seen.add(id);
   if(!SocialBridge.text(room,"id").equals(SocialBridge.text(ownRoom,"id"))){state(id,"",true,"host_room_mismatch");continue;}
   if(!secrets.has(person)){state(id,"",true,"host_grant_missing");continue;}live.add(id);
   if(!room.has("transport")||!room.get("transport").isJsonObject()){state(id,"",true,"host_waiting_guest_signal");continue;}var transport=room.getAsJsonObject("transport");
   if(!transport.has("guest")){state(id,"",true,"host_guest_offer_missing");continue;}
   if(transport.get("created").getAsLong()<now-40000){state(id,SocialBridge.text(transport,"attempt"),true,"host_guest_offer_stale");continue;}String attempt=SocialBridge.text(transport,"attempt");UUID.fromString(attempt);
   var old=hosts.get(id);if(attempt.equals(attempts.get(id)))continue;if(old!=null)old.close();if(hosts.size()>=15&&!hosts.containsKey(id)){state(id,attempt,true,"host_session_limit");continue;}
   var session=session(id,attempt,secrets.get(person).getAsString(),true,ownRoom.get("port").getAsInt(),()->remote(id,attempt,"guest"),offer->publish(id,attempt,true,offer),event->note(id,attempt,true,event));state(id,attempt,true,"host_negotiation_started");hosts.put(id,session);attempts.put(id,attempt);session.start();
  }catch(RuntimeException e){state(SocialBridge.text(invite,"id"),"",true,"host_signal_invalid_"+e.getClass().getSimpleName());}
  states.keySet().removeIf(k->k.startsWith("host:")&&!seen.contains(k.substring(5)));
  // Expiry stops negotiations; already authenticated players may finish the existing session.
  hosts.forEach((id,s)->{if(!live.contains(id)){s.retire();offers.remove(id);}});
 }
 static void cancelJoin(){var s=guest;guest=null;if(s!=null){s.close();offers.remove(s.invite);states.remove("guest:"+s.invite);}}
 static void stopHosting(){hosts.values().forEach(VoxLinkTransport.Session::close);hosts.keySet().forEach(offers::remove);hosts.clear();attempts.clear();states.keySet().removeIf(k->k.startsWith("host:"));}
}
