package dev.unbox.capes;

import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;

// Called on the render thread. Network workers only produce immutable atlas bytes.
final class CapeCache {
 interface Renderer<T> { T upload(UUID who,byte[] atlas); void release(T texture); }
 private static final ExecutorService workers=Executors.newFixedThreadPool(3,r->{Thread t=new Thread(r,"Unbox capes");t.setDaemon(true);return t;});
 private static final Map<UUID,Entry> players=new HashMap<>();
 private static final class Entry {long used,next; Future<byte[]> pending; Object texture; int fingerprint;}
 private static long sweep;
 @SuppressWarnings("unchecked")
 static <T> T get(UUID player,Renderer<T> renderer){
  long now=System.nanoTime();
  if(now>=sweep){sweep=now+TimeUnit.SECONDS.toNanos(30);Iterator<Entry> it=players.values().iterator();while(it.hasNext()){
   Entry old=it.next();if(now-old.used<TimeUnit.MINUTES.toNanos(2))continue;
   if(old.texture!=null)renderer.release((T)old.texture);it.remove();
  }}
  Entry e=players.get(player);if(e==null){if(players.size()>=256)return null;e=new Entry();players.put(player,e);}e.used=now;
  if(e.pending!=null&&e.pending.isDone()){
   try{byte[] data=e.pending.get();int hash=Arrays.hashCode(data);
    if(data.length==0){if(e.texture!=null)renderer.release((T)e.texture);e.texture=null;}
    else if(e.texture==null||hash!=e.fingerprint)e.texture=renderer.upload(player,data);
    e.fingerprint=hash;
   }catch(Exception ignored){}e.pending=null;e.next=now+TimeUnit.SECONDS.toNanos(45);
  }
  if(e.pending==null&&now>=e.next)e.pending=workers.submit(()->download(player));
  return (T)e.texture;
 }
 private static byte[] download(UUID id)throws IOException{
  HttpURLConnection c=(HttpURLConnection)new URL("https://unbox-cape-sync.printoria-studio.workers.dev/v1/capes/"+id.toString().replace("-","")).openConnection();
  c.setConnectTimeout(6000);c.setReadTimeout(10000);c.setInstanceFollowRedirects(false);
  try{
   if(c.getResponseCode()==404)return new byte[0];
   if(c.getResponseCode()!=200)throw new IOException("Cape request failed");
   try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
    byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){if(out.size()+n>512*256*4)throw new IOException("Cape too large");out.write(b,0,n);}
    int size=out.size();for(int w:new int[]{64,128,256,512})if(size==w*w*2)return out.toByteArray();
    throw new IOException("Invalid cape atlas");
   }
  }finally{c.disconnect();}
 }
}
