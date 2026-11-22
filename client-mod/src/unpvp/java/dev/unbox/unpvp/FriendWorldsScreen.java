package dev.unbox.unpvp;
import com.google.gson.JsonObject;
import net.minecraft.client.gui.*;
import java.util.*;

final class FriendWorldsScreen extends GuiScreen {
 private final GuiScreen servers;private List<JsonObject> worlds=Collections.emptyList();
 private int page,ticks;private String selected="";
 FriendWorldsScreen(GuiScreen servers){this.servers=servers;}
 private int rows(){return Math.max(1,(height-116)/29);}
 @Override public void initGui(){
  buttonList.clear();worlds=SocialBridge.worlds();page=Math.min(page,Math.max(0,(worlds.size()-1)/rows()));
  buttonList.add(new GuiButton(1,6,6,64,20,"Servers"));
  GuiButton tab=new GuiButton(2,74,6,90,20,"Friend worlds");tab.enabled=false;buttonList.add(tab);
  int x=Math.max(8,(width-380)/2);
  for(int i=page*rows();i<Math.min(worlds.size(),(page+1)*rows());i++){
   JsonObject v=worlds.get(i);buttonList.add(new GuiButton(20+i,x+28,38+29*(i%rows()),width-2*x-28,20,SocialBridge.text(v.getAsJsonObject("room"),"name")+"  ·  "+SocialBridge.text(v,"senderName")));
  }
  if(page>0)buttonList.add(new GuiButton(4,x,height-51,50,20,"Prev"));
  if((page+1)*rows()<worlds.size())buttonList.add(new GuiButton(5,x+54,height-51,50,20,"Next"));
  if(SocialBridge.findInvite(selected)!=null)buttonList.add(new GuiButton(3,width-x-70,height-29,70,20,"Continue"));
 }
 @Override protected void actionPerformed(GuiButton b){
  if(b.id==1)mc.displayGuiScreen(servers);else if(b.id==3)SocialBridge.join(selected);
  else{if(b.id==4)page--;if(b.id==5)page++;if(b.id>=20)selected=SocialBridge.text(worlds.get(b.id-20),"id");initGui();}
 }
 @Override public void updateScreen(){if(++ticks%20==0)initGui();}
 @Override protected void keyTyped(char c,int key){if(key==1)mc.displayGuiScreen(servers);else super.keyTyped(c,key);}
 @Override public void drawScreen(int mx,int my,float d){
  drawDefaultBackground();int x=Math.max(8,(width-380)/2);
  for(int i=page*rows();i<Math.min(worlds.size(),(page+1)*rows());i++){
   for(JsonObject f:SocialBridge.rows("friends"))if(SocialBridge.text(f,"id").equals(SocialBridge.text(worlds.get(i),"sender"))){SocialPanel.Face.draw(f,x,37+29*(i%rows()),22);break;}
  }
  if(worlds.isEmpty())drawCenteredString(fontRendererObj,"No active world invitations",width/2,height/2,0xffffff);
  JsonObject world=SocialBridge.findInvite(selected);
  if(world!=null){String version=SocialBridge.text(world.getAsJsonObject("room"),"minecraft");drawString(fontRendererObj,version.equals("1.8.9")?"1.8.9 · No files are transferred":"Review shared files in the matching profile",x,height-22,0xffffff);}
  super.drawScreen(mx,my,d);
 }
}
