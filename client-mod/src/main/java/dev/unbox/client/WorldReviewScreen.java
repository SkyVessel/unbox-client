package dev.unbox.client;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import java.util.*;
import java.util.concurrent.CompletableFuture;

/** Only the authenticated login manifest reaches this screen. Nothing is requested until Join. */
final class WorldReviewScreen extends Screen {
 private static final int BACKGROUND=0xdf17191c,TEXT=0xffeef2f4,MUTED=0xffc1c8ce;
 private static final int[] INSET={7,5,3,2,2,1,1};
 record Choice(boolean packs,boolean shaders){}
 private final Screen parent;
 private final List<EnvironmentManifest.Entry> files;
 private final CompletableFuture<Choice> answer;
 private int page,detail=-1;
 private boolean packs=true,shaders=true;
 private WorldReviewScreen(Screen parent,List<EnvironmentManifest.Entry> files,CompletableFuture<Choice> answer){
  super(Component.literal("Friend world"));this.parent=parent;this.files=files;this.answer=answer;
 }
 static void show(List<EnvironmentManifest.Entry> files,CompletableFuture<Choice> answer){
  var mc=Minecraft.getInstance();
  mc.execute(()->{if(!answer.isDone())mc.setScreen(new WorldReviewScreen(mc.screen,files,answer));});
 }
 private int rows(){return Math.max(1,(height-142)/15);}
 private int left(){return Math.max(8,(width-500)/2);}
 private int right(){return width-left();}
 private Button button(int x,int y,int w,String label,Runnable action){
  return addRenderableWidget(Button.builder(Component.literal(label),b->action.run()).bounds(x,y,w,20).build());
 }
 @Override protected void init(){
  clearWidgets();page=Math.min(page,Math.max(0,(files.size()-1)/rows()));
  if(detail>=0){button(left(),height-36,70,"Back",()->{detail=-1;init();});return;}
  for(int i=page*rows();i<Math.min(files.size(),(page+1)*rows());i++){
   final int index=i;
   addRenderableWidget(Button.builder(Component.literal("Info"),b->{detail=index;init();}).bounds(right()-38,79+15*(i%rows()),38,14).build());
  }
  int w=(right()-left()-6)/2;
  button(left(),51,w,(packs?"[x] ":"[ ] ")+"Texture packs",()->{packs=!packs;init();});
  button(left()+w+6,51,w,(shaders?"[x] ":"[ ] ")+"Shaders",()->{shaders=!shaders;init();});
  button(left(),height-36,55,"Cancel",this::onClose);
  button(right()-70,height-36,70,"Join",()->{if(answer.complete(new Choice(packs,shaders)))minecraft.setScreen(parent);});
  button(width/2-53,height-36,50,"Prev",()->{page--;init();}).active=page>0;
  button(width/2+3,height-36,50,"Next",()->{page++;init();}).active=(page+1)*rows()<files.size();
 }
 @Override public void onClose(){if(detail>=0){detail=-1;init();return;}if(answer.complete(null)){SocialBridge.cancelJoin();minecraft.setScreen(new MultiplayerHubScreen(new UnboxHomeScreen(false)));}}
 @Override public void tick(){if(answer.isDone()&&minecraft.screen==this)minecraft.setScreen(parent);}
 @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
  // The login screen can appear before the Unbox font and corner textures are available.
  int x=left()-4,x2=right()+4,bottom=height-6;
  for(int i=0;i<INSET.length;i++){
   int inset=INSET[i];
   PanelStyle.fill(g,x+inset,8+i,x2-inset,9+i,BACKGROUND);
   PanelStyle.fill(g,x+inset,bottom-1-i,x2-inset,bottom-i,BACKGROUND);
  }
  PanelStyle.fill(g,x,8+INSET.length,x2,bottom-INSET.length,BACKGROUND);
  PanelStyle.hudLabel(g,font.plainSubstrByWidth(SocialBridge.worldName(),right()-left()-12),left()+6,17,TEXT,false);
  PanelStyle.hudLabel(g,"Shared files ("+files.size()+")",left()+6,34,MUTED,false);
  if(detail>=0){
   var f=files.get(detail);int y=51;
   for(String line:List.of(f.name(),f.id()+"  "+f.version(),f.size()+" bytes","SHA-256",f.hash().substring(0,32),f.hash().substring(32))){
    for(var part:font.split(Component.literal(line.replaceAll("[\\p{Cntrl}§]","?")),right()-left()-12)){
     g.centeredText(font,part,width/2,y,TEXT);y+=11;
    }
   }
   super.extractRenderState(g,mx,my,delta);return;
  }
  if(files.isEmpty())PanelStyle.hudLabel(g,"No shared files",left()+6,82,MUTED,false);
  for(int i=page*rows();i<Math.min(files.size(),(page+1)*rows());i++){
   var e=files.get(i);String kind=e.kind().equals("mods")?"Mod":e.kind().equals("shaderpacks")?"Shader":"Texture";
   String text=kind+"  ·  "+(e.kind().equals("mods")?e.id()+"  "+e.version()+"  ·  ":"")+e.name();
   PanelStyle.hudLabel(g,font.plainSubstrByWidth(text.replaceAll("[\\p{Cntrl}§]","?"),right()-left()-52),left()+6,82+15*(i%rows()),TEXT,false);
  }
  super.extractRenderState(g,mx,my,delta);
 }
}
