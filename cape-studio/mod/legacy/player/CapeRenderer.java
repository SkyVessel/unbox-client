package dev.unbox.capes;
import com.mojang.blaze3d.platform.NativeImage;
import java.util.UUID;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.ResourceLocation;
public final class CapeRenderer implements CapeCache.Renderer<ResourceLocation>{
 private static final CapeRenderer INSTANCE=new CapeRenderer();
 public static ResourceLocation get(AbstractClientPlayer player){return CapeCache.get(player.getUUID(),INSTANCE);}
 public ResourceLocation upload(UUID who,byte[] p){
  int w=(int)Math.sqrt(p.length/2);NativeImage image=new NativeImage(w,w/2,false);
  for(int i=0;i<p.length;i+=4){int n=i/4;image.setPixelRGBA(n%w,n/w,(p[i]&255)|(p[i+1]&255)<<8|(p[i+2]&255)<<16|(p[i+3]&255)<<24);}
  ResourceLocation id=new ResourceLocation("unbox_capes","player/"+who);Minecraft.getInstance().getTextureManager().register(id,new DynamicTexture(image));return id;
 }
 public void release(ResourceLocation t){Minecraft.getInstance().getTextureManager().release(t);}
}
