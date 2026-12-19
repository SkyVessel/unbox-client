package dev.unbox.client;

import com.google.gson.JsonObject;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import java.util.List;

final class FriendWorldsScreen extends Screen {
 private final Screen servers;
 private List<JsonObject> worlds=List.of();
 private String signature="";
 private int page;
 FriendWorldsScreen(Screen servers){super(Component.literal("Friend worlds"));this.servers=servers;}
 private int rows(){return Math.max(1,(height-96)/34);}
 private int left(){return Math.max(8,(width-420)/2);}
 private Button button(int x,int y,int w,String name,Runnable action){
  return addRenderableWidget(Button.builder(Component.literal(name),b->action.run()).bounds(x,y,w,20).build());
 }
 @Override protected void init(){
  clearWidgets();worlds=SocialBridge.availableWorlds();page=Math.min(page,Math.max(0,(worlds.size()-1)/rows()));
  button(6,6,64,"Servers",this::onClose);
  button(74,6,90,"Friend worlds",()->{}).active=false;
  button(width-64,6,58,"Friends",()->minecraft.setScreen(new FriendsScreen(this)));
  for(int i=page*rows();i<Math.min(worlds.size(),(page+1)*rows());i++){
   JsonObject invite=worlds.get(i);
   String name=SocialBridge.text(invite.getAsJsonObject("room"),"name")+"  ·  "+SocialBridge.text(invite,"senderName");
   button(left()+30,44+(i%rows())*34,width-left()*2-30,font.plainSubstrByWidth(name,width-left()*2-46),()->SocialBridge.join(SocialBridge.text(invite,"id"))).active=SocialBridge.flag(SocialBridge.view,"connected")&&!SocialBridge.busy();
  }
  if(worlds.size()>rows()){button(width/2-60,height-30,57,"Prev",()->{page--;init();}).active=page>0;button(width/2+3,height-30,57,"Next",()->{page++;init();}).active=(page+1)*rows()<worlds.size();}
 }
 @Override public void tick(){
  String next=SocialBridge.availableWorlds().stream().map(i->SocialBridge.text(i,"id")+SocialBridge.text(i,"senderName")+SocialBridge.text(i.getAsJsonObject("room"),"name")).toList().toString()+SocialBridge.busy()+SocialBridge.flag(SocialBridge.view,"connected");
  if(!next.equals(signature)){signature=next;init();}
 }
 @Override public void onClose(){minecraft.setScreen(servers);}
 @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
  if(worlds.isEmpty())PanelStyle.center(g,"No active world invitations",width/2,height/2,0xffeeeeee);
  for(int i=page*rows();i<Math.min(worlds.size(),(page+1)*rows());i++){
   String sender=SocialBridge.text(worlds.get(i),"sender");
   var face=SocialBridge.rows("friends").stream().filter(f->sender.equals(SocialBridge.text(f,"id"))).findFirst().orElse(new JsonObject());
   FriendsOverlay.drawFace(g,face,left(),42+(i%rows())*34);
  }
  super.extractRenderState(g,mx,my,delta);
 }
}
