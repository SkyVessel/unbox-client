package dev.unbox.client;

import com.google.gson.*;
import io.netty.buffer.Unpooled;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientHandshakePacketListenerImpl;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.network.ServerLoginPacketListenerImpl;
import java.nio.file.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/** Streams only manifest-listed files over the already authenticated, encrypted login connection. */
public final class EnvironmentSync {
 private static final Identifier CHANNEL=Identifier.fromNamespaceAndPath("unbox","environment_v1");
 private static final int CHUNK=EnvironmentTransfer.CHUNK;
 private static final Path ROOT=Platform.gameDir(),CACHE=Path.of(System.getProperty("unbox.sharedCache",ROOT.resolve("unbox-cache").toString()));
 private static final ExecutorService IO=Executors.newFixedThreadPool(2,Thread.ofVirtual().name("unbox-mod-sync-",0).factory());
 private static CompletableFuture<EnvironmentManifest.Snapshot> loaded;
 private static final Map<ServerLoginPacketListenerImpl,Session> HOSTS=new ConcurrentHashMap<>();
 private static final Map<ClientHandshakePacketListenerImpl,Download> GUESTS=new ConcurrentHashMap<>();
 private static volatile JsonObject invitation;
 private static volatile boolean restart;
 private static volatile long generation;
 private record Session(EnvironmentManifest.Snapshot snapshot,long started,Map<String,Long> sizes,Map<String,Long> modified,java.util.concurrent.atomic.AtomicLong sent){}
 private static final class Download {JsonObject manifest,invite;List<EnvironmentManifest.Entry> files;int index;long offset;OutputStream out;Path temp;String hash;boolean different,batch;String signature;WorldReviewScreen.Choice choice;final CompletableFuture<WorldReviewScreen.Choice> review=new CompletableFuture<>();long shown,received;}
 private static volatile JsonObject resumeReview;
 static void restoreReview(JsonObject request){resumeReview=request.deepCopy();}
 static JsonObject selected(JsonObject manifest,WorldReviewScreen.Choice choice){
  JsonObject copy=manifest.deepCopy();var files=copy.getAsJsonArray("files");
  for(int i=files.size()-1;i>=0;i--){
   var entry=files.get(i).getAsJsonObject();String kind=entry.has("kind")?entry.get("kind").getAsString():"mods";
   if((kind.equals("resourcepacks")&&!choice.packs())||(kind.equals("shaderpacks")&&!choice.shaders()))files.remove(i);
  }
  if(!choice.packs())copy.add("resourcePacks",new JsonArray());
  if(!choice.shaders()){copy.addProperty("shaderPack","");copy.addProperty("shadersEnabled",false);}
  return copy;
 }
 private static String signature(JsonObject manifest)throws Exception{
  var md=java.security.MessageDigest.getInstance("SHA-256");
  return java.util.HexFormat.of().formatHex(md.digest(new Gson().toJson(new TreeSet<>(EnvironmentManifest.hashes(manifest))).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
 }
 public static void cancelPreparation(){generation++;invitation=null;JoinDecisionScreen.cancelPending();}
 public static void prepare(JsonObject invite){SyncFeedback.event("invite_prepare","guest",0,0,"",null);generation++;invitation=invite.deepCopy();}
 public static boolean active(ServerLoginPacketListenerImpl h){var s=HOSTS.get(h);return s!=null&&System.currentTimeMillis()-s.started<600000;}
 public static void tick(Minecraft mc){if(restart){restart=false;mc.stop();}}
 private static FriendlyByteBuf buffer(){return new FriendlyByteBuf(Unpooled.buffer());}
 public static void init(){
  // Snapshot only once per game process, off the render/server threads.
  loaded=CompletableFuture.supplyAsync(()->{long measure=PerformanceMonitor.begin();try{return EnvironmentManifest.scan(ROOT);}catch(Exception e){throw new CompletionException(e);}finally{PerformanceMonitor.end(PerformanceMonitor.Group.FILES,measure);}},IO);
  LoginTransport.server(CHANNEL,(server,h,understood,b,sync,sender)->{
   try{if(!understood){HOSTS.remove(h);h.disconnect(Component.literal("Update Unbox on both computers to synchronize mods."));return;}Session s=HOSTS.get(h);if(s==null||!understood||!SocialLogin.verified(h)||!SocialBridge.allowed(((dev.unbox.client.mixin.SocialLoginAccess)h).unboxProfile().id())||!active(h))throw new IOException();int op=b.readUnsignedByte();
    if(op==0){if(b.isReadable())throw new IOException();HOSTS.remove(h);return;}
    if(op==2){HOSTS.remove(h);h.disconnect(Component.literal("Mods ready. Restarting Unbox to join…"));return;}
    int chunkSize=EnvironmentTransfer.size(op);String hash=b.readUtf(64);long offset=b.readLong();if((op!=1&&op!=3)||b.isReadable()||!s.sizes.containsKey(hash)||offset<0||offset>=s.sizes.get(hash)||s.sent.addAndGet(Math.min(chunkSize,s.sizes.get(hash)-offset))>EnvironmentManifest.MAX_TOTAL+512L*CHUNK)throw new IOException();
    var future=CompletableFuture.runAsync(()->{long measure=PerformanceMonitor.begin();try{Path file=s.snapshot.files().get(hash);if(!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)||Files.size(file)!=s.sizes.get(hash)||Files.getLastModifiedTime(file).toMillis()!=s.modified.get(hash))throw new IOException("Host mods changed. Restart the host game.");byte[] data;try(var f=new RandomAccessFile(file.toFile(),"r")){f.seek(offset);data=new byte[(int)Math.min(chunkSize,f.length()-offset)];f.readFully(data);}FriendlyByteBuf out=buffer();out.writeByte(op);out.writeUtf(hash,64);out.writeLong(offset);out.writeByteArray(data);LoginTransport.sender(h).sendPacket(CHANNEL,out);}catch(Exception e){SyncFeedback.event("host_transfer_failed","host",0,0,"",e);HOSTS.remove(h);h.disconnect(Component.literal("Mod transfer interrupted. Ask your friend to restart and invite again."));}finally{PerformanceMonitor.end(PerformanceMonitor.Group.FILES,measure);}},IO);sync.waitFor(future);
   }catch(Exception e){SyncFeedback.event("host_transfer_failed","host",0,0,"",e);HOSTS.remove(h);h.disconnect(Component.literal("Invalid mod synchronization request."));}
  });
  LoginTransport.client(CHANNEL,(mc,h,b,listener)->{
   long requestGeneration=generation;byte[] bytes=new byte[b.readableBytes()];b.readBytes(bytes);
   return CompletableFuture.supplyAsync(()->{long measure=PerformanceMonitor.begin();try{if(requestGeneration!=generation||!h.isAcceptingMessages()||!SocialLogin.trustedHost(h))throw new IOException("Unauthenticated mod source");FriendlyByteBuf in=new FriendlyByteBuf(Unpooled.wrappedBuffer(bytes));try{int op=in.readUnsignedByte();Download d;
    if(op==0){if(GUESTS.containsKey(h))throw new IOException("Repeated shared manifest");d=new Download();d.invite=invitation;if(d.invite==null)throw new IOException("Join was cancelled before receiving the shared manifest");JoinDiagnostics.stage("checking_files");d.manifest=JsonParser.parseString(in.readUtf(200000)).getAsJsonObject();d.files=EnvironmentManifest.validate(d.manifest);SyncFeedback.event("manifest_valid","guest",0,d.files.stream().mapToLong(EnvironmentManifest.Entry::size).sum(),"",null);if(PrivateWorldSmokeTest.interruptStreamForTest(mc))return null;d.batch=EnvironmentTransfer.batch(d.manifest);if(in.isReadable())throw new IOException("Unexpected bytes after shared manifest");var local=loaded.get();GUESTS.put(h,d);
     d.signature=signature(d.manifest);JsonObject resume=resumeReview;resumeReview=null;
     if(resume!=null&&SocialBridge.text(d.invite,"id").equals(SocialBridge.text(resume,"id"))&&d.signature.equals(SocialBridge.text(resume,"reviewHash"))){
      d.choice=new WorldReviewScreen.Choice(SocialBridge.flag(resume,"syncPacks"),SocialBridge.flag(resume,"syncShaders"));
     }else{
      JoinDiagnostics.stage("awaiting_confirmation");WorldReviewScreen.show(d.files,d.review);
      d.choice=d.review.get(120,TimeUnit.SECONDS);
     }
     if(d.choice==null||requestGeneration!=generation||!h.isAcceptingMessages()){cleanup(h);return null;}
     d.manifest=selected(d.manifest,d.choice);d.files=EnvironmentManifest.validate(d.manifest);
     d.different=!EnvironmentManifest.hashes(selected(local.manifest(),d.choice)).equals(EnvironmentManifest.hashes(d.manifest));
     if(!d.different){GUESTS.remove(h);report(0,false,d.files.size());SocialBridge.message="Shared files are up to date. Joining…";return buffer().writeByte(0);}
     Files.createDirectories(CACHE);
     if(requestGeneration!=generation||!h.isAcceptingMessages())throw new IOException("Connection cancelled");JoinDiagnostics.stage("syncing_files");
     // Reuse matching local files as well as earlier downloads; never move user originals.
     for(var e:d.files){Path cached=CACHE.resolve(e.hash()+".jar");if(!valid(cached,e)&&local.files().containsKey(e.hash())){Path tmp=Files.createTempFile(CACHE,"local-",".part");Files.copy(local.files().get(e.hash()),tmp,StandardCopyOption.REPLACE_EXISTING);if(valid(tmp,e))Files.move(tmp,cached,StandardCopyOption.REPLACE_EXISTING);else Files.deleteIfExists(tmp);}}
    }else if(op==1||op==3){d=GUESTS.get(h);if(d==null||op==3&&!d.batch)throw new IOException();var e=d.files.get(d.index);byte[] chunk=EnvironmentTransfer.readChunk(in,op,d.batch,d.hash,d.offset,e.size());d.out.write(chunk);d.offset+=chunk.length;d.received+=chunk.length;if(d.offset==e.size()){d.out.close();d.out=null;if(!valid(d.temp,e))throw new IOException("Mod checksum mismatch");Files.move(d.temp,CACHE.resolve(e.hash()+".jar"),StandardCopyOption.REPLACE_EXISTING);d.temp=null;SyncFeedback.event("file_verified","guest",d.offset,e.size(),e.id(),null);d.index++;}}
    else throw new IOException();
    while(d.index<d.files.size()){var e=d.files.get(d.index);if(d.out==null&&valid(CACHE.resolve(e.hash()+".jar"),e)){SyncFeedback.event("cache_hit","guest",e.size(),e.size(),e.id(),null);d.index++;continue;}if(d.out==null){SyncFeedback.event("file_download","guest",0,e.size(),e.id(),null);d.hash=e.hash();d.offset=0;d.temp=Files.createTempFile(CACHE,"download-",".part");d.out=Files.newOutputStream(d.temp);}SocialBridge.message="Syncing files "+(d.index+1)+" / "+d.files.size()+" · "+e.id()+" · "+(d.offset/1048576)+" / "+Math.max(1,e.size()/1048576)+" MB";if(System.currentTimeMillis()-d.shown>200){d.shown=System.currentTimeMillis();String text=SocialBridge.message;mc.execute(()->((dev.unbox.client.mixin.SocialClientLoginAccess)h).unboxStatus().accept(Component.literal(text)));}return buffer().writeByte(d.batch?3:1).writeUtf(d.hash,64).writeLong(d.offset);}
    if(requestGeneration!=generation||!h.isAcceptingMessages())throw new IOException("Connection cancelled");JsonObject request=new JsonObject();request.addProperty("hostId",SocialBridge.text(d.invite,"sender"));request.addProperty("inviteId",SocialBridge.text(d.invite,"id"));request.addProperty("accountUuid",mc.getUser().getProfileId().toString());request.addProperty("at",System.currentTimeMillis());request.add("manifest",d.manifest);request.addProperty("reviewHash",d.signature);request.addProperty("syncPacks",d.choice.packs());request.addProperty("syncShaders",d.choice.shaders());Path tmp=ROOT.resolve("unbox-sync-request.tmp");Files.writeString(tmp,new Gson().toJson(request));Files.move(tmp,ROOT.resolve("unbox-sync-request.json"),StandardCopyOption.REPLACE_EXISTING);GUESTS.remove(h);report(d.received,true,d.files.size());SocialBridge.message="Shared files synced. Restarting to join…";JoinDiagnostics.finish("files_restart");restart=true;return buffer().writeByte(2);
   }finally{in.release();}}catch(Exception e){Download failed=GUESTS.get(h);SyncFeedback.event("sync_failed","guest",failed==null?0:failed.received,failed==null||failed.files==null?0:failed.files.stream().mapToLong(EnvironmentManifest.Entry::size).sum(),failed==null||failed.files==null||failed.index>=failed.files.size()?"":failed.files.get(failed.index).id(),e);System.err.println("[Unbox] Shared environment receive failed: "+e);e.printStackTrace();cleanup(h);if(requestGeneration!=generation||!h.isAcceptingMessages())return null;JoinDecisionScreen.cancelPending();JoinDiagnostics.finish("sync_failed");SocialBridge.message="Mod sync failed. Retry the invitation; completed files are cached.";mc.execute(()->((dev.unbox.client.mixin.SocialClientLoginAccess)h).unboxConnection().disconnect(Component.literal(SocialBridge.message)));return null;}finally{PerformanceMonitor.end(PerformanceMonitor.Group.FILES,measure);}},IO);
  });
  LoginTransport.onServerDisconnect((h,s)->HOSTS.remove(h));
  LoginTransport.onClientDisconnect((h,m)->{SyncFeedback.event("connection_closed","guest",0,0,"",null);JoinDecisionScreen.cancelPending();IO.submit(()->cleanup(h));});
 }
 private static void report(long bytes,boolean restart,int count)throws IOException{Files.createDirectories(ROOT.resolve("logs"));Files.writeString(ROOT.resolve("logs/environment-sync.json"),new Gson().toJson(Map.of("downloadedBytes",bytes,"restart",restart,"modCount",count)));}
 private static boolean valid(Path p,EnvironmentManifest.Entry e)throws Exception{return Files.isRegularFile(p,LinkOption.NOFOLLOW_LINKS)&&Files.size(p)==e.size()&&EnvironmentManifest.hash(p).equals(e.hash());}
 private static void cleanup(ClientHandshakePacketListenerImpl h){Download d=GUESTS.remove(h);if(d!=null)try{d.review.complete(null);SyncFeedback.event("transfer_cleanup","guest",d.received,d.files==null?0:d.files.stream().mapToLong(EnvironmentManifest.Entry::size).sum(),d.files==null||d.index>=d.files.size()?"":d.files.get(d.index).id(),null);if(d.out!=null)d.out.close();if(d.temp!=null)Files.deleteIfExists(d.temp);}catch(IOException ignored){}}
 public static void begin(ServerLoginPacketListenerImpl h,LoginHooks.Barrier sync){SyncFeedback.event("host_scan","host",0,0,"",null);
  var f=CompletableFuture.supplyAsync(()->{long measure=PerformanceMonitor.begin();try{return EnvironmentManifest.scan(ROOT);}catch(Exception e){throw new CompletionException(e);}finally{PerformanceMonitor.end(PerformanceMonitor.Group.FILES,measure);}},IO).thenAcceptAsync(snapshot->{try{Map<String,Long>sizes=new HashMap<>(),modified=new HashMap<>();for(var e:EnvironmentManifest.validate(snapshot.manifest())){Path p=snapshot.files().get(e.hash());sizes.put(e.hash(),e.size());modified.put(e.hash(),Files.getLastModifiedTime(p).toMillis());}SyncFeedback.event("host_manifest_ready","host",0,sizes.values().stream().mapToLong(Long::longValue).sum(),"",null);HOSTS.put(h,new Session(snapshot,System.currentTimeMillis(),sizes,modified,new java.util.concurrent.atomic.AtomicLong()));FriendlyByteBuf out=buffer();out.writeByte(0);JsonObject advertised=EnvironmentTransfer.advertise(snapshot.manifest());out.writeUtf(new Gson().toJson(advertised),200000);LoginTransport.sender(h).sendPacket(CHANNEL,out);}catch(Exception e){SyncFeedback.event("host_manifest_failed","host",0,0,"",e);h.disconnect(Component.literal("Host mod list is unavailable. Restart the host game."));}},IO).exceptionally(e->{SyncFeedback.event("host_scan_failed","host",0,0,"",e);System.err.println("[Unbox] Shared environment scan failed: "+e);e.printStackTrace();h.disconnect(Component.literal(EnvironmentManifest.preparationMessage(e)));return null;});sync.waitFor(f);
 }
}
