package dev.unbox.capes;

import com.google.gson.JsonObject;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.player.ProfileKeyPair;
import org.lwjgl.util.tinyfd.TinyFileDialogs;

import javax.imageio.ImageIO;
import java.io.*;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.TimeUnit;

public final class CapeUpload {
    private static boolean busy;
    private static void message(String text) {
        var mc=Minecraft.getInstance();
        mc.execute(()->{if(mc.player!=null)mc.player.sendSystemMessage(Component.literal("[Unbox Capes] "+text));});
    }
    public static void command(String cmd) {
        boolean remove=cmd.equals("unboxcape remove");
        if(!remove && !cmd.equals("unboxcape wear")){message("Use /unboxcape wear or /unboxcape remove.");return;}
        if(busy){message("A cape update is in progress.");return;}
        var mc=Minecraft.getInstance();
        String selected=remove?null:TinyFileDialogs.tinyfd_openFileDialog("Wear a cape PNG", "", (org.lwjgl.PointerBuffer)null, "Cape PNG", false);
        if(!remove && selected==null)return;
        UUID uuid=mc.getUser().getProfileId();
        var keys=mc.getProfileKeyPairManager().prepareKeyPair();
        busy=true;
        Thread.startVirtualThread(()->{
            try{
                byte[] pixels=remove?new byte[0]:read(Path.of(selected));
                var pair=keys.get(15,TimeUnit.SECONDS).orElseThrow(()->new IOException("Sign in with a Minecraft account to sync your cape."));
                upload(uuid,pixels,pair);
                mc.execute(()->CapeTextures.invalidate(uuid));
                message(remove?"Cape removed.":"Cape equipped. Other Unbox Capes users will see it shortly.");
            }catch(Exception ex){message(ex instanceof IOException?ex.getMessage():"Cape update failed. Check your connection and Minecraft sign-in.");}
            finally{mc.execute(()->busy=false);}
        });
    }
    static byte[] read(Path file) throws IOException {
        byte[] bytes;
        try(var in=Files.newInputStream(file)){bytes=in.readNBytes(2_000_001);}
        if(bytes.length<33||bytes.length>2_000_000)throw new IOException("Choose a cape PNG under 2 MB.");
        var h=ByteBuffer.wrap(bytes);
        if(h.getLong()!=0x89504e470d0a1a0aL||h.getInt()!=13||h.getInt()!=0x49484452)throw new IOException("Choose a PNG file.");
        int w=h.getInt(),height=h.getInt();
        if(!(w==64||w==128||w==256||w==512)||height!=w/2)throw new IOException("Expected a 2:1 cape atlas, 64 to 512 pixels wide.");
        var img=ImageIO.read(new ByteArrayInputStream(bytes));
        if(img==null||img.getWidth()!=w||img.getHeight()!=height)throw new IOException("Invalid PNG.");
        byte[] data=new byte[w*height*4];
        for(int y=0;y<height;y++)for(int x=0;x<w;x++){
            int c=img.getRGB(x,y),i=(y*w+x)*4;
            data[i]=(byte)(c>>16);data[i+1]=(byte)(c>>8);data[i+2]=(byte)c;data[i+3]=(byte)(c>>>24);
        }
        return data;
    }
    private static void upload(UUID uuid,byte[] pixels,ProfileKeyPair pair) throws Exception {
        String id=uuid.toString().replace("-",""),ts=String.valueOf(System.currentTimeMillis());
        String digest=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pixels));
        var signer=Signature.getInstance("SHA256withRSA");signer.initSign(pair.privateKey());
        signer.update(String.join("\n","Unbox friends certificate proof v1","Unbox Cape Studio equip v1",digest,ts,id).getBytes(StandardCharsets.UTF_8));
        var cert=pair.publicKey().data();var b64=Base64.getEncoder();
        var proof=new JsonObject();proof.addProperty("version",1);proof.addProperty("expiresAt",cert.expiresAt().toString());
        proof.addProperty("publicKey",b64.encodeToString(cert.key().getEncoded()));
        proof.addProperty("certificateSignature",b64.encodeToString(cert.keySignature()));proof.addProperty("signature",b64.encodeToString(signer.sign()));
        var req=HttpRequest.newBuilder(CapeTextures.endpoint(uuid)).timeout(Duration.ofSeconds(15))
            .header("X-Cape-Proof",proof.toString()).header("X-Cape-Time",ts).header("X-Cape-Digest",digest)
            .PUT(HttpRequest.BodyPublishers.ofByteArray(pixels)).build();
        int code=CapeTextures.HTTP.send(req,HttpResponse.BodyHandlers.discarding()).statusCode();
        if(code!=204)throw new IOException(switch(code){
            case 401->"Minecraft identity verification failed. Check your clock and sign in again.";
            case 409->"A newer change was already saved.";
            case 429->"Too many cape updates. Try again in one minute.";
            default->"Cape service returned HTTP "+code+".";
        });
    }
}
