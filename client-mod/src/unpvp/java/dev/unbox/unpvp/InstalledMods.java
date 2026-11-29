package dev.unbox.unpvp;

import java.util.*;
import java.io.*;
import java.util.zip.*;
import net.minecraftforge.fml.common.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.settings.KeyBinding;
import net.minecraftforge.fml.client.FMLClientHandler;
import net.minecraftforge.fml.client.IModGuiFactory;

/** Forge metadata supplies the user-added list; Unbox's own embedded modules stay in their existing tabs. */
final class InstalledMods {
 static final Set<String> MANAGED=new HashSet<>(Arrays.asList("minecraft","mcp","FML","Forge","unbox","unpvp","unbox_pvp","unbox_network","unbox_patcher"));
 static List<ModContainer> list(){List<ModContainer> result=new ArrayList<>();for(ModContainer mod:Loader.instance().getModList())if(!MANAGED.contains(mod.getModId())&&!mod.getModId().startsWith("unpvp"))result.add(mod);Collections.sort(result,Comparator.comparing(m->m.getName().toLowerCase(Locale.ROOT)));return result;}
 static List<KeyBinding> keys(ModContainer mod){List<KeyBinding> result=new ArrayList<>();String id=mod.getModId().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]","");for(KeyBinding key:Minecraft.getMinecraft().gameSettings.keyBindings)if(key.getKeyDescription().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]","").contains(id))result.add(key);return result;}
 static GuiScreen settings(ModContainer mod,GuiScreen parent){try{IModGuiFactory factory=FMLClientHandler.instance().getGuiFactoryFor(mod);if(factory!=null&&factory.mainConfigGuiClass()!=null)return factory.mainConfigGuiClass().getConstructor(GuiScreen.class).newInstance(parent);}catch(ReflectiveOperationException|RuntimeException ignored){}return null;}
 static byte[] icon(ModContainer mod)throws IOException{
  String art=System.getProperty("unbox.artwork");
  if(art!=null&&mod.getModId().matches("[A-Za-z0-9_.-]{1,128}")){
   java.nio.file.Path cached=java.nio.file.Paths.get(art,mod.getModId()+".png");
   if(java.nio.file.Files.isRegularFile(cached)&&java.nio.file.Files.size(cached)<=2097152)return java.nio.file.Files.readAllBytes(cached);
  }
  String name=mod.getMetadata().logoFile;if(name==null||name.isEmpty()||name.startsWith("/")||name.contains(".."))return null;
  File source=mod.getSource();if(source==null||!source.isFile())return null;
  try(ZipFile zip=new ZipFile(source)){ZipEntry entry=zip.getEntry(name);if(entry==null||entry.getSize()>2097152)return null;try(InputStream in=zip.getInputStream(entry);ByteArrayOutputStream out=new ByteArrayOutputStream()){byte[] b=new byte[4096];int n;while((n=in.read(b))!=-1){out.write(b,0,n);if(out.size()>2097152)return null;}return out.toByteArray();}}
 }
 private InstalledMods(){}
}
