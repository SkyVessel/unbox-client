package dev.unbox.client;
import java.nio.file.Path;
import java.util.function.*;
import net.minecraft.client.*;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraftforge.fml.ModList;
import net.minecraftforge.fml.loading.FMLPaths;
import net.minecraftforge.eventbus.api.IEventBus;
import net.minecraftforge.common.MinecraftForge;
import net.minecraftforge.client.event.*;
import net.minecraftforge.event.TickEvent;
public final class Platform {
 static IEventBus bus;
 public record Mod(String name,String version){}
 public static Path gameDir(){return FMLPaths.GAMEDIR.get();}
 public static Path configDir(){return FMLPaths.CONFIGDIR.get();}
 public static String loader(){return "neoforge";}
 public static String loaderVersion(){return net.minecraft.SharedConstants.getCurrentVersion().getName()+"-"+ModList.get().getModContainerById("forge").orElseThrow().getModInfo().getVersion().toString();}
 public static boolean loaded(String id){return ModList.get().isLoaded(id);}
 public static Mod mod(String id){return ModList.get().getModContainerById(id).map(c->new Mod(c.getModInfo().getDisplayName(),c.getModInfo().getVersion().toString())).orElse(null);}
 public static KeyMapping key(KeyMapping k){bus.addListener((RegisterKeyMappingsEvent e)->e.register(k));return k;}
 public static void onTick(Consumer<Minecraft> c){MinecraftForge.EVENT_BUS.addListener((TickEvent.ClientTickEvent e)->{if(e.phase==TickEvent.Phase.END)c.accept(Minecraft.getInstance());});}
 public static void hud(ResourceLocation id,BiConsumer<GuiGraphics,Float> draw){MinecraftForge.EVENT_BUS.addListener((RenderGuiEvent.Post e)->draw.accept(e.getGuiGraphics(),e.getPartialTick()));}
 public static java.util.List<ModLibrary.Entry> library(){
  var entries=new java.util.ArrayList<ModLibrary.Entry>();
  for(var mod:ModList.get().getMods())entries.add(new ModLibrary.Entry(mod.getModId(),mod.getDisplayName(),mod.getVersion().toString(),mod.getDescription(),
    ()->ModLibrary.readIcon(mod.getLogoFile().filter(p->!p.startsWith("/")&&!p.contains("..")).map(p->mod.getOwningFile().getFile().findResource(p)).orElse(null))));
  return entries;
 }
}
