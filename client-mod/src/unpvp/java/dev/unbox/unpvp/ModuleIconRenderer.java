package dev.unbox.unpvp;

import dev.unbox.client.ModuleIconShape;
import java.util.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.ScaledResolution;

/** Uses the same normalized outlines and scale buckets as modern clients. */
final class ModuleIconRenderer {
    private static final LinkedHashMap<String,SolidTexture> CACHE=new LinkedHashMap<>(64,.75f,true);
    private static long bytes;
    static boolean draw(String name,float x,float y,float size,int color){
        if(!ModuleIconShape.contains(name))return false;
        int resolution=ModuleIconShape.resolution(size*new ScaledResolution(Minecraft.getMinecraft()).getScaleFactor()*Painter.scale);
        String key=name+"/"+resolution;SolidTexture texture=CACHE.get(key);
        if(texture==null){texture=new SolidTexture(ModuleIconShape.render(name,resolution));CACHE.put(key,texture);bytes+=(long)resolution*resolution*4;
            while(bytes>24L*1024*1024&&CACHE.size()>1){Iterator<SolidTexture> i=CACHE.values().iterator();SolidTexture old=i.next();bytes-=(long)old.width*old.height*4;old.close();i.remove();}}
        texture.draw(x,y,size,size,color);return true;
    }
}
