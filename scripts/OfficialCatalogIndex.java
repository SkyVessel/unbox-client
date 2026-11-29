import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Path;
import java.util.List;

/** Read each shipped engine's own catalogue without loading Minecraft. */
class OfficialCatalogIndex {
    public static void main(String[] engines) throws Exception {
        for (String path : engines) {
            var jar = Path.of(path);
            try (var loader = new URLClassLoader(new URL[]{jar.toUri().toURL()}, ClassLoader.getPlatformClassLoader())) {
                var options = loader.loadClass("dev.unbox.client.ModOptions");
                System.out.print(jar.getFileName());
                for (Object module : (List<?>)options.getField("MODS").get(null)) {
                    var type = module.getClass();
                    System.out.print("\t" + type.getMethod("id").invoke(module) + "=" + type.getMethod("title").invoke(module));
                }
                System.out.println();
            }
        }
    }
}
