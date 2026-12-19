package dev.unbox.client;

import java.awt.*;
import java.awt.geom.RoundRectangle2D;
import java.awt.image.BufferedImage;
import java.io.*;
import javax.imageio.ImageIO;

/** Cached full-card artwork, shared with Java 8. Preserves the author image's aspect ratio. */
public final class ModLogoRaster {
 public static byte[] cover(byte[] png,int radius)throws IOException {
  BufferedImage source=ImageIO.read(new ByteArrayInputStream(png));
  if(source==null)throw new IOException("Invalid mod logo");
  BufferedImage result=new BufferedImage(256,256,BufferedImage.TYPE_INT_ARGB);
  Graphics2D g=result.createGraphics();
  try{
   g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);
   g.setColor(Color.WHITE);g.fill(new RoundRectangle2D.Float(0,0,256,256,radius*2,radius*2));
   g.setComposite(AlphaComposite.SrcIn);g.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BILINEAR);
   double scale=256.0/Math.min(source.getWidth(),source.getHeight());int w=(int)Math.ceil(source.getWidth()*scale),h=(int)Math.ceil(source.getHeight()*scale);
   g.drawImage(source,(256-w)/2,(256-h)/2,w,h,null);
  }finally{g.dispose();source.flush();}
  ByteArrayOutputStream bytes=new ByteArrayOutputStream();ImageIO.write(result,"PNG",bytes);result.flush();return bytes.toByteArray();
 }
 private ModLogoRaster(){}
}
