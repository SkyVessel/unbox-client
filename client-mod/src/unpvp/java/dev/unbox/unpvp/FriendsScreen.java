package dev.unbox.unpvp;
import net.minecraft.client.gui.GuiScreen;
import com.google.gson.JsonObject;
import java.util.*;
/** Classic friend management, sharing the same launcher protocol as modern clients. */
final class FriendsScreen extends UiScreen {
 private int page,x,y;private Field code;private String signature="";private List<JsonObject> rows=Collections.emptyList();
 FriendsScreen(GuiScreen parent){super(parent);}
 @Override boolean blurred(){return true;}
 @Override void layout(){String value=code==null?"":code.value;scale=Math.min(width/720f,height/480f);logicalWidth=Math.round(width/scale);logicalHeight=Math.round(height/scale);x=logicalWidth/2-260;y=logicalHeight/2-190;
  rows=SocialBridge.rows("friends");page=Math.min(page,Math.max(0,(rows.size()-1)/6));code=field(x+18,y+73,176,23,value,"Friend code",s->{});code.max=12;
  button(x+203,y+73,83,23,"Add friend",()->{if(code.value.matches("[a-fA-F0-9]{12}"))SocialBridge.command("request",code.value.toUpperCase(Locale.ROOT));else SocialBridge.message="Enter a 12-character friend code";});
  button(x+299,y+73,104,23,"Copy my code",()->{if(SocialBridge.view.has("self")){GuiScreen.setClipboardString(SocialBridge.text(SocialBridge.view.getAsJsonObject("self"),"code"));SocialBridge.message="Friend code copied";}});
  button(x+449,y+15,53,24,"Back",this::close);
  for(int i=page*6;i<Math.min(rows.size(),page*6+6);i++){JsonObject f=rows.get(i);int yy=y+117+(i-page*6)*33;String id=SocialBridge.text(f,"id");if(!SocialBridge.text(f,"accepted").equals("1")&&SocialBridge.text(f,"direction").equals("incoming")){button(x+361,yy,64,24,"Accept",()->SocialBridge.command("accept",id));button(x+434,yy,68,24,"Decline",()->SocialBridge.command("remove",id));}else if(SocialBridge.text(f,"accepted").equals("1"))button(x+426,yy,76,24,"Invite",()->SocialBridge.invite(id)).active=SocialBridge.flag(f,"online")&&mc.getIntegratedServer()!=null;}
  button(x+18,y+321,132,24,"Popup: "+SocialNotifications.popupSeconds()+"s",()->{int s=SocialNotifications.popupSeconds();UiState.set("social.popupSeconds",s<15?15:s<30?30:s<60?60:15);UiState.save();initGui();});
  button(x+370,y+321,60,24,"Previous",()->{page=Math.max(0,page-1);initGui();}).active=page>0;button(x+439,y+321,63,24,"Next",()->{page=Math.min(Math.max(0,(rows.size()-1)/6),page+1);initGui();}).active=(page+1)*6<rows.size();signature=signature();
 }
 private String signature(){return SocialBridge.rows("friends").toString()+SocialBridge.view.get("self")+(mc.getIntegratedServer()!=null);}
 @Override public void updateScreen(){if(!signature.equals(signature())&&!textFocused())initGui();}
 @Override void paint(float mx,float my,float partial){Painter.icon("logo",x+18,y+15,25,Painter.TEXT);Painter.text("FRIENDS",x+57,y+22,Painter.TEXT);String self=SocialBridge.view.has("self")?SocialBridge.text(SocialBridge.view.getAsJsonObject("self"),"code"):"Offline";Painter.text("Your code  ·  "+self,x+18,y+53,Painter.MUTED);
  for(int i=page*6;i<Math.min(rows.size(),page*6+6);i++)SocialPanel.row(rows.get(i),x+18,y+117+(i-page*6)*33);if(rows.isEmpty())Painter.text("Add a friend using their code",x+18,y+136,Painter.MUTED);Painter.text((page+1)+" / "+Math.max(1,(rows.size()+5)/6),x+170,y+327,Painter.MUTED);Painter.text(SocialPanel.clip(SocialBridge.message,73),x+18,y+359,Painter.MUTED);}
}
