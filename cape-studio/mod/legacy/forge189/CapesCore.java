package dev.unbox.capes.bootstrap;
import java.util.Map;
import net.minecraftforge.fml.relauncher.IFMLLoadingPlugin;
@IFMLLoadingPlugin.SortingIndex(1002)
@IFMLLoadingPlugin.MCVersion("1.8.9")
@IFMLLoadingPlugin.TransformerExclusions({"dev.unbox.capes.bootstrap."})
public final class CapesCore implements IFMLLoadingPlugin{
 public String[] getASMTransformerClass(){return new String[]{"dev.unbox.capes.bootstrap.CapesTransformer"};}
 public String getModContainerClass(){return null;} public String getSetupClass(){return null;}
 public void injectData(Map<String,Object> data){} public String getAccessTransformerClass(){return null;}
}
