package dev.unbox.capes;
import java.util.UUID;
import java.awt.image.BufferedImage;
import net.minecraft.client.Minecraft;
import net.minecraft.client.entity.AbstractClientPlayer;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.util.ResourceLocation;
public final class LegacyCape implements CapeCache.Renderer<ResourceLocation>{
 private static final LegacyCape INSTANCE=new LegacyCape();
 public static ResourceLocation display(ResourceLocation original,AbstractClientPlayer player){
  ResourceLocation cape=CapeCache.get(player.getUniqueID(),INSTANCE);return cape==null?original:cape;
 }
 public ResourceLocation upload(UUID who,byte[] p){
  int w=(int)Math.sqrt(p.length/2);BufferedImage image=new BufferedImage(w,w/2,BufferedImage.TYPE_INT_ARGB);
  for(int i=0;i<p.length;i+=4){int n=i/4;image.setRGB(n%w,n/w,((p[i+3]&255)<<24)|((p[i]&255)<<16)|((p[i+1]&255)<<8)|(p[i+2]&255));}
  ResourceLocation id=new ResourceLocation("unbox_capes","player/"+who);Minecraft.getMinecraft().getTextureManager().loadTexture(id,new DynamicTexture(image));return id;
 }
 public void release(ResourceLocation t){Minecraft.getMinecraft().getTextureManager().deleteTexture(t);}
}
