package dev.unbox.fixture;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.common.event.FMLPreInitializationEvent;
import net.minecraftforge.fml.common.eventhandler.SubscribeEvent;
import net.minecraftforge.fml.client.event.ConfigChangedEvent;
import net.minecraftforge.common.config.*;
import net.minecraft.client.gui.GuiScreen;
import net.minecraftforge.fml.client.config.*;
import net.minecraftforge.fml.client.IModGuiFactory;
import net.minecraft.client.Minecraft;
import java.util.*;
@Mod(modid="unbox_library_fixture",name="Library fixture",version="1",guiFactory="dev.unbox.fixture.LibraryFixture$Factory")
public class LibraryFixture {
 public static Configuration config;
 @Mod.EventHandler public void init(FMLPreInitializationEvent event){config=new Configuration(event.getSuggestedConfigurationFile());config.load();config.get("general","enabled",true).setLanguageKey("Fixture enabled");config.get("general","amount",4).setMinValue(1).setMaxValue(10).setLanguageKey("Fixture amount");config.save();net.minecraftforge.fml.common.FMLCommonHandler.instance().bus().register(this);}
 public static boolean enabled(){return config.get("general","enabled",true).getBoolean();}
 @SubscribeEvent public void changed(ConfigChangedEvent.OnConfigChangedEvent event){if(event.modID.equals("unbox_library_fixture"))config.save();}
 public static class Factory implements IModGuiFactory {
  public void initialize(Minecraft mc){} public Class<? extends GuiScreen> mainConfigGuiClass(){return Settings.class;} public Set<RuntimeOptionCategoryElement> runtimeGuiCategories(){return null;}public RuntimeOptionGuiHandler getHandlerFor(RuntimeOptionCategoryElement e){return null;}
 }
 public static class Settings extends GuiConfig {public Settings(GuiScreen parent){super(parent,new ConfigElement(config.getCategory("general")).getChildElements(),"unbox_library_fixture",false,false,"Fixture settings");}}
}
