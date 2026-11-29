package dev.unbox.client;
import net.minecraftforge.fml.common.Mod;
import net.minecraftforge.fml.javafmlmod.FMLJavaModLoadingContext;
@Mod("unbox")
public final class ForgeEntrypoint {
    public ForgeEntrypoint() {
        Platform.bus = FMLJavaModLoadingContext.get().getModEventBus();
        UnboxClient.initialize();
    }
}
