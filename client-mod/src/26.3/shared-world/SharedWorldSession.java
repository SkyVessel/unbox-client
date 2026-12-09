package dev.unbox.client;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.GenericMessageScreen;
import net.minecraft.client.server.IntegratedServer;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.network.chat.Component;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.storage.LevelResource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;

public final class SharedWorldSession {
    private static final Logger LOG = LoggerFactory.getLogger("Unbox/SharedWorld");
    private static final String OPTION = System.getProperty("unbox.sharedWorld", "");
    private static volatile Path SESSION = OPTION.isBlank() ? null : Path.of(OPTION);
    private static volatile JsonObject control = new JsonObject();
    private static volatile Host host;
    private static volatile Set<UUID> allowedMembers=Set.of();
    private static long nextRead, nextInvite, nextJoin;
    private static long triedEpoch = -1, guestEpoch = -1;
    private static String published = "";
    private static String waitMessage = "", attemptedRoom = "", joinedRoom = "";
    private static long joinedEpoch = -1;
    private static final Map<String,Long> invited = new HashMap<>();

    private static final class Host {
        final Path path;
        final String world;
        final long epoch;
        final UUID owner;
        volatile boolean fenced, orderly, stopping, saved, failed, quit, approved;
        volatile String failure = "";
        volatile long retryAfter, leasePoll, leaseDeadline;
        final Map<List<Object>,Runnable> retries=new java.util.concurrent.ConcurrentHashMap<>();
        Path outstanding;
        long nextCheckpoint;
        Host(Path path, JsonObject c) {
            this.path = path;
            world = value(c,"world");
            epoch = number(c,"epoch");
            owner = uuid(value(c,"ownerUuid"));
        }
    }

    private static String value(JsonObject o,String k) { return SocialBridge.text(o,k); }
    private static long number(JsonObject o,String k) { return o.has(k) && !o.get(k).isJsonNull() ? o.get(k).getAsLong() : 0; }
    private static boolean flag(JsonObject o,String k) {
        return o.has(k) && !o.get(k).isJsonNull() && (o.get(k).getAsJsonPrimitive().isNumber() ? o.get(k).getAsInt()!=0 : o.get(k).getAsBoolean());
    }
    private static UUID uuid(String s) {
        if (s.length()==32) s=s.replaceFirst("(........)(....)(....)(....)(............)","$1-$2-$3-$4-$5");
        return UUID.fromString(s);
    }
    private static JsonObject read(String name) throws IOException {
        return JsonParser.parseString(Files.readString(SESSION.resolve(name))).getAsJsonObject();
    }
    private static void write(String name, JsonObject data) throws IOException {
        Path tmp=Files.createTempFile(SESSION,".game-", ".tmp");
        try {
            Files.writeString(tmp,data.toString());
            Files.move(tmp,SESSION.resolve(name),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
        } finally { Files.deleteIfExists(tmp); }
    }
    public static boolean isMember(UUID id) { return allowedMembers.contains(id); }
    private static String attachNonce="";
    private static net.minecraft.client.gui.screens.Screen beforeAttach;
    private static long attachDeadline;
    public static String corelessId(net.minecraft.client.multiplayer.resolver.ServerAddress address) {
        String host=address.getHost().toLowerCase(java.util.Locale.ROOT);
        if (address.getPort() != 25565) return "";
        String local = ".coreless.localhost";
        if (host.endsWith(local)) {
            String code = host.substring(0, host.length() - local.length());
            return code.matches("w[1-9][0-9]{0,15}") ? code : "";
        }
        String suffix=".coreless.invalid";
        if(!host.endsWith(suffix))return "";
        String id=host.substring(0,host.length()-suffix.length());
        try{return UUID.fromString(id).toString().equals(id)?id:"";}catch(IllegalArgumentException ex){return "";}
    }
    public static boolean connectAddress(net.minecraft.client.gui.screens.Screen parent, Minecraft mc, net.minecraft.client.multiplayer.resolver.ServerAddress address) {
        String world=corelessId(address);
        if(world.isEmpty())return false;
        if(active() || !attachNonce.isEmpty())return true;
        if(!"local".equals(System.getProperty("unbox.accountKind"))&&!mc.allowsMultiplayer())return false;
        attachNonce=UUID.randomUUID().toString();beforeAttach=parent;attachDeadline=System.currentTimeMillis()+25000;
        if(!SocialBridge.command("coreless-join",world+"/"+attachNonce)){
            attachNonce="";
            mc.gui.setScreen(new net.minecraft.client.gui.screens.AlertScreen(()->mc.gui.setScreen(parent),Component.literal("Coreless"),Component.literal(SocialBridge.message)));
        }else mc.gui.setScreen(new GenericMessageScreen(Component.literal("Connecting to Coreless…")));
        return true;
    }
    private static void attach(Minecraft mc,long now) {
        if(attachNonce.isEmpty())return;
        var pointer=Platform.gameDir().resolve("unbox-coreless-session.json");
        try{
            if(Files.isRegularFile(pointer)){
                var data=JsonParser.parseString(Files.readString(pointer)).getAsJsonObject();
                if(attachNonce.equals(value(data,"nonce"))){SESSION=Path.of(value(data,"directory"));attachNonce="";return;}
            }
        }catch(IOException ignored){}
        if(now>attachDeadline || (!SocialBridge.commandPending() && !SocialBridge.commandSucceeded())){
            attachNonce="";var previous=beforeAttach;
            mc.gui.setScreen(new net.minecraft.client.gui.screens.AlertScreen(()->mc.gui.setScreen(previous),Component.literal("Could not join Coreless"),Component.literal(SocialBridge.message)));
        }
    }
    public static boolean active() { return SESSION!=null; }
    public static List<JsonObject> members() {
        var result=new ArrayList<JsonObject>();
        var members=control.getAsJsonArray("members");
        if (members!=null) for (var row:members) {
            var m=row.getAsJsonObject().deepCopy();
            m.addProperty("accepted",1);
            if ("unbox".equals(value(m,"kind"))) m.addProperty("kind","local");
            result.add(m);
        }
        return result;
    }
    @SuppressWarnings("unchecked")
    public static boolean confirmed(List<?> validated,java.util.concurrent.CompletableFuture<?> answer) {
        JsonObject c=control;
        String world=value(c,"world"), self=value(c,"selfId"), env=value(c,"environment");
        if(!active() || !"guest".equals(value(c,"role")) || world.isEmpty() || self.isEmpty() || !env.matches("[a-f0-9]{64}")) return false;
        var files=new ArrayList<String>();
        var json=new com.google.gson.Gson();
        for(Object row:validated) {
            var f=(EnvironmentManifest.Entry)row;
            files.add(json.toJson(List.of(f.kind(),f.name(),f.id(),f.version(),f.size(),f.hash())));
        }
        Collections.sort(files);
        var scope=new JsonObject();
        scope.addProperty("world",world);scope.addProperty("self",self);scope.addProperty("environment",env);
        try {
            var digest=java.security.MessageDigest.getInstance("SHA-256");
            scope.addProperty("files",HexFormat.of().formatHex(digest.digest(json.toJson(files).getBytes(java.nio.charset.StandardCharsets.UTF_8))));
        } catch(java.security.NoSuchAlgorithmException e) { throw new AssertionError(e); }
        var result=(java.util.concurrent.CompletableFuture<WorldReviewScreen.Choice>)answer;
        try {
            var approved=read("review.json");
            if(scope.equals(approved.get("scope"))) {
                result.complete(new WorldReviewScreen.Choice(flag(approved,"packs"),flag(approved,"shaders")));
                return true;
            }
        } catch(Exception ignored) { /* first review for this session */ }
        result.thenAccept(choice->{
            if(choice==null) return;
            var approved=new JsonObject();approved.add("scope",scope);approved.addProperty("packs",choice.packs());approved.addProperty("shaders",choice.shaders());
            try { write("review.json",approved); } catch(IOException e) {LOG.warn("Could not retain shared world file choices",e);}
        });
        return false;
    }
    public static boolean expected(JsonObject invite) {
        JsonObject c=control;
        return invite!=null && invite.has("room") && invite.get("room").isJsonObject()
            && "guest".equals(value(c,"role")) && !value(c,"room").isEmpty()
            && value(c,"room").equals(value(invite.getAsJsonObject("room"),"id"))
            && value(c,"hostId").equals(value(invite,"sender")) && value(c,"selfId").equals(value(invite,"receiver"));
    }
    private static boolean lease(Host h) {
        JsonObject c=control;
        if (!"host".equals(value(c,"role")) || !h.world.equals(value(c,"world")) || h.epoch!=number(c,"epoch")) return false;
        long now=System.currentTimeMillis();
        if(now<h.leasePoll) return now<h.leaseDeadline;
        long until=number(c,"leaseUntil");
        try {
            var lease=read("lease.json");
            if (h.world.equals(value(lease,"world")) && h.epoch==number(lease,"epoch")) until=number(lease,"until");
        } catch (Exception ignored) { /* control carries the original grant */ }
        h.leaseDeadline=until;
        h.leasePoll=now+300;
        return until>now;
    }
    private static UUID savedOwner(Path folder) throws IOException {
        Path dat=folder.resolve("level.dat");
        if (!Files.isRegularFile(dat,LinkOption.NOFOLLOW_LINKS)) throw new IOException("Missing level.dat");
        var data=NbtIo.readCompressed(dat,NbtAccounter.create(64L<<20)).getCompound("Data").orElseThrow();
        if (data.getIntOr("DataVersion",0)<=0 || data.getStringOr("LevelName","").isEmpty()) throw new IOException("Invalid saved world");
        var a=data.getIntArray("singleplayer_uuid").orElse(null);
        if (a==null || a.length!=4) return null;
        return new UUID((long)a[0]<<32 | a[1]&0xffffffffL,(long)a[2]<<32 | a[3]&0xffffffffL);
    }
    private static void open(Minecraft mc, JsonObject c) throws IOException {
        String folder=value(c,"folder");
        if (folder.isBlank() || folder.equals(".") || folder.equals("..") || folder.contains("/") || folder.contains("\\")) throw new IOException("Invalid shared world folder");
        Path base=mc.getLevelSource().getBaseDir().toRealPath(),path=base.resolve(folder);
        if (!Files.isDirectory(path,LinkOption.NOFOLLOW_LINKS)) throw new IOException("Shared world is missing");
        var h=new Host(path,c);
        UUID stored=savedOwner(path);
        if (stored!=null ? !h.owner.equals(stored) :
            !Files.isRegularFile(path.resolve("players/data").resolve(h.owner+".dat")) && !Files.isRegularFile(path.resolve("playerdata").resolve(h.owner+".dat")))
            throw new IOException("Original owner identity could not be verified");
        if (!lease(h)) return;
        // Reserve room for the failure status if a later save fills the volume.
        Files.write(SESSION.resolve("status-reserve"), new byte[32768]);
        host=h;
        published="";
        invited.clear();
        LOG.info("Opening verified shared world for epoch {}",h.epoch);
        mc.createWorldOpenFlows().openWorld(folder,()->{h.failed=true;mc.stop();});
    }
    public static void tick(Minecraft mc,JsonObject room,String relay) {
        long now=System.currentTimeMillis();
        if (now<nextRead) return;
        if(SESSION==null){attach(mc,now);if(SESSION==null){nextRead=now+250;return;}}
        nextRead=now+350;
        try {
            var c=read("control.json");
            if ("host".equals(value(c,"role")) && c.get("members")!=null && c.get("members").isJsonArray()) {
                var next=new HashSet<UUID>();
                for(var m:c.getAsJsonArray("members")) next.add(uuid(value(m.getAsJsonObject(),"uuid")));
                var old=allowedMembers;
                allowedMembers=Set.copyOf(next);
                var server=mc.getSingleplayerServer();
                if (server!=null && !old.equals(next)) server.execute(()-> {
                    for(var player:List.copyOf(server.getPlayerList().getPlayers())) {
                        if(!player.getUUID().equals(mc.getUser().getProfileId()) && !isMember(player.getUUID()))
                            player.connection.disconnect(Component.literal("Access to this shared world was removed."));
                    }
                });
            }
            control=c;
            var h=host;
            if(h!=null && !h.failure.isEmpty() && !h.stopping) {
                try { if(Files.exists(SESSION.resolve("retry.json")) && Files.deleteIfExists(SESSION.resolve("retry.json"))) h.retryAfter=0; } catch(IOException ignored) {}
                if (flag(c,"stop")) h.quit=true;
                if (!(mc.gui.screen() instanceof GenericMessageScreen))
                    mc.gui.setScreen(new GenericMessageScreen(Component.literal("World paused. "+h.failure+" Retrying save automatically.")));
                return;
            }
            if (mc.gui.overlay()!=null) return;
            String role=value(c,"role");
            long epoch=number(c,"epoch");
            var server=mc.getSingleplayerServer();
            if (flag(c,"stop")) {
                if (server!=null && host!=null && !host.stopping) mc.disconnectWithSavingScreen();
                else if (server==null) mc.stop();
                return;
            }
            if (server!=null) {
                if (host==null || mc.level==null || mc.player==null || !lease(host)) return;
                if (room!=null && !(value(room,"id")+"/"+relay).equals(published)) {
                    var out=new JsonObject();
                    out.addProperty("world",host.world);out.addProperty("epoch",host.epoch);out.addProperty("room",value(room,"id"));
                    out.addProperty("relay",relay);write("room.json",out);published=value(room,"id")+"/"+relay;
                }
                if (now>=nextInvite && !SocialBridge.commandPending() && SocialBridge.flag(SocialBridge.view,"connected")) {
                    for (var m:members()) {
                        String id=value(m,"id");
                        if (!flag(m,"online") || id.equals(value(c,"selfId")) || now<invited.getOrDefault(id,0L)) continue;
                        if (mc.getConnection()!=null && mc.getConnection().getPlayerInfo(uuid(value(m,"uuid")))!=null) continue;
                        boolean issued=room!=null && SocialBridge.rows("invites").stream().anyMatch(i->id.equals(value(i,"receiver")) &&
                            i.has("room") && i.get("room").isJsonObject() && value(room,"id").equals(value(i.getAsJsonObject("room"),"id")) && number(i,"expires")>now+10000);
                        if (!issued) { SocialBridge.invite(id);invited.put(id,now+7000);nextInvite=now+900;break; }
                    }
                }
                return;
            }
            if (host!=null && host.stopping) return;
            if (mc.level!=null && (!"guest".equals(role) || guestEpoch!=epoch)) { mc.disconnectWithSavingScreen();return; }
            if (mc.level!=null) {
                String id=value(c,"room");
                if(mc.getConnection()!=null && !id.isBlank() && id.equals(attemptedRoom) && (epoch!=joinedEpoch || !id.equals(joinedRoom))) {
                    var joined=new JsonObject();joined.addProperty("world",value(c,"world"));joined.addProperty("epoch",epoch);joined.addProperty("room",id);
                    write("joined.json",joined);joinedEpoch=epoch;joinedRoom=id;
                }
                return;
            }
            if ("host".equals(role) && triedEpoch!=epoch) {
                if (SocialBridge.busy()) SocialBridge.cancelJoin();
                triedEpoch=epoch;
                try { open(mc,c); } catch (Exception ex) { LOG.error("Could not open shared world",ex);mc.stop(); }
            } else if ("guest".equals(role)) {
                if (guestEpoch!=epoch && SocialBridge.busy()) SocialBridge.cancelJoin();
                guestEpoch=epoch;
                if (!SocialBridge.busy() && now>=nextJoin) {
                    var invite=SocialBridge.availableWorlds().stream().filter(SharedWorldSession::expected).findFirst();
                    if (invite.isPresent()) { nextJoin=now+5000;attemptedRoom=value(c,"room");SocialBridge.join(value(invite.get(),"id")); }
                    else waiting(mc);
                }
            } else if ("wait".equals(role)) {
                if (SocialBridge.busy()) SocialBridge.cancelJoin();
                waiting(mc);
            }
        } catch (Exception e) { LOG.debug("Shared world control read pending",e); }
    }
    private static void waiting(Minecraft mc) {
        String status=value(control,"status");
        if(status.isBlank()) status="Switching host…";
        if (!(mc.gui.screen() instanceof GenericMessageScreen) || !status.equals(waitMessage)) {
            waitMessage=status;
            mc.gui.setScreen(new GenericMessageScreen(Component.literal(status)));
        }
    }
    private static Host forServer(MinecraftServer server) {
        Host h=host;
        return h!=null && server.getWorldPath(LevelResource.ROOT).toAbsolutePath().normalize().equals(h.path) ? h : null;
    }
    public static UUID owner(MinecraftServer server) { Host h=forServer(server);return h==null?null:h.owner; }
    public static java.io.File ops(java.io.File fallback) {
        Host h=host;return h!=null?h.path.resolve("unbox-ops.json").toFile():fallback;
    }
    public static boolean requestExit() {
        Host h=host;
        if(h==null || h.fenced || h.approved || h.stopping || Minecraft.getInstance().getSingleplayerServer()==null) return false;
        h.quit=true;
        return true;
    }
    public static void retryWrite(Object store,Object key,Runnable retry,String message) {
        Host h=host;
        if(h==null) return;
        h.retries.put(List.of(store,key),retry);
        storageFailure(message);
    }
    public static void didWrite(Object store,Object key) {
        Host h=host;
        if(h!=null && !h.retries.isEmpty()) h.retries.remove(List.of(store,key));
    }
    public static void storageFailure(String message) {
        Host h=host;
        if(h!=null) {
            h.failed=true;
            if(!h.stopping) block(h,message);
        }
    }
    private static void block(Host h,String message) {
        boolean notify=h.failure.isEmpty();
        h.failure=message;
        h.retryAfter=System.currentTimeMillis()+8000;
        if(notify) {
            LOG.error("[Unbox shared save] {}",message);
            try {
                Files.deleteIfExists(SESSION.resolve("status-reserve"));
                status(h,true,message);
            } catch(IOException ex) { LOG.error("[Unbox shared save] Status could not be written",ex); }
        }
    }
    private static void status(Host h,boolean blocked,String reason) throws IOException {
        var e=event(h,"save");e.addProperty("blocked",blocked);e.addProperty("reason",reason);e.addProperty("at",System.currentTimeMillis());
        write("save-status.json",e);
    }
    private static void flush(IntegratedServer server,Host h) throws IOException {
        h.failed=false;
        var retry=Map.copyOf(h.retries);
        if(!retry.isEmpty()) LOG.info("Retrying {} buffered shared world writes", retry.size());
        for(var operation:retry.entrySet()) {
            operation.getValue().run();
            // Preserve a new failure registered during a replay of the same key.
            h.retries.remove(operation.getKey(),operation.getValue());
        }
        Path data=h.path.resolve("level.dat");
        var before=Files.readAttributes(data,BasicFileAttributes.class);
        if(!server.saveEverything(true,true,true) || h.failed || !h.retries.isEmpty() || !h.owner.equals(savedOwner(h.path)))
            throw new IOException("Minecraft could not write the world and player data.");
        var after=Files.readAttributes(data,BasicFileAttributes.class);
        if(Objects.equals(before.fileKey(),after.fileKey()) && before.lastModifiedTime().equals(after.lastModifiedTime()))
            throw new IOException("Minecraft did not replace level.dat.");
    }
    public static boolean fence(IntegratedServer server) {
        Host h=forServer(server);
        if (h==null) return false;
        if (h.fenced) return true;
        boolean valid=lease(h);
        if (!h.failure.isEmpty() || h.quit) {
            if (h.approved) return true;
            if (System.currentTimeMillis()<h.retryAfter) return true;
            boolean wasBlocked=!h.failure.isEmpty();
            try {
                flush(server,h);
                if(wasBlocked && flag(control,"allowCheckpoint") && valid) copyCheckpoint(h);
                if(wasBlocked) {
                    Files.write(SESSION.resolve("status-reserve"),new byte[32768]);
                    status(h,false,"");
                    h.failure="";
                    Minecraft.getInstance().execute(()->{
                        var mc=Minecraft.getInstance();
                        if(mc.gui.screen() instanceof GenericMessageScreen) mc.gui.setScreen(null);
                    });
                }
                if(h.quit && valid) {
                    h.approved=true;
                    Minecraft.getInstance().execute(()->Minecraft.getInstance().disconnectWithSavingScreen());
                    return true;
                }
            } catch(Exception e) { block(h,reason(e));return true; }
        }
        if (valid) return false;
        h.fenced=true;
        LOG.warn("Shared world lease expired at epoch {}",h.epoch);
        server.halt(false);
        return true;
    }
    public static void halt(IntegratedServer server) { Host h=forServer(server);if (h!=null && !server.isSameThread() && !h.fenced) h.orderly=true; }
    public static void stopping(IntegratedServer server) { Host h=forServer(server);if (h!=null) h.stopping=true; }
    public static void saveResult(MinecraftServer server,boolean saved) { Host h=forServer(server);if (h!=null && h.stopping) h.saved=saved; }
    public static void saveFailed(MinecraftServer server) { Host h=forServer(server);if(h!=null) storageFailure("Minecraft could not save a world chunk."); }
    public static void closed(IntegratedServer server) {
        Host h=forServer(server);
        if (h==null) return;
        try {
            if (h.orderly && h.saved && !h.failed && !h.fenced && lease(h) && h.owner.equals(savedOwner(h.path))) {
                write("event.json",event(h,"closed"));
                LOG.info("Shared world closed after final save for epoch {}",h.epoch);
            }
        } catch (Exception ex) {LOG.error("Could not verify final shared world save",ex);}
        // A completed or fenced host launch ends here; the launcher owns any recovery decision.
        Minecraft.getInstance().execute(()->Minecraft.getInstance().stop());
    }
    private static JsonObject event(Host h,String kind) {
        var e=new JsonObject();e.addProperty("event",kind);e.addProperty("epoch",h.epoch);
        e.addProperty("folder",h.path.getFileName().toString());e.addProperty("world",h.world);return e;
    }
    public static void checkpoint(IntegratedServer server) {
        Host h=forServer(server);
        long now=System.currentTimeMillis();
        if(h==null || h.fenced || h.stopping || h.failed || now<h.nextCheckpoint || !flag(control,"allowCheckpoint") || server.getPlayerList().getPlayers().isEmpty()) return;
        if(h.outstanding!=null && Files.isDirectory(h.outstanding)) { h.nextCheckpoint=now+8000;return; }
        h.nextCheckpoint=now+120000;
        try {
            if(!lease(h)) return;
            flush(server,h);
            copyCheckpoint(h);
        } catch(Exception e) { block(h,reason(e)); }
    }
    private static String reason(Exception e) {
        return e.getMessage()==null ? e.toString() : e.getMessage();
    }
    private static final class CheckpointChanged extends IOException {
        CheckpointChanged(Path file) { super(file.toString()); }
    }

    private static void copyWorldFile(Path source, Path target) throws IOException {
        try {
            // Directory enumeration on Windows can return older metadata than a direct file query.
            var before = Files.readAttributes(source, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
            if (!before.isRegularFile()) throw new IOException("Unexpected world file type: " + source.getFileName());
            Files.copy(source, target, LinkOption.NOFOLLOW_LINKS);
            var after = Files.readAttributes(source, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
            if (!after.isRegularFile() || before.size() != after.size() || before.size() != Files.size(target)
                    || !Objects.equals(before.fileKey(), after.fileKey())
                    || !before.lastModifiedTime().equals(after.lastModifiedTime())) {
                throw new CheckpointChanged(source);
            }
        } catch (NoSuchFileException ex) {
            if (source.toString().equals(ex.getFile())) throw new CheckpointChanged(source);
            throw ex;
        }
    }

    private static void copyCheckpoint(Host h) throws IOException {
        Path dest=SESSION.resolve("checkpoint-"+UUID.randomUUID());
        try {
            Files.createDirectory(dest);
            Files.walkFileTree(h.path,new SimpleFileVisitor<>() {
                @Override public FileVisitResult preVisitDirectory(Path dir,BasicFileAttributes attrs) throws IOException {
                    if (!dir.equals(h.path)) Files.createDirectory(dest.resolve(h.path.relativize(dir)));
                    return FileVisitResult.CONTINUE;
                }
                @Override public FileVisitResult visitFileFailed(Path file, IOException ex) throws IOException {
                    if (ex instanceof NoSuchFileException && !file.equals(h.path)) throw new CheckpointChanged(file);
                    throw ex;
                }
                @Override public FileVisitResult visitFile(Path file,BasicFileAttributes attrs) throws IOException {
                    if (!file.getFileName().toString().equals("session.lock"))
                        copyWorldFile(file, dest.resolve(h.path.relativize(file)));
                    return FileVisitResult.CONTINUE;
                }
            });
            if (!lease(h) || !h.owner.equals(savedOwner(dest))) throw new IOException("Checkpoint no longer current");
            var e=event(h,"checkpoint");e.addProperty("checkpoint",dest.getFileName().toString());write("event.json",e);
            h.outstanding=dest;
        } catch (IOException ex) {
            if (Files.isDirectory(dest)) try (var paths=Files.walk(dest)) {
                for (Path p:paths.sorted(Comparator.reverseOrder()).toList()) Files.deleteIfExists(p);
            } catch (IOException cleanup) { cleanup.addSuppressed(ex); throw cleanup; }
            if (ex instanceof CheckpointChanged) {
                // The live save succeeded. Only this unpublished snapshot needs another attempt.
                h.nextCheckpoint = System.currentTimeMillis() + 8000;
                LOG.warn("Coreless checkpoint deferred: {} changed during copy; retrying", ex.getMessage());
            } else {
                throw ex;
            }
        }
    }
}
