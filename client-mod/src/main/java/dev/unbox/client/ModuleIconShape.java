package dev.unbox.client;

import java.awt.*;
import java.awt.geom.Path2D;
import java.awt.image.BufferedImage;
import java.io.*;
import java.util.*;
import com.google.gson.*;

/** Normalized outlines compiled from the approved SVG masters. No SVG engine is loaded in-game. */
public final class ModuleIconShape {
    private static final Map<String,Shape> SHAPES=new HashMap<>();
    static {
        try(InputStream in=ModuleIconShape.class.getResourceAsStream("/assets/unbox/ui/module-vectors.json")){
            JsonObject data=new JsonParser().parse(new InputStreamReader(in,"UTF-8")).getAsJsonObject();
            for(Map.Entry<String,JsonElement> e:data.entrySet()){
                Path2D.Double path=new Path2D.Double(Path2D.WIND_NON_ZERO);
                for(JsonElement value:e.getValue().getAsJsonArray()){
                    JsonArray c=value.getAsJsonArray();int type=c.get(0).getAsInt();
                    if(type==0)path.moveTo(c.get(1).getAsDouble(),c.get(2).getAsDouble());
                    else if(type==1)path.lineTo(c.get(1).getAsDouble(),c.get(2).getAsDouble());
                    else if(type==3)path.curveTo(c.get(1).getAsDouble(),c.get(2).getAsDouble(),c.get(3).getAsDouble(),c.get(4).getAsDouble(),c.get(5).getAsDouble(),c.get(6).getAsDouble());
                    else if(type==4)path.closePath();
                }
                SHAPES.put("module-"+e.getKey(),path);
            }
        }catch(Exception e){throw new IllegalStateException("Module vector geometry is missing",e);}
    }
    public static boolean contains(String name){return SHAPES.containsKey(name);}
    public static int resolution(double physicalSize){return Math.max(32,Math.min(1024,(int)Math.ceil(physicalSize*2/32)*32));}
    public static BufferedImage render(String name,int size){
        BufferedImage image=new BufferedImage(size,size,BufferedImage.TYPE_INT_ARGB);Graphics2D g=image.createGraphics();
        try{g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,RenderingHints.VALUE_ANTIALIAS_ON);g.scale(size,size);g.setColor(Color.WHITE);g.fill(SHAPES.get(name));}finally{g.dispose();}
        return image;
    }
    private ModuleIconShape(){}
}
