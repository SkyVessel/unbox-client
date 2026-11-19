import dev.unbox.client.ModLogoRaster;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.*;
import javax.imageio.ImageIO;
public class ModLogoRasterChecks {
 public static void main(String[] args)throws Exception{
  BufferedImage wide=new BufferedImage(400,200,BufferedImage.TYPE_INT_ARGB);Graphics2D g=wide.createGraphics();g.setColor(Color.RED);g.fillRect(0,0,400,200);g.setColor(Color.BLUE);g.fillRect(100,0,200,200);g.dispose();ByteArrayOutputStream bytes=new ByteArrayOutputStream();ImageIO.write(wide,"PNG",bytes);
  BufferedImage cover=ImageIO.read(new ByteArrayInputStream(ModLogoRaster.cover(bytes.toByteArray(),12)));
  check(cover.getWidth()==256&&cover.getHeight()==256,"Bounded texture");check((cover.getRGB(0,128)>>>24)==255&&(cover.getRGB(255,128)>>>24)==255&&cover.getRGB(8,128)==Color.BLUE.getRGB()&&cover.getRGB(247,128)==Color.BLUE.getRGB(),"Image covers both side edges without padding or stretching");check(cover.getRGB(128,0)==Color.BLUE.getRGB()&&cover.getRGB(128,255)==Color.BLUE.getRGB(),"Artwork extends beneath the full-width switch");check((cover.getRGB(0,0)>>>24)==0&&(cover.getRGB(12,12)>>>24)==255,"Rounded corners mask artwork");System.out.println("PASS full-card original artwork, center crop, bounded texture and rounded corners");
 }
 private static void check(boolean value,String name){if(!value)throw new AssertionError(name);}
}
