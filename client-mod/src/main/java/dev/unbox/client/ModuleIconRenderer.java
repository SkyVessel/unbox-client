package dev.unbox.client;

import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.Identifier;
import java.util.*;

/** Scale-aware vector masks, reused between frames; bounded GPU storage and filtered edges. */
final class ModuleIconRenderer {
    private static final LinkedHashMap<String,Entry> CACHE=new LinkedHashMap<>(64,.75f,true);
    private static long bytes;
    private record Entry(Identifier id,int size) {}
    private static final class MaskTexture extends DynamicTexture {
        MaskTexture(NativeImage image){super(()->"Unbox module vector",image);
            sampler=com.mojang.blaze3d.systems.RenderSystem.getSamplerCache().getSampler(
                com.mojang.blaze3d.textures.AddressMode.CLAMP_TO_EDGE,com.mojang.blaze3d.textures.AddressMode.CLAMP_TO_EDGE,
                com.mojang.blaze3d.textures.FilterMode.LINEAR,com.mojang.blaze3d.textures.FilterMode.LINEAR,false);
        }
    }
    static boolean draw(GuiGraphicsExtractor g,String name,int x,int y,int size,int color){
        if(!ModuleIconShape.contains(name))return false;
        var mc=Minecraft.getInstance();double scale=mc.getWindow().getGuiScale()*Math.hypot(g.pose().m00(),g.pose().m01());
        int resolution=ModuleIconShape.resolution(size*scale);String key=name+"/"+resolution;Entry entry=CACHE.get(key);
        if(entry==null){
            var image=ModuleIconShape.render(name,resolution);NativeImage pixels=new NativeImage(resolution,resolution,false);
            for(int row=0;row<resolution;row++)for(int col=0;col<resolution;col++)pixels.setPixel(col,row,image.getRGB(col,row)|0x00ffffff);
            Identifier id=Identifier.fromNamespaceAndPath("unbox","module_vectors/"+key);mc.getTextureManager().register(id,new MaskTexture(pixels));entry=new Entry(id,resolution);CACHE.put(key,entry);bytes+=(long)resolution*resolution*4;
            while(bytes>24L*1024*1024&&CACHE.size()>1){var it=CACHE.values().iterator();Entry old=it.next();mc.getTextureManager().release(old.id);bytes-=(long)old.size*old.size*4;it.remove();}
        }
        g.blit(net.minecraft.client.renderer.RenderPipelines.GUI_TEXTURED,entry.id,x,y,0f,0f,size,size,resolution,resolution,resolution,resolution,color);return true;
    }
}
