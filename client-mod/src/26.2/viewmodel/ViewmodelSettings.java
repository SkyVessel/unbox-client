package dev.unbox.viewmodel;

import java.io.IOException;
import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;
import net.minecraft.client.Minecraft;

public final class ViewmodelSettings {
    private static final Properties values = load();

    private static Properties load() {
        Path file = Minecraft.getInstance().gameDirectory.toPath().resolve("config/unbox-viewmodel.properties");
        Properties result = new Properties();
        try {
            Files.createDirectories(file.getParent());
            if (Files.notExists(file)) {
                try (var template = ViewmodelSettings.class.getResourceAsStream("/viewmodel-defaults.properties")) {
                    Files.copy(template, file);
                }
            }
            try (Reader reader = Files.newBufferedReader(file)) { result.load(reader); }
        } catch (IOException | IllegalArgumentException e) {
            System.getLogger("Unbox Viewmodel").log(System.Logger.Level.WARNING, "Unable to read " + file, e);
        }
        return result;
    }

    public static boolean flag(String key, boolean fallback) {
        return Boolean.parseBoolean(values.getProperty(key, Boolean.toString(fallback)));
    }

    public static int number(String key, int fallback, int min, int max) {
        try { return Math.clamp(Integer.parseInt(values.getProperty(key, Integer.toString(fallback)).trim()), min, max); }
        catch (NumberFormatException e) { return fallback; }
    }
}
