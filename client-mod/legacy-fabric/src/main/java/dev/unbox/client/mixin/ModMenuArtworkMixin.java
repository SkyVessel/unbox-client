package dev.unbox.client.mixin;

import com.mojang.blaze3d.platform.NativeImage;
import com.terraformersmc.modmenu.util.mod.ModIconHandler;
import net.fabricmc.loader.api.ModContainer;
import net.minecraft.client.renderer.texture.DynamicTexture;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;
import java.nio.file.*;
import java.util.Map;
import java.io.*;

@Mixin(value=ModIconHandler.class,remap=false)
public abstract class ModMenuArtworkMixin {
    @Shadow private Map<Path, DynamicTexture> modIconCache;
    @Inject(method="createIcon",at=@At("HEAD"),cancellable=true)
    private void unboxOriginalIcon(ModContainer mod,String declared,CallbackInfoReturnable<DynamicTexture> result){
        String folder=System.getProperty("unbox.artwork"),id=mod.getMetadata().getId();
        if(folder==null||!id.matches("[a-z0-9_-]{1,128}"))return;
        Path path=Paths.get(folder,id+".png");
        DynamicTexture existing=modIconCache.get(path);
        if(existing!=null){result.setReturnValue(existing);return;}
        if(Files.isRegularFile(path))try(InputStream input=Files.newInputStream(path)){
            DynamicTexture texture=new DynamicTexture(NativeImage.read(input));
            modIconCache.put(path,texture);
            result.setReturnValue(texture);
        }catch(IOException ignored){}
    }
}
