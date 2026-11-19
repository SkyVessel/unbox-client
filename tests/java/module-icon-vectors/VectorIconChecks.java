import dev.unbox.client.ModuleIconShape;
import java.awt.image.BufferedImage;
import java.io.*;
import java.nio.file.*;
import javax.imageio.ImageIO;
import com.google.gson.*;
public final class VectorIconChecks {
 public static void main(String[] args)throws Exception{
  Path root=Paths.get(args[0]);JsonObject data=new JsonParser().parse(new String(Files.readAllBytes(root.resolve("client-mod/src/main/resources/assets/unbox/ui/module-vectors.json")),"UTF-8")).getAsJsonObject();double worst=0;String worstId="";
  for(String id:data.keySet()){
   BufferedImage actual=ModuleIconShape.render("module-"+id,384),expected=ImageIO.read(root.resolve("client-mod/src/main/resources/assets/unbox/textures/ui/module-"+id+".png").toFile());int union=0,intersection=0;
   for(int y=0;y<384;y++)for(int x=0;x<384;x++){boolean a=(actual.getRGB(x,y)>>>24)>=128,b=(expected.getRGB(x,y)>>>24)>=128;if(a||b)union++;if(a&&b)intersection++;}
   double error=1-intersection/(double)union;if(error>worst){worst=error;worstId=id;}for(int y=0;y<384;y++)for(int x=0;x<384;x++){
    boolean a=(actual.getRGB(x,y)>>>24)>=128,b=(expected.getRGB(x,y)>>>24)>=128;if(a==b)continue;boolean near=false;
    for(int dy=-1;dy<=1;dy++)for(int dx=-1;dx<=1;dx++){int xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=384||yy>=384)continue;if((a&&((expected.getRGB(xx,yy)>>>24)>=128))||(b&&((actual.getRGB(xx,yy)>>>24)>=128)))near=true;}
    if(!near)throw new AssertionError(id+" contour deviates by more than one pixel at "+x+","+y);
   }
  }
  if(ModuleIconShape.resolution(360)<720||ModuleIconShape.resolution(36)<72)throw new AssertionError("Undersampled vectors");
  System.out.println("PASS "+data.size()+" vector silhouettes within one pixel at 384px; worst IoU="+(1-worst)+" ("+worstId+")");
 }
}
