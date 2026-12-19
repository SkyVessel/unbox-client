package dev.unbox.client;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.*;
import net.minecraft.client.input.*;
import java.nio.file.*;
import java.util.*;
/** Opt-in, isolated menu test. Never enters a world or injects camera input. */
final class NativeModsChecks {
 private static int ticks,stage,index,settle;private static boolean done;private static NativeModsScreen screen;private static final List<String> checks=new ArrayList<>();private static int closedLeft,closedRight;private static String originalKey;
 static void tick(Minecraft mc){
  if(!Boolean.getBoolean("unbox.nativeModsTest")||done||mc.getOverlay()!=null||mc.screen==null||++ticks<15)return;ticks=0;
  try{switch(stage++){
   case 0->{var home=mc.screen;var button=(AbstractWidget)home.children().stream().filter(w->w instanceof AbstractWidget a&&a.getMessage().getString().equals("Client Mods")).findFirst().orElseThrow();button.onClick(mouse(0,0),false);check(mc.screen instanceof NativeModsScreen,"Title opens native mod browser");screen=(NativeModsScreen)mc.screen;}
   case 1->{check(number("expansion")==0,"Initial centered list is collapsed");closedLeft=(int)number("panelX");closedRight=(int)number("panelRight");check((number("bottom")-number("listTop"))/number("rowHeight")<=8,"At most eight complete entries at once");check(!UiTransition.active(),"No fullscreen snapshot transition in native browser");shot(mc,"list");check(screen.mouseClicked(mouse(number("panelX")+50,number("listTop")+12),false),"Visible row responds to pointer selection");screen.selectId("zoom");check(mc.screen==screen,"Selection stays in the same screen");check(screen.children().stream().anyMatch(w->w instanceof AbstractSliderButton),"Real Minecraft slider widgets");check(screen.children().stream().anyMatch(w->w instanceof Button),"Real Minecraft button widgets");check(number("expansion")<1,"Opening begins without waiting for animation");}
   case 2->{if(number("expansion")<.98&&settle++<12){stage=2;break;}check(number("panelX")<closedLeft&&number("panelRight")>closedRight,"List moves left and right edge expands");check(number("expansion")>.98,"Expansion settles");shot(mc,"zoom");var slider=(AbstractSliderButton)screen.children().stream().filter(w->w instanceof AbstractSliderButton).findFirst().orElseThrow();int beforeZoom=UnboxClient.number("zoom.factor",3,2,12);var point=mouse(slider.getX()+slider.getWidth()-12,slider.getY()+10);check(screen.mouseClicked(point,false),"Native slider responds to pointer input");screen.mouseReleased(point);check(UnboxClient.number("zoom.factor",3,2,12)!=beforeZoom,"Native slider changes the real value");UnboxClient.set("zoom.factor",beforeZoom);UnboxClient.save();originalKey=UnboxClient.zoomKey.saveString();var button=(Button)screen.children().stream().filter(w->w instanceof Button b&&b.getMessage().getString().contains(UnboxClient.zoomKey.getTranslatedKeyMessage().getString())&&b.getMessage().getString().contains(":")).reduce((a,b)->b).orElseThrow();button.onClick(mouse(0,0),false);screen.keyPressed(new KeyEvent(org.lwjgl.glfw.GLFW.GLFW_KEY_J,0,0));check(UnboxClient.zoomKey.saveString().equals("key.keyboard.j"),"Native keybind control updates actual game mapping");UnboxClient.zoomKey.setKey(com.mojang.blaze3d.platform.InputConstants.getKey(originalKey));net.minecraft.client.KeyMapping.resetMapping();mc.options.save();screen.category("PvP");screen.selectId("combat-hitboxes");}
   case 3->{shot(mc,"hitboxes");screen.selectId("bactromod");}
   case 4->{shot(mc,"bactromod");screen.category("Installed");check(!ModLibrary.additional().isEmpty(),"Installed metadata available");screen.selectId("installed:"+ModLibrary.additional().getFirst().id());}
   case 5->{shot(mc,"installed");mc.options.guiScale().set(0);mc.resizeDisplay();}
   case 6->{shot(mc,"auto");check(number("panelX")>=0&&number("panelRight")<=mc.getWindow().getGuiScaledWidth(),"Auto scale panel fits viewport");mc.options.guiScale().set(1);mc.resizeDisplay();}
   case 7->{shot(mc,"scale-1");check(number("panelRight")<=mc.getWindow().getGuiScaledWidth(),"Scale 1 panel fits viewport");mc.options.guiScale().set(2);mc.resizeDisplay();screen.category("Survival");screen.selectId("minimap");}
   case 8->{screen.mouseScrolled(number("panelX")+20,number("listTop")+10,0,-10000);check(number("listTarget")==number("listMax"),"List scroll target has finite end");}
   case 9->{if(Math.abs(number("listScroll")-number("listMax"))>1&&index++<8){stage=9;break;}check(Math.abs(number("listScroll")-number("listMax"))<=1,"List smoothly reaches end");shot(mc,"list-end");index=0;}
   case 10->{var entries=PvpModules.entries().stream().filter(e->PvpSettings.supports(e.id())).toList();if(index<entries.size()){stage=10;String id=entries.get(index++).id();screen.selectId(id);var method=Class.forName("dev.unbox.client.PvpSettingsChecks").getDeclaredMethod("verify",String.class);method.setAccessible(true);method.invoke(null,id);check(true,"Author configuration saves and restores: "+id);}else{stage=11;}}
   case 11->{screen.onClose();check(mc.screen instanceof UnboxHomeScreen,"Done returns to previous menu");finish(mc,null);}
  }}catch(Throwable e){finish(mc,e);}
 }
 private static double number(String name)throws Exception{var f=NativeModsScreen.class.getDeclaredField(name);f.setAccessible(true);return ((Number)f.get(screen)).doubleValue();}
 private static MouseButtonEvent mouse(double x,double y){return new MouseButtonEvent(x,y,new MouseButtonInfo(0,0));}
 private static void check(boolean value,String label){if(!value)throw new AssertionError(label);checks.add(label);}
 private static void shot(Minecraft mc,String name){net.minecraft.client.Screenshot.grab(mc.gameDirectory,"native-mods-"+name+".png",mc.getMainRenderTarget(),1,c->{});}
 private static void finish(Minecraft mc,Throwable error){done=true;try{var r=new LinkedHashMap<String,Object>();r.put("passed",error==null);r.put("checks",checks);if(error!=null){r.put("error",error.toString());error.printStackTrace();}Files.writeString(mc.gameDirectory.toPath().resolve("native-mods-checks.json"),new com.google.gson.GsonBuilder().setPrettyPrinting().create().toJson(r));}catch(Exception e){e.printStackTrace();}mc.stop();}
}
