package dev.unbox.capes;

import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.core.ClientAsset;
import net.minecraft.resources.Identifier;

import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public final class CapeTextures {
    static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(6)).build();
    static URI endpoint(UUID uuid) {
        return URI.create("https://unbox-cape-sync.printoria-studio.workers.dev/v1/capes/"+uuid.toString().replace("-",""));
    }
    static int width(int length) throws IOException {
        for (int w : new int[]{64,128,256,512}) if (length==w*w*2) return w;
        throw new IOException("Unsupported cape dimensions");
    }
    private static final class Entry {
        long lastUsed, next;
        boolean pending;
        String etag="";
        ClientAsset.ResourceTexture cape;
    }
    // All entry and texture mutations are confined to the client thread.
    private static final Map<UUID,Entry> entries=new HashMap<>();
    private static final AtomicInteger requests=new AtomicInteger();
    private static Object level;
    private static int ticks;
    public static void tick() {
        var mc=Minecraft.getInstance();
        boolean reset=mc.level!=level;
        level=mc.level;
        if (!reset && ++ticks%200!=0) return;
        long now=System.nanoTime();
        entries.values().removeIf(e->{
            if (!reset && now-e.lastUsed<Duration.ofMinutes(2).toNanos()) return false;
            release(e);return true;
        });
    }
    private static void release(Entry e) {
        if(e.cape!=null) Minecraft.getInstance().getTextureManager().release(e.cape.texturePath());
        e.cape=null;
    }
    public static ClientAsset.ResourceTexture get(UUID uuid) {
        var mc=Minecraft.getInstance();
        if (!mc.isSameThread() || mc.level==null) return null;
        var e=entries.get(uuid);
        if(e==null){if(entries.size()>=512)return null;e=new Entry();entries.put(uuid,e);}
        long now=System.nanoTime();e.lastUsed=now;
        if(!e.pending && now>=e.next && requests.get()<4) fetch(uuid,e);
        return e.cape;
    }
    static void invalidate(UUID uuid) {
        var entry=entries.remove(uuid);
        if(entry!=null)release(entry);
    }
    private static void fetch(UUID uuid,Entry entry) {
        entry.pending=true;requests.incrementAndGet();
        var builder=HttpRequest.newBuilder(endpoint(uuid)).timeout(Duration.ofSeconds(10));
        if(!entry.etag.isEmpty())builder.header("If-None-Match",entry.etag);
        Thread.startVirtualThread(()->{
            try {
                var res=HTTP.send(builder.GET().build(),HttpResponse.BodyHandlers.ofInputStream());
                try(var in=res.body()) {
                    int status=res.statusCode();
                    if(status!=200 && status!=404 && status!=304)throw new IOException("HTTP "+status);
                    byte[] data=null;
                    if(status==200){
                        int size=Math.toIntExact(res.headers().firstValueAsLong("Content-Length").orElse(-1));
                        if(size!=-1)width(size);
                        var timeout=CompletableFuture.runAsync(()->{try{in.close();}catch(IOException ignored){}},CompletableFuture.delayedExecutor(10,TimeUnit.SECONDS));
                        try{data=in.readNBytes(512*256*4+1);width(data.length);}finally{timeout.cancel(false);}
                    }
                    byte[] pixels=data;
                    Minecraft.getInstance().execute(()->finish(uuid, entry,status,pixels,res.headers().firstValue("ETag").orElse("")));
                }
            } catch(Exception ex) {
                Minecraft.getInstance().execute(()->finish(uuid,entry,0,null,""));
            }
        });
    }
    private static void finish(UUID uuid,Entry e,int status,byte[] bytes,String tag) {
        requests.decrementAndGet();
        if(entries.get(uuid)!=e)return;
        e.pending=false;e.next=System.nanoTime()+Duration.ofSeconds(status==0?20:45).toNanos();
        if(status==404){release(e);e.etag="";return;}
        if(status!=200)return;
        try {
            int w=width(bytes.length);
            var image=new NativeImage(w,w/2,false);
            for(int i=0;i<bytes.length;i+=4){
                int rgba=(bytes[i]&255)|((bytes[i+1]&255)<<8)|((bytes[i+2]&255)<<16)|((bytes[i+3]&255)<<24);
                int n=i/4;image.setPixelABGR(n%w,n/w,rgba);
            }
            var id=Identifier.fromNamespaceAndPath("unbox_capes","player/"+uuid);
            Minecraft.getInstance().getTextureManager().register(id,new DynamicTexture(()->"Unbox player cape",image));
            e.cape=new ClientAsset.ResourceTexture(id,id);e.etag=tag;
        }catch(IOException ignored){}
    }
}
