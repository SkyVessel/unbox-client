package dev.unbox.client;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.TimeUnit;

public class ResumableSyncTest {
    static void check(boolean value,String message) {
        if (!value) throw new AssertionError(message);
    }
    static String digest(String algorithm,byte[] data)throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance(algorithm).digest(data));
    }
    public static void main(String[] args)throws Exception {
        Path cache=Path.of(args[0]);
        byte[] data=new byte[8*1024*1024];
        new Random(82).nextBytes(data);
        String hash=digest("SHA-256",data);
        int prefix=2*1024*1024;
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/range",e->{
            try(e){
                if(!("bytes="+prefix+"-").equals(e.getRequestHeaders().getFirst("Range"))){e.sendResponseHeaders(416,-1);return;}
                e.getResponseHeaders().add("Content-Range","bytes "+prefix+"-"+(data.length-1)+"/"+data.length);
                e.sendResponseHeaders(206,data.length-prefix);
                e.getResponseBody().write(data,prefix,data.length-prefix);
            }
        });
        server.createContext("/drop",e->{try(e){e.sendResponseHeaders(200,data.length);e.getResponseBody().write(data,0,prefix);}});
        server.start();
        URI base=URI.create("http://127.0.0.1:"+server.getAddress().getPort());
        try {
            try(var file=new ResumableModFile(cache,hash,data.length)){
                try{ModrinthSync.download(new ModrinthSync.Source(base.resolve("/drop"),data.length),file,()->true);
                    throw new AssertionError("Truncated download reported success");
                }catch(IOException expected){}
                check(file.offset()==prefix,"Partial CDN bytes must survive disconnect");
                check(!Files.exists(cache.resolve(hash+".jar")),"Partial became installable");
            }
            try(var file=new ResumableModFile(cache,hash,data.length)){
                check(file.offset()==prefix,"Restart lost prefix");
                ModrinthSync.download(new ModrinthSync.Source(base.resolve("/range"),data.length),file,()->true);
                check(file.finish(),"CDN Range produced invalid content");
            }
            Files.delete(cache.resolve(hash+".jar"));
            try(var file=new ResumableModFile(cache,hash,data.length)){
                file.append(0,data,prefix);
            }
            try(var file=new ResumableModFile(cache,hash,data.length)){
                int offset=Math.toIntExact(file.offset());
                file.append(offset,Arrays.copyOfRange(data,offset,data.length),data.length-offset);
                check(file.finish(),"Host fallback could not complete CDN prefix");
            }
            Files.delete(cache.resolve(hash+".jar"));
            try(var file=new ResumableModFile(cache,hash,data.length)){
                data[0]^=1;
                file.append(0,data,data.length);
                check(!file.finish() && file.offset()==0 && !Files.exists(cache.resolve(hash+".jar")),"Corruption was promoted");
            }
            var clock=new EnvironmentTransfer.Activity(0);
            for(int minute=1;minute<=45;minute++){
                long now=TimeUnit.MINUTES.toNanos(minute);
                check(clock.active(now),"Active slow sync timed out");
                clock.progress(hash,minute,now);
            }
            clock.progress(hash,45,TimeUnit.MINUTES.toNanos(54));
            check(!clock.active(TimeUnit.MINUTES.toNanos(56)),"Identical keepalives prolonged stalled transfer");
            if(args.length>1){
                byte[] official=Files.readAllBytes(Path.of(args[1]));
                String sha1=digest("SHA-1",official),sha256=digest("SHA-256",official);
                String unknown="0000000000000000000000000000000000000000";
                var sources=ModrinthSync.resolve(Set.of(sha1,unknown));
                check(!sources.containsKey(unknown)&&sources.containsKey(sha1),"Public/private Modrinth lookup");
                try(var file=new ResumableModFile(cache,sha256,official.length)){
                    file.append(0,official,97);
                    ModrinthSync.download(sources.get(sha1),file,()->true);
                    check(file.finish(),"Official Modrinth CDN resume or SHA-256 check failed");
                }
                System.out.println("Live Modrinth lookup, miss, CDN range and SHA-256 passed");
            }
            System.out.println("Interrupted CDN, restart, host fallback, corruption, and 45 simulated minutes of progress passed");
        } finally {server.stop(0);}
    }
}
