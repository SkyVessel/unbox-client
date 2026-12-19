package dev.unbox.client;
import java.nio.file.Path;
import java.util.function.Consumer;
import net.minecraft.client.*;
import net.minecraft.resources.Identifier;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.neoforged.fml.ModList;
import net.neoforged.fml.loading.FMLPaths;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.neoforge.common.NeoForge;
import net.neoforged.neoforge.client.event.*;
public final class Platform {
 static IEventBus bus;
 public record Mod(String name,String version){}
 public static Path gameDir(){return FMLPaths.GAMEDIR.get();}public static Path configDir(){return FMLPaths.CONFIGDIR.get();}
 public static String loader(){return "neoforge";}public static String loaderVersion(){return net.neoforged.fml.ModList.get().getModContainerById("neoforge").orElseThrow().getModInfo().getVersion().toString();}
 public static boolean loaded(String id){return ModList.get().isLoaded(id);}
 public static Mod mod(String id){return ModList.get().getModContainerById(id).map(c->new Mod(c.getModInfo().getDisplayName(),c.getModInfo().getVersion().toString())).orElse(null);}
 public static KeyMapping key(KeyMapping k){bus.addListener((RegisterKeyMappingsEvent e)->e.register(k));return k;}
 public static void onTick(Consumer<Minecraft> c){NeoForge.EVENT_BUS.addListener((ClientTickEvent.Post e)->c.accept(Minecraft.getInstance()));}
 public static void hud(Identifier id,java.util.function.BiConsumer<GuiGraphicsExtractor,DeltaTracker> draw){bus.addListener((RegisterGuiLayersEvent e)->e.registerAboveAll(id,draw::accept));}
 public static java.util.List<ModLibrary.Entry> library(){
  var result=new java.util.ArrayList<ModLibrary.Entry>();
  for(var m:ModList.get().getMods())result.add(new ModLibrary.Entry(m.getModId(),m.getDisplayName(),m.getVersion().toString(),m.getDescription(),
   ()->{String path=m.getLogoFile().orElse("");if(path.isEmpty()||path.startsWith("/")||path.contains(".."))return null;try(var in=m.getOwningFile().getFile().getContents().openFile(path)){return in==null?null:in.readNBytes(2097153);}}));
  return result;
 }
}
