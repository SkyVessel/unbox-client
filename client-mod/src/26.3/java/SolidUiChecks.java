package dev.unbox.client;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.components.*;
import net.minecraft.client.input.*;
import java.nio.file.*;
import java.util.*;
/** Explicit menu-only regression fixture; never loads a world or moves the camera. */
public final class SolidUiChecks {
 private static int stage,wait,index;private static boolean done;private static UnboxScreen catalog;private static final List<String> checks=new ArrayList<>();
 public static void tick(Minecraft mc){
  if(!Boolean.getBoolean("unbox.solidUiTest")||done||mc.gui.overlay()!=null||mc.gui.screen()==null)return;
  if(++wait<20)return;wait=0;
  try{switch(stage++){
   case 0->{check(mc.gui.screen() instanceof UnboxHomeScreen,"Classic title");check(has(mc.gui.screen(),"SINGLEPLAYER")&&has(mc.gui.screen(),"MULTIPLAYER")&&has(mc.gui.screen(),"Client Mods"),"Title actions retained");check(!has(mc.gui.screen(),"+"),"No server rail");var quit=find(mc.gui.screen(),"Quit game");var home=(UnboxHomeScreen)mc.gui.screen();check(quit.getX()*home.menuScale()>mc.getWindow().getGuiScaledWidth()*.85&&quit.getY()*home.menuScale()<mc.getWindow().getGuiScaledHeight()*.15,"Quit in upper right");capture(mc,"title");click(mc,"Friends");}
   case 1->{check(mc.gui.screen() instanceof FriendsScreen,"Classic friends page");capture(mc,"friends");mc.gui.screen().onClose();click(mc,"Skins");stage=20;}
   case 20->{check(mc.gui.screen() instanceof SkinLibraryScreen,"Classic skin page");check(has(mc.gui.screen(),"Back")&&has(mc.gui.screen(),"Redeem"),"Skin actions retained");capture(mc,"skins");click(mc,"Back");click(mc,"Client Mods");stage=2;}
   case 2->{check(mc.gui.screen() instanceof UnboxScreen,"Classic module cards");catalog=(UnboxScreen)mc.gui.screen();check(has(catalog,"PvP")==PvpModules.available(),"Fabric PvP category");check(!has(catalog,"Favorites")&&!has(catalog,"All"),"Only requested catalogue tabs");check(has(catalog,"Installed"),"Separate installed-mod tab");click(mc,"Installed");var added=ModLibrary.additional();check(!added.isEmpty(),"Loader supplies local mod metadata");check(added.stream().noneMatch(e->e.id().equals("unbox")||e.id().equals("fabric-api")),"Built-in loader components excluded");capture(mc,"installed");click(mc,added.get(0).name());check(mc.gui.screen() instanceof UnboxScreen,"Installed mod info uses Unbox panel");capture(mc,"installed-details");click(mc,"Back");click(mc,"Survival");capture(mc,"survival");if(PvpModules.available())click(mc,"PvP");else{click(mc,"Minimap");stage=4;}}
   case 3->{check(has(catalog,"FPS")&&has(catalog,"Crosshair Addons Public"),"Shared and public PvP cards");check(!has(catalog,"VeinMiner"),"Survival modules excluded");boolean before=UnboxClient.configured("fps");find(catalog,"Toggle FPS").onClick(mouse(0,0),false);check(UnboxClient.configured("fps")!=before,"Shared backend toggles");find(catalog,"Toggle FPS").onClick(mouse(0,0),false);capture(mc,"pvp");click(mc,"Survival");click(mc,"Zoom");}
   case 4->{check(has(mc.gui.screen(),"Search settings"),"Own settings panel");capture(mc,"settings");click(mc,"Back");check(has(mc.gui.screen(),"Survival"),"Back returns to list");mc.options.guiScale().set(1);mc.resizeGui();}
   case 5->{capture(mc,"compact");mc.options.guiScale().set(0);mc.resizeGui();}
   case 6->{capture(mc,"auto");mc.options.guiScale().set(2);mc.resizeGui();catalog=(UnboxScreen)mc.gui.screen();}
   case 7->{stage=7;var entries=PvpModules.entries().stream().filter(e->PvpSettings.supports(e.id())).toList();if(index>=entries.size()){stage=8;mc.gui.setScreen(new UnboxHomeScreen(true));break;}var entry=entries.get(index++);check(PvpModules.configure(entry.id(),catalog),"Own settings: "+entry.id());var method=Class.forName("dev.unbox.client.PvpSettingsChecks").getDeclaredMethod("verify",String.class);method.setAccessible(true);method.invoke(null,entry.id());check(true,"Config persistence: "+entry.id());if(index==1)capture(mc,"pvp-settings");mc.gui.setScreen(catalog);}
   case 8->{mc.options.guiScale().set(0);mc.resizeGui();capture(mc,"quick");check(has(mc.gui.screen(),"Edit HUD")&&!has(mc.gui.screen(),"Resume"),"HUD entry retained");mc.gui.setScreen(catalog);var f=UnboxScreen.class.getDeclaredField("maxScroll");f.setAccessible(true);check(f.getInt(catalog)>0,"List has overflow");catalog.mouseScrolled(mc.getWindow().getGuiScaledWidth()/2.,mc.getWindow().getGuiScaledHeight()/2.,0,-10000);}
   case 9->{var max=UnboxScreen.class.getDeclaredField("maxScroll");max.setAccessible(true);var target=UnboxScreen.class.getDeclaredField("targetScroll");target.setAccessible(true);var pos=UnboxScreen.class.getDeclaredField("scroll");pos.setAccessible(true);check(target.getDouble(catalog)==max.getInt(catalog)&&Math.abs(pos.getInt(catalog)-max.getInt(catalog))<=1,"Smooth scroll reaches bounded end");capture(mc,"list-end");catalog.mouseScrolled(mc.getWindow().getGuiScaledWidth()/2.,mc.getWindow().getGuiScaledHeight()/2.,0,10000);}
   case 10->{var pos=UnboxScreen.class.getDeclaredField("scroll");pos.setAccessible(true);check(pos.getInt(catalog)<=1,"Smooth scroll reaches start");mc.gui.setScreen(new UnboxHomeScreen(false));mc.options.guiScale().set(0);mc.resizeGui();}
   case 11->{capture(mc,"title-auto");finish(mc,null);}
  }}catch(Throwable e){finish(mc,e);}
 }
 private static AbstractWidget find(Screen s,String name){return (AbstractWidget)s.children().stream().filter(w->w instanceof AbstractWidget a&&a.getMessage().getString().equals(name)).findFirst().orElseThrow(()->new AssertionError("Missing "+name));}
 private static boolean has(Screen s,String name){return s.children().stream().anyMatch(w->w instanceof AbstractWidget a&&a.getMessage().getString().equals(name));}
 private static MouseButtonEvent mouse(double x,double y){return new MouseButtonEvent(x,y,new MouseButtonInfo(1,0));}
 private static void click(Minecraft mc,String name){var s=mc.gui.screen();var w=find(s,name);float scale=s instanceof UnboxScreen u?u.menuScale():s instanceof UnboxHomeScreen h?h.menuScale():s instanceof FriendsScreen f?f.menuScale():s instanceof SkinLibraryScreen k?k.menuScale():1;float offset=s instanceof UnboxHomeScreen h?h.menuOffsetY():s instanceof FriendsScreen f?f.menuOffsetY():0;var e=mouse((w.getX()+w.getWidth()/2.)*scale,(w.getY()+w.getHeight()/2.+offset)*scale);if(!s.mouseClicked(e,false))throw new AssertionError("Click missed "+name);s.mouseReleased(e);}
 private static void check(boolean ok,String label){if(!ok)throw new AssertionError(label);checks.add(label);}
 private static void capture(Minecraft mc,String name){net.minecraft.client.Screenshot.grab(mc.gameDirectory,"classic-"+name+".png",mc.gameRenderer.mainRenderTarget(),1,c->{});}
 private static void finish(Minecraft mc,Throwable error){done=true;try{var report=new LinkedHashMap<String,Object>();report.put("passed",error==null);report.put("checks",checks);if(error!=null){report.put("error",error.toString());error.printStackTrace();}Files.createDirectories(mc.gameDirectory.toPath().resolve("solid-proof"));Files.writeString(mc.gameDirectory.toPath().resolve("solid-proof/checks.json"),new com.google.gson.GsonBuilder().setPrettyPrinting().create().toJson(report));}catch(Exception e){e.printStackTrace();}mc.stop();}
}
