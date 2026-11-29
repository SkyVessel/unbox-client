import net.minecraft.client.server.LanServerDetection;
import java.net.Socket;
import java.util.Arrays;
public class PartyLanDiscoveryProbe {
    public static void main(String[] args) throws Exception {
        var servers = new LanServerDetection.LanServerList();
        var detector = new LanServerDetection.LanServerDetector(servers);
        detector.setDaemon(true);
        detector.start();
        try {
            long until = System.nanoTime() + 12_000_000_000L;
            while (System.nanoTime() < until) {
                var list = servers.takeDirtyServers();
                if (list != null) for (var server : list) {
                    if (!server.getMotd().equals("Unbox Party")) continue;
                    var addr = server.getAddress().split(":");
                    if (!addr[0].equals("127.0.0.1")) throw new AssertionError(server.getAddress());
                    try(var s = new Socket(addr[0], Integer.parseInt(addr[1]))) {
                        s.setSoTimeout(6000);
                        byte[] data = "vanilla multiplayer probe".getBytes();
                        s.getOutputStream().write(data);
                        if (!Arrays.equals(data,s.getInputStream().readNBytes(data.length))) throw new AssertionError();
                    }
                    System.out.println("Minecraft 26.3 LAN detector discovered the Party world and connected.");
                    return;
                }
                Thread.sleep(100);
            }
            throw new AssertionError("Vanilla LAN detector received no Party world");
        } finally {detector.interrupt();}
    }
}
