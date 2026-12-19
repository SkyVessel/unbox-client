package dev.unbox.client;

import com.mojang.blaze3d.systems.RenderSystem;
import com.mojang.blaze3d.vertex.PoseStack;
import com.terraformersmc.modmenu.gui.ModsScreen;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.renderer.PanoramaRenderer;
import net.minecraft.core.BlockPos;
import net.minecraft.network.chat.TextComponent;
import net.minecraft.resources.ResourceLocation;
import org.lwjgl.glfw.GLFW;

import java.io.IOException;
import java.io.Reader;
import java.io.Writer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;

public final class LegacyMods implements ClientModInitializer {
    private final Properties settings = new Properties();
    private final Path path = FabricLoader.getInstance().getConfigDir().resolve("unbox-hud.properties");

    private String fpsSource, fpsLabel, coordinateLabel;
    private BlockPos lastBlock;

    @Override public void onInitializeClient() {
        if (Files.exists(path)) {
            try (Reader input = Files.newBufferedReader(path)) { settings.load(input); }
            catch (IOException e) { throw new IllegalStateException("Could not load Unbox HUD settings", e); }
        }
        KeyMapping open = KeyBindingHelper.registerKeyBinding(new KeyMapping("Unbox Client Mods", GLFW.GLFW_KEY_RIGHT_SHIFT, "Unbox"));
        ClientTickEvents.END_CLIENT_TICK.register(game -> {
            if (game.screen != null && game.screen.getClass() == TitleScreen.class && !game.isDemo()) {
                game.setScreen(new Home());
            }
            if (open.consumeClick() && game.player != null && game.screen == null) game.setScreen(new Panel(null));
        });
        HudRenderCallback.EVENT.register((pose, delta) -> {
            Minecraft game = Minecraft.getInstance();
            if (game.player == null || game.options.hideGui) return;
            int y = 6;
            if (enabled("FPS")) {
                if (!game.fpsString.equals(fpsSource)) {
                    fpsSource = game.fpsString;
                    fpsLabel = fpsSource.split(" ", 2)[0] + " FPS";
                }
                game.font.drawShadow(pose, fpsLabel, 6, y, 0xffffff);
                y += 11;
            }
            if (enabled("Coordinates")) {
                BlockPos block = game.player.blockPosition();
                if (!block.equals(lastBlock)) {
                    lastBlock = block.immutable();
                    coordinateLabel = block.toShortString();
                }
                game.font.drawShadow(pose, coordinateLabel, 6, y, 0xffffff);
            }
        });
    }

    private boolean enabled(String key) { return !OfficialFeatures.removed(key) && Boolean.parseBoolean(settings.getProperty(key, "true")); }

    private final class Home extends TitleScreen {
        private final PanoramaRenderer panorama = new PanoramaRenderer(CUBE_MAP);
        private final ResourceLocation logo = new ResourceLocation("unbox", "textures/ui/logo.png");

        @Override protected void init() {
            super.init();
            addButton(new Button(width - 86, 6, 80, 20, new TextComponent("Client Mods"),
                button -> minecraft.setScreen(new Panel(this))));
        }

        @Override public void render(PoseStack pose, int x, int y, float delta) {
            panorama.render(delta, 1.0f);
            fillGradient(pose, 0, 0, width, height, 0x30202020, 0x88303030);
            int center = width / 2;
            int header = height / 4;
            minecraft.getTextureManager().bind(logo);
            RenderSystem.enableBlend();
            RenderSystem.defaultBlendFunc();
            RenderSystem.color4f(1f, 1f, 1f, 1f);
            blit(pose, center - 18, header - 18, 0f, 0f, 36, 36, 36, 36);
            drawCenteredString(pose, font, "UNBOX CLIENT", center, header + 22, 0xffffff);
            for (AbstractWidget button : buttons) button.render(pose, x, y, delta);
            font.drawShadow(pose, "Unbox Client  /  Minecraft 1.16.5", 4, height - 11, 0xffffff);
            String copyright = "Copyright Mojang AB. Do not distribute!";
            font.drawShadow(pose, copyright, width - font.width(copyright) - 2, height - 10, 0xffffff);
        }
    }

    private final class Panel extends Screen {
        private final Screen parent;
        Panel(Screen parent) {
            super(new TextComponent("Unbox Client Mods"));
            this.parent = parent;
        }
        @Override public void onClose() { minecraft.setScreen(parent); }
        private void toggle(String key, int x, int y) {
            if (OfficialFeatures.removed(key)) return;
            addButton(new Button(x, y, 100, 36, label(key), button -> {
                settings.setProperty(key, Boolean.toString(!enabled(key)));
                try (Writer out = Files.newBufferedWriter(path)) { settings.store(out, "Unbox HUD"); }
                catch (IOException e) { throw new IllegalStateException("Could not save Unbox HUD settings", e); }
                button.setMessage(label(key));
            }));
        }
        private TextComponent label(String key) { return new TextComponent(key + (enabled(key) ? "  ON" : "  OFF")); }
        @Override protected void init() {
            int left = width / 2 - 104, y = height / 2 - 12;
            toggle("FPS", left, y);
            toggle("Coordinates", left + 108, y);
            addButton(new Button(left, y + 42, 208, 20, new TextComponent("Installed Mods"), button -> minecraft.setScreen(new ModsScreen(this))));
        }
        @Override public void render(PoseStack pose, int x, int y, float delta) {
            fill(pose, width / 2 - 118, height / 2 - 46, width / 2 + 118, height / 2 + 62, 0xbbe6e6e6);
            drawCenteredString(pose, font, title, width / 2, height / 2 - 35, 0x302939);
            super.render(pose, x, y, delta);
        }
        @Override public boolean keyPressed(int key, int scan, int modifiers) {
            if (key == GLFW.GLFW_KEY_RIGHT_SHIFT) { onClose(); return true; }
            return super.keyPressed(key, scan, modifiers);
        }
    }
}
