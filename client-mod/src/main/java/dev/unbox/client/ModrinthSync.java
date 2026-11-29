package dev.unbox.client;

import com.google.gson.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.BooleanSupplier;

/** The invitation supplies a hash only. URLs must come from Modrinth's own response. */
final class ModrinthSync {
    record Source(URI url, long size) {}
    private static HttpURLConnection open(URI uri)throws IOException {
        HttpURLConnection c=(HttpURLConnection)uri.toURL().openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(5000); c.setReadTimeout(12000);
        c.setRequestProperty("User-Agent","SkyVessel/UnboxClient (friend-world sync)");
        c.setRequestProperty("Accept-Encoding","identity");
        return c;
    }
    static Map<String,Source> resolve(Set<String> hashes) {
        Map<String,Source> found=new HashMap<>();
        List<String> list=new ArrayList<>(hashes);
        for(int i=0;i<list.size();i+=64){
            List<String> group=list.subList(i,Math.min(i+64,list.size()));
            HttpURLConnection c=null;
            try {
                c=open(URI.create("https://api.modrinth.com/v2/version_files"));
                c.setRequestMethod("POST");c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");
                JsonObject request=new JsonObject();request.addProperty("algorithm","sha1");
                request.add("hashes",new Gson().toJsonTree(group));
                try(var out=c.getOutputStream()){out.write(request.toString().getBytes(StandardCharsets.UTF_8));}
                if(c.getResponseCode()!=200) break;
                try(var in=c.getInputStream()){
                    byte[] data=in.readNBytes(4*1024*1024+1);
                    if(data.length>4*1024*1024) break;
                    var result=JsonParser.parseString(new String(data,StandardCharsets.UTF_8)).getAsJsonObject();
                    for(String h:group){
                        if(!result.has(h)) continue;
                        for(var entry:result.getAsJsonObject(h).getAsJsonArray("files")){
                            var file=entry.getAsJsonObject();
                            if(!h.equals(file.getAsJsonObject("hashes").get("sha1").getAsString())) continue;
                            URI url=URI.create(file.get("url").getAsString());
                            if("https".equals(url.getScheme()) && "cdn.modrinth.com".equals(url.getHost())
                                && url.getPort()==-1 && url.getUserInfo()==null && url.getPath().startsWith("/data/"))
                                found.put(h,new Source(url,file.get("size").getAsLong()));
                        }
                    }
                }
            }catch(Exception unavailable){break;}finally{if(c!=null)c.disconnect();}
        }
        return found;
    }
    static void download(Source source, ResumableModFile file, BooleanSupplier live)throws IOException {
        if(!live.getAsBoolean())return;
        HttpURLConnection c=open(source.url());
        try{
            long at=file.offset();
            if(at==source.size())return;
            if(at>0)c.setRequestProperty("Range","bytes="+at+"-");
            int status=c.getResponseCode();
            if(status==206){
                String range="bytes "+at+"-"+(source.size()-1)+"/"+source.size();
                if(!range.equals(c.getHeaderField("Content-Range")))throw new IOException("CDN returned a different range");
            }else if(status==200 && at==0){}else throw new IOException("CDN cannot serve the requested range");
            long length=c.getContentLengthLong();
            if(length>=0 && length!=source.size()-at)throw new IOException("CDN file size mismatch");
            try(var in=c.getInputStream()){
                byte[] bytes=new byte[65536];
                while(at<source.size() && live.getAsBoolean()){
                    int n=in.read(bytes,0,(int)Math.min(bytes.length,source.size()-at));
                    if(n<0)throw new EOFException("Incomplete CDN download");
                    file.append(at,bytes,n);at+=n;
                }
            }
        }finally{c.disconnect();}
    }
}
