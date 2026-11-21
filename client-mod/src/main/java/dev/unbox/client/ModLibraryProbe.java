package dev.unbox.client;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractWidget;
import java.nio.file.*;
import java.util.*;
/** Explicit menu-only fixture used across native modern versions. */
final class ModLibraryProbe {
 private static int ticks,stage;private static boolean done;private static double radius;private static final List<String> checks=new ArrayList<>();
 private static boolean compactCards(){return Platform.loader().equals("fabric")&&Platform.mod("minecraft").version().equals("26.3");}
 static void tick(Minecraft mc){if(done||!Boolean.getBoolean("unbox.modLibraryTest")||mc.getOverlay()!=null||mc.screen==null)return;if(++ticks<30)return;ticks=0;
  try{switch(stage++){
   case 0->{mc.options.guiScale().set(0);mc.resizeGui();mc.setScreen(new UnboxScreen(mc.screen));}
   case 1->{UnboxScreen s=(UnboxScreen)mc.screen;geometry(mc,s);radius=field(s,"cardRadius")*s.menuScale()*mc.getWindow().getGuiScale();shot(mc,"auto");mc.options.guiScale().set(1);mc.resizeGui();}
   case 2->{UnboxScreen s=(UnboxScreen)mc.screen;geometry(mc,s);check(Math.abs(radius-field(s,"cardRadius")*s.menuScale()*mc.getWindow().getGuiScale())<2,"Stable corner radius");shot(mc,"scale-1");mc.options.guiScale().set(2);mc.resizeGui();}
   case 3->{UnboxScreen s=(UnboxScreen)mc.screen;geometry(mc,s);shot(mc,"scale-2");var action=button(s,"Installed").getClass().getDeclaredField("action");action.setAccessible(true);((Runnable)action.get(button(s,"Installed"))).run();}
   case 4->{UnboxScreen s=(UnboxScreen)mc.screen;if(compactCards()){
    var card=button(s,ModLibrary.additional().get(0).name());check(card.getWidth()==card.getHeight(),"Square installed-mod cards");
   }else check(s.children().stream().anyMatch(w->w.getClass().getSimpleName().equals("InstalledRow")),"Vertical installed-mod rows");shot(mc,"installed");var entry=ModLibrary.additional().get(0);mc.setScreen(new UnboxScreen(s,"installed:"+entry.id()));}
   case 5->{check(mc.screen instanceof UnboxScreen,"Own installed-mod description panel");shot(mc,"details");finish(mc,null);}
  }}catch(Throwable e){finish(mc,e);}
 }
 private static void geometry(Minecraft mc,UnboxScreen screen)throws Exception{var card=(AbstractWidget)screen.children().stream().filter(c->c.getClass().getSimpleName().equals("Card")).findFirst().orElseThrow();var toggle=(AbstractWidget)screen.children().stream().filter(c->c instanceof AbstractWidget w&&w.getMessage().getString().startsWith("Toggle ")).findFirst().orElseThrow();
 if(compactCards()){
  check(card.getHeight()==card.getWidth(),"Square module card");
  check(toggle.getWidth()<card.getWidth()/2&&toggle.getX()>card.getX()&&toggle.getBottom()<=card.getBottom()&&toggle.getY()>card.getY()+card.getHeight()/2,"Small switch inside lower-left corner");
 }else{
  check(card.getWidth()==card.getHeight()+field(screen,"toggleHeight"),"Square card at GUI Scale "+mc.options.guiScale().get());
  check(toggle.getWidth()==card.getWidth()&&Math.abs(toggle.getHeight()/(double)toggle.getWidth()-30./140)<.02,"Full-width switch ratio");
 }
 int left=field(screen,"left"),pw=field(screen,"pw"),top=field(screen,"top"),ph=field(screen,"ph");
 check(Math.abs((left+pw/2.)*screen.menuScale()-mc.getWindow().getGuiScaledWidth()/2.)<=screen.menuScale(),"Panel horizontally centered");
 check(Math.abs((top+ph/2.)*screen.menuScale()-mc.getWindow().getGuiScaledHeight()/2.)<=screen.menuScale(),"Panel vertically centered");
 int right=screen.children().stream().filter(c->c.getClass().getSimpleName().equals("Card")).mapToInt(c->((AbstractWidget)c).getX()+((AbstractWidget)c).getWidth()).max().orElseThrow();
 check(right==left+pw-18,"Header and card right edges aligned");check(left+pw-8-right==10,"Scrollbar stays beside card grid");
 var cache=ModuleIconRenderer.class.getDeclaredField("CACHE");cache.setAccessible(true);check(!((Map<?,?>)cache.get(null)).isEmpty(),"Scale-aware vector masks used");}
 private static int field(Object owner,String name)throws Exception{var f=owner.getClass().getDeclaredField(name);f.setAccessible(true);return f.getInt(owner);}
 private static AbstractWidget button(UnboxScreen screen,String label){return (AbstractWidget)screen.children().stream().filter(c->c instanceof AbstractWidget w&&w.getMessage().getString().equals(label)).findFirst().orElseThrow();}
 private static void check(boolean ok,String label){if(!ok)throw new AssertionError(label);checks.add(label);}
 private static void shot(Minecraft mc,String name){net.minecraft.client.Screenshot.grab(mc.gameDirectory,"mod-library-"+name+".png",mc.getMainRenderTarget(),1,c->{});}
 private static void finish(Minecraft mc,Throwable error){done=true;try{var report=new LinkedHashMap<String,Object>();report.put("passed",error==null);report.put("checks",checks);if(error!=null){report.put("error",error.toString());error.printStackTrace();}Files.writeString(mc.gameDirectory.toPath().resolve("mod-library-checks.json"),new com.google.gson.GsonBuilder().setPrettyPrinting().create().toJson(report));}catch(Exception e){e.printStackTrace();}mc.stop();}
}
