package dev.unbox.client;

import com.google.gson.*;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import java.nio.file.*;
import java.util.*;

/** FPS profiles use the dedicated friend profile for authentication and mod synchronization. */
public final class FpsFriendWorlds extends Screen {
 private final Screen servers;
 private List<JsonObject> worlds=List.of();
 private String signature="",selected="",status="";
 private int page,ticks;
 public FpsFriendWorlds(Screen servers){super(Component.literal("Friend worlds"));this.servers=servers;}
 private Path path(String name){return minecraft.gameDirectory.toPath().resolve(name);}
 private void refresh(){
  List<JsonObject> next=new ArrayList<>();
  try{
   Path file=path("unbox-friend-worlds.json");
   if(Files.size(file)<131072){
    var view=JsonParser.parseString(Files.readString(file)).getAsJsonObject();
    long now=System.currentTimeMillis();
    if(now-view.get("updated").getAsLong()<30000 && view.get("uuid").getAsString().equalsIgnoreCase(minecraft.getUser().getProfileId().toString().replace("-",""))){
     for(var v:view.getAsJsonArray("worlds"))if(v.getAsJsonObject().get("expires").getAsLong()>now)next.add(v.getAsJsonObject());
    }
   }
  }catch(Exception ignored){}
  if(!next.toString().equals(signature)){signature=next.toString();worlds=next;if(next.stream().noneMatch(v->v.get("id").getAsString().equals(selected)))selected="";init();}
 }
 private Button button(int x,int y,int w,String text,Runnable run){
  return addRenderableWidget(Button.builder(Component.literal(text),b->run.run()).bounds(x,y,w,20).build());
 }
 @Override protected void init(){
  clearWidgets();button(6,6,64,"Servers",this::onClose);button(74,6,90,"Friend worlds",()->{}).active=false;
  int rows=Math.max(1,(height-110)/24),left=Math.max(8,(width-380)/2),w=width-2*left;
  page=Math.min(page,Math.max(0,(worlds.size()-1)/rows));
  if(worlds.isEmpty())button(left,45,w,"No active world invitations",()->{}).active=false;
  for(int i=page*rows;i<Math.min(worlds.size(),(page+1)*rows);i++){
   var v=worlds.get(i);String id=v.get("id").getAsString();
   button(left,40+24*(i%rows),w,(id.equals(selected)?"✓  ":"")+v.get("world").getAsString()+"  ·  "+v.get("host").getAsString(),()->{selected=id;status="";init();});
  }
  if(worlds.size()>rows){button(left,height-63,58,"Prev",()->{page--;init();}).active=page>0;button(left+62,height-63,58,"Next",()->{page++;init();}).active=(page+1)*rows<worlds.size();}
  button(left,height-32,w,status.isEmpty()?"Review in friend profile":status,this::review).active=!selected.isEmpty();
 }
 private void review(){
  var request=new JsonObject();request.addProperty("id",selected);request.addProperty("at",System.currentTimeMillis());request.addProperty("accountUuid",minecraft.getUser().getProfileId().toString());
  try{Path tmp=Files.createTempFile(minecraft.gameDirectory.toPath(),"switch-",".tmp");Files.writeString(tmp,request.toString());Files.move(tmp,path("unbox-switch-request.json"),StandardCopyOption.REPLACE_EXISTING);minecraft.stop();}
  catch(Exception e){status="Could not switch. Retry";init();}
 }
 @Override public void tick(){if(ticks++%20==0)refresh();}
 @Override public void onClose(){minecraft.setScreen(servers);}
}
