package dev.unbox.client;

import java.nio.file.*;
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.resources.Identifier;
import net.minecraft.client.renderer.texture.DynamicTexture;
import com.mojang.blaze3d.platform.NativeImage;

/** Installed metadata is local. Icons are decoded once, bounded, and never fetched over the network. */
public final class ModLibrary {
 public interface IconSource {byte[] read() throws java.io.IOException;}
 public record Entry(String id,String name,String version,String description,IconSource icon) {
  public Entry {
   IconSource fromLoader=icon;
   icon=()->{
    String folder=System.getProperty("unbox.artwork");
    if(folder!=null&&id.matches("[A-Za-z0-9_.-]{1,128}")){
     Path cached=java.nio.file.Paths.get(folder,id+".png");
     if(Files.isRegularFile(cached)&&Files.size(cached)<=2097152)return Files.readAllBytes(cached);
    }
    return fromLoader.read();
   };
  }
 }
 public static byte[] readIcon(Path path) throws java.io.IOException {if(path==null)return null;try(var in=Files.newInputStream(path)){return in.readNBytes(2097153);}}
 private record Image(Identifier texture,int width,int height) {}
 private static List<Entry> entries;
 private static final Map<String,Image> images=new LinkedHashMap<>(32,.75f,true);
 private static final Set<String> missing=new HashSet<>();
 private static final Map<String,String> IDS=Map.ofEntries(
  Map.entry("inventory","inventoryprofilesnext"),Map.entry("items","itemphysiclite"),Map.entry("dynamiclight","wick"),
  Map.entry("shulker","easyshulkerboxes"),Map.entry("bookshelf","chiseledbookshelfvisualizer"),Map.entry("resources","resourcify"),
  Map.entry("spatial","spatial-gui"),Map.entry("building","effortlessbuilding"),Map.entry("variants","colourscroller"),Map.entry("effectbars","status-effect-bars"));
 public static List<Entry> all(){if(entries==null){var list=new ArrayList<>(Platform.library());
  try(var paths=Files.list(Platform.gameDir().resolve("mods"))){for(Path jar:paths.filter(p->p.getFileName().toString().endsWith(".jar.disabled")).toList())try(var zip=new java.util.zip.ZipFile(jar.toFile())){
   byte[] metadata=zipBytes(zip,"fabric.mod.json",262144);if(metadata==null)continue;var o=com.google.gson.JsonParser.parseString(new String(metadata,java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();String id=o.get("id").getAsString();if(!id.matches("[a-z0-9_-]+")||list.stream().anyMatch(e->e.id.equals(id)))continue;
   String icon=o.has("icon")&&o.get("icon").isJsonPrimitive()?o.get("icon").getAsString():"";
   list.add(new Entry(id,o.has("name")?o.get("name").getAsString():id,o.has("version")?o.get("version").getAsString():"",o.has("description")?o.get("description").getAsString():"",()->{try(var archive=new java.util.zip.ZipFile(jar.toFile())){return zipBytes(archive,icon,2097152);}}));
  }catch(Exception ignored){}}catch(java.io.IOException ignored){}entries=List.copyOf(list);}return entries;}
 private static byte[] zipBytes(java.util.zip.ZipFile zip,String path,int limit)throws java.io.IOException{if(path.startsWith("/")||path.contains(".."))return null;var entry=zip.getEntry(path);if(entry==null||entry.getSize()>limit)return null;try(var in=zip.getInputStream(entry)){byte[] data=in.readNBytes(limit+1);return data.length>limit?null:data;}}
 public static Entry find(String id){String actual=IDS.getOrDefault(id,id);return all().stream().filter(e->e.id.equals(actual)||e.id.equals(actual.replace('-','_'))||e.id.equals(actual.replace("chiseledbookshelfvisualizer","chiseled-bookshelf-visualizer"))||actual.equals("chiseledbookshelfvisualizer")&&e.id.equals("visualizerbookshelf")).findFirst().orElse(null);}
 public static List<Entry> additional(){
  Set<String> represented=new HashSet<>(List.of("minecraft","java","fabricloader","fabric-api","forge","neoforge","unbox","unpvp"));
  for(var m:ModOptions.MODS){var entry=find(m.id());if(entry!=null)represented.add(entry.id);}
  for(var m:PvpModules.entries())represented.add(m.id());
  return all().stream().filter(e->!represented.contains(e.id)&&!e.id.startsWith("fabric-")).sorted(Comparator.comparing(e->e.name.toLowerCase(Locale.ROOT))).toList();
 }
 public static List<KeyMapping> keys(String id){String actual=IDS.getOrDefault(id,id);String normalized=actual.replaceAll("[^a-z0-9]","");return Arrays.stream(Minecraft.getInstance().options.keyMappings).filter(k->k.getName().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]","").contains(normalized)).toList();}
 public static boolean draw(GuiGraphicsExtractor g,String id,int x,int y,int size){
  Image image=image(id,-1);if(image==null)return false;
  int w=image.width>=image.height?size:Math.max(1,size*image.width/image.height),h=image.height>=image.width?size:Math.max(1,size*image.height/image.width);
  blit(g,image,x+(size-w)/2,y+(size-h)/2,w,h);return true;
 }
 public static boolean cover(GuiGraphicsExtractor g,String id,int x,int y,int size,int radius){
  Image image=image(id,Math.max(0,Math.min(128,Math.round(radius*256f/size))));if(image==null)return false;blit(g,image,x,y,size,size);return true;
 }
 private static void blit(GuiGraphicsExtractor g,Image image,int x,int y,int w,int h){g.blit(net.minecraft.client.renderer.RenderPipelines.GUI_TEXTURED,image.texture,x,y,0f,0f,w,h,image.width,image.height,image.width,image.height,0xffffffff);}
 private static Image image(String id,int coverRadius){
  Entry entry=find(id);if(entry==null||missing.contains(entry.id))return null;
  String cacheKey=entry.id+(coverRadius<0?"":"/cover-"+coverRadius);Image image=images.get(cacheKey);if(image!=null)return image;
  try{
   byte[] bytes=entry.icon.read();if(bytes==null)try(var bundled=ModLibrary.class.getResourceAsStream("/assets/unbox/textures/mod-logos/"+entry.id+".png")){if(bundled!=null)bytes=bundled.readNBytes(2097153);}if(bytes==null||bytes.length<24||bytes.length>2097152)throw new IllegalArgumentException("Icon size");
   var header=java.nio.ByteBuffer.wrap(bytes);if(header.getLong()!=0x89504e470d0a1a0aL)throw new IllegalArgumentException("PNG required");
   int w=header.getInt(16),h=header.getInt(20);if(w<1||h<1||w>2048||h>2048)throw new IllegalArgumentException("Icon dimensions");
   if(coverRadius>=0){bytes=ModLogoRaster.cover(bytes,coverRadius);w=h=256;}
   NativeImage pixels=NativeImage.read(new java.io.ByteArrayInputStream(bytes));if(Math.max(w,h)>256){int tw=Math.max(1,w*256/Math.max(w,h)),th=Math.max(1,h*256/Math.max(w,h));NativeImage scaled=new NativeImage(pixels.format(),tw,th,false);try{pixels.resizeSubRectTo(0,0,w,h,scaled);}catch(RuntimeException e){scaled.close();throw e;}finally{pixels.close();}pixels=scaled;w=tw;h=th;}Identifier texture=Identifier.fromNamespaceAndPath("unbox","mod-logo/"+cacheKey);
   Minecraft.getInstance().getTextureManager().register(texture,new ModuleIconRenderer.IconTexture(pixels));
   image=new Image(texture,w,h);images.put(cacheKey,image);
   if(images.size()>64){String oldest=images.keySet().iterator().next();Minecraft.getInstance().getTextureManager().release(images.remove(oldest).texture);}
   return image;
  }catch(Exception e){missing.add(entry.id);return null;}
 }
 /** Unknown mods opt in through their loader's config-screen contract; no speculative file editing. */
 public static Screen settings(String id,Screen parent){
  try{
   if(Platform.loader().equals("fabric")){
    Class<?> api=Class.forName("com.terraformersmc.modmenu.ModMenu");
    return (Screen)api.getMethod("getConfigScreen",String.class,Screen.class).invoke(null,id,parent);
   }
   Class<?> list=Class.forName("net.neoforged.fml.ModList"),factory=Class.forName("net.neoforged.neoforge.client.gui.IConfigScreenFactory");
   Object mods=list.getMethod("get").invoke(null),container=((Optional<?>)list.getMethod("getModContainerById",String.class).invoke(mods,id)).orElse(null);
   if(container==null)return null;Optional<?> extension=(Optional<?>)container.getClass().getMethod("getCustomExtension",Class.class).invoke(container,factory);
   if(extension.isEmpty())return null;
   for(var m:factory.getMethods())if(m.getName().equals("createScreen")&&m.getParameterCount()==2)return (Screen)m.invoke(extension.get(),container,parent);
  }catch(ReflectiveOperationException|LinkageError ignored){}return null;
 }
 private ModLibrary(){}
}
