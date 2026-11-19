package dev.unbox.unpvp;
import net.minecraft.client.gui.GuiScreen;
import com.google.gson.*;
import java.util.*;
/** Classic skin and logo library with authenticated launcher-backed changes. */
final class SkinsScreen extends SolidScreen {
 private final SkinSelectionPreview preview=new SkinSelectionPreview();
 private int skinPage,logoPage,x,y;private List<JsonObject> skins=new ArrayList<>();
 private String selected="",model="classic",equipped="",signature="";private float rotation,lastX;private boolean rotating;
 SkinsScreen(GuiScreen parent){super("appearance",parent);}
 private static String text(JsonObject o,String k){return SocialBridge.text(o,k);}
 @Override boolean classic(){return true;}
 @Override boolean blurred(){return mc.theWorld==null;}
 @Override void classicLayout(){scale=Math.min(1,Math.min(width/620f,height/460f));logicalWidth=Math.round(width/scale);logicalHeight=Math.round(height/scale);x=logicalWidth/2-280;y=logicalHeight/2-205;}
 @Override void build(){
  skins=new ArrayList<>();if(LocalSkin.library.has("skins"))for(JsonElement e:LocalSkin.library.getAsJsonArray("skins"))skins.add(e.getAsJsonObject());
  if(LocalSkin.pending.isEmpty()&&LocalSkin.library.has("active")&&LocalSkin.library.get("active").isJsonObject()){JsonObject a=LocalSkin.library.getAsJsonObject("active");selected=text(a,"id");model=text(a,"model");}
  button(x+18,y+15,42,24,"Back",this::close);button(x+470,y+15,72,24,"Redeem",()->navigate(new RedeemScreen(this))).active=NameBadges.eligible();
  skinPage=Math.max(0,Math.min(skinPage,Math.max(0,skins.size()-5)));
  for(int i=skinPage;i<Math.min(skins.size(),skinPage+5);i++){final JsonObject skin=skins.get(i);LibraryButton b=new LibraryButton(x+18,y+82+(i-skinPage)*48,38,38,text(skin,"name"),()->LocalSkin.apply(text(skin,"id"),text(skin,"model")));b.skin=skin;b.selected=text(skin,"id").equals(selected);b.active=LocalSkin.pending.isEmpty();controls.add(b);}
  if(!selected.isEmpty()){Button b=button(x+118,y+364,140,24,"Slim arms: "+(model.equals("slim")?"On":"Off"),()->LocalSkin.apply(selected,model.equals("slim")?"classic":"slim"));b.active=LocalSkin.pending.isEmpty();}
  List<JsonObject> logos=new ArrayList<>();JsonObject basic=new JsonObject();basic.addProperty("id","");basic.addProperty("name","Unbox");logos.add(basic);equipped="";
  try{JsonObject assets=SocialBridge.view.getAsJsonObject("assets");if(NameBadges.eligible())for(JsonElement e:assets.getAsJsonArray("items")){JsonObject item=e.getAsJsonObject();if(text(item,"kind").equals("logo"))logos.add(item);}for(JsonElement e:assets.getAsJsonArray("equipment")){JsonObject v=e.getAsJsonObject();if(text(v,"slot").equals("logo"))equipped=text(v,"item");}}catch(RuntimeException ignored){}
  logoPage=Math.min(logoPage,Math.max(0,(logos.size()-1)/6));for(int n=logoPage*6;n<Math.min(logos.size(),logoPage*6+6);n++){JsonObject item=logos.get(n);String id=text(item,"id");int i=n-logoPage*6;LibraryButton b=new LibraryButton(x+320+i%2*112,y+82+i/2*78,102,68,text(item,"name"),()->SocialBridge.command("equip-logo",id));b.logo=NameBadges.bundled(item);b.selected=id.equals(equipped);b.active=NameBadges.eligible()&&!SocialBridge.pending();controls.add(b);}
  if(logos.size()>6){button(x+320,y+325,102,24,"Previous",()->{logoPage=Math.max(0,logoPage-1);rebuild();});button(x+432,y+325,102,24,"Next",()->{logoPage=Math.min((logos.size()-1)/6,logoPage+1);rebuild();});}signature=signature();
 }
 private String signature(){return LocalSkin.library.toString()+LocalSkin.pending+SocialBridge.view.get("assets")+SocialBridge.pending()+NameBadges.eligible();}
 @Override public void updateScreen(){super.updateScreen();if(!signature.equals(signature()))rebuild();}
 @Override void classicPaint(float mx,float my,float partial){Painter.icon("logo",x+72,y+15,25,Painter.TEXT);Painter.text("SKINS",x+110,y+22,Painter.TEXT);Painter.text("LOGOS",x+320,y+61,Painter.MUTED);if(!NameBadges.eligible())Painter.text("Microsoft sign-in required to redeem",x+320,y+354,Painter.MUTED);
  String name=mc.getSession().getUsername();BadgeTextures.icon(NameBadges.eligible()&&!equipped.isEmpty()?equipped:"badge",x+185-Painter.width(name)/2-24,y+58,18);Painter.center(name,x+185,y+63,Painter.TEXT);
  HomeScreen.player(x+72,y+87,220,278,rotation,mx,my,rotating,preview.get(selected),model);String message=LocalSkin.message.isEmpty()?SocialBridge.message:LocalSkin.message;if(skins.isEmpty()&&message.isEmpty())message="Import skins in the launcher";Painter.text(SocialPanel.clip(message,80),x+74,y+402,Painter.MUTED);
 }
 private final class LibraryButton extends Button {JsonObject skin;String logo;LibraryButton(int x,int y,int w,int h,String label,Runnable run){super(x,y,w,h,label,run);}
  @Override void draw(float mx,float my){boolean over=hit(mx,my)||focus;if(logo!=null||selected||over)Painter.round(x,y,w,h,5,selected?0xff43577e:over?0xff4b6088:0xc832353d);if(skin!=null)SocialPanel.Face.draw(skin,(int)x+7,(int)y+7,24);else{BadgeTextures.icon(logo,x+w/2-17,y+15,34);Painter.center(SocialPanel.clip(label,17),x+w/2,y+55,active?Painter.TEXT:Painter.MUTED);}}
 }
 @Override boolean interceptClick(float mx,float my,int b){if(b==0&&mx>=x+72&&mx<x+292&&my>=y+87&&my<y+365){rotating=true;lastX=mx;return true;}return false;}
 @Override protected void mouseClickMove(int x,int y,int b,long held){if(rotating){float next=x/scale;rotation+=next-lastX;lastX=next;}else super.mouseClickMove(x,y,b,held);}
 @Override protected void mouseReleased(int x,int y,int b){rotating=false;super.mouseReleased(x,y,b);}
 @Override void scroll(float mx,float my,int direction){if(mx>=x+10&&mx<x+67&&my>=y+70&&my<=y+330){skinPage-=direction;rebuild();}}
 @Override public void onGuiClosed(){super.onGuiClosed();preview.close();}
}
