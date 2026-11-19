package dev.unbox.unpvp;
import com.google.gson.*;
import net.minecraft.client.gui.*;
import net.minecraft.client.Minecraft;
import java.util.*;
/** Classic compact friends rail, using the existing authenticated bridge. */
final class SocialPanel {
 private final HomeScreen screen;boolean worlds;private int page,x,y;private String signature="";private List<JsonObject> rows=new ArrayList<>();private long checked;
 SocialPanel(HomeScreen s){screen=s;}
 void build(boolean ignored){x=screen.logicalWidth-246;y=Math.max(90,screen.logicalHeight/2-106);rows.clear();for(JsonObject f:SocialBridge.rows("friends"))if(SocialBridge.text(f,"accepted").equals("1"))rows.add(f);page=Math.min(page,Math.max(0,(rows.size()-1)/5));
  screen.button(x+74,y-31,74,25,"Worlds",()->screen.navigate(new MultiplayerScreen(screen)));
  screen.button(x+152,y-31,64,25,"Friends +",()->screen.navigate(new FriendsScreen(screen)));
  for(int i=page*5;i<Math.min(rows.size(),page*5+5);i++){final JsonObject f=rows.get(i);screen.button(x+167,y+(i-page*5)*40,47,27,"Invite",()->SocialBridge.invite(SocialBridge.text(f,"id"))).active=SocialBridge.connected()&&SocialBridge.flag(f,"online")&&Minecraft.getMinecraft().getIntegratedServer()!=null;}
  if(rows.size()>5){screen.button(x+161,y+203,23,18,"<",()->{page=Math.max(0,page-1);screen.rebuild();});screen.button(x+193,y+203,23,18,">",()->{page=Math.min((rows.size()-1)/5,page+1);screen.rebuild();});}
  if(SocialBridge.hosting())screen.button(x,y+255,130,22,"Stop sharing",SocialBridge::stopSharing);if(SocialBridge.relayFailed())screen.button(x+133,y+255,83,22,"Retry relay",SocialBridge::retryRelay);signature=signature();
 }
 private String signature(){return SocialBridge.rows("friends").toString()+SocialBridge.connected()+SocialBridge.hosting()+SocialBridge.relayFailed()+(Minecraft.getMinecraft().getIntegratedServer()!=null);}
 void tick(){long now=System.currentTimeMillis();if(now-checked<500)return;checked=now;if(!signature().equals(signature)&&!screen.textFocused())screen.rebuild();}
 static String clip(String s,int max){return s.length()>max?s.substring(0,max-1)+"…":s;}
 static void row(JsonObject f,int x,int y){Face.draw(f,x,y,24);if(SocialBridge.text(f,"kind").equals("microsoft"))BadgeTextures.icon(f.has("logo")&&f.get("logo").isJsonObject()?NameBadges.bundled(f.getAsJsonObject("logo")):"badge",x+34,y,12);else Painter.text("N",x+36,y+1,Painter.MUTED);Painter.text(clip(SocialBridge.text(f,"name"),17),x+50,y+1,Painter.TEXT);Painter.text(clip(!SocialBridge.text(f,"accepted").equals("1")?(SocialBridge.text(f,"direction").equals("incoming")?"Friend request":"Request sent"):SocialBridge.flag(f,"online")?SocialBridge.text(f,"state"):"Offline",24),x+34,y+16,Painter.MUTED);Painter.round(x+20,y+20,5,5,2,SocialBridge.flag(f,"online")?0xff65c58b:0xff7f858f);}
 void draw(){Painter.text("FRIENDS",x,y-25,Painter.TEXT);if(rows.isEmpty())Painter.text(SocialBridge.connected()?"Add friends with Friends +":"Friends offline",x,y+10,Painter.MUTED);for(int i=page*5;i<Math.min(rows.size(),page*5+5);i++)row(rows.get(i),x,y+(i-page*5)*40);if(rows.size()>5)Painter.text((page+1)+" / "+((rows.size()+4)/5),x,y+208,Painter.MUTED);Painter.text(clip(SocialBridge.message,36),x,y+288,Painter.MUTED);}
 static final class Face {
  private static final Map<String,net.minecraft.util.ResourceLocation> textures=new LinkedHashMap<>();
  static void draw(JsonObject row,int x,int y,int size){String data=SocialBridge.text(row,"face");try{if(!data.startsWith("data:image/png;base64,")||data.length()>6000)throw new IllegalArgumentException();net.minecraft.util.ResourceLocation t=textures.get(data);Minecraft mc=Minecraft.getMinecraft();if(t==null){byte[] bytes=Base64.getDecoder().decode(data.substring(22));if(bytes.length<24||java.nio.ByteBuffer.wrap(bytes).getInt(16)!=8||java.nio.ByteBuffer.wrap(bytes).getInt(20)!=8)throw new IllegalArgumentException();java.awt.image.BufferedImage image=javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(bytes));if(image==null||image.getWidth()!=8||image.getHeight()!=8)throw new IllegalArgumentException();if(textures.size()>=128){Iterator<net.minecraft.util.ResourceLocation> it=textures.values().iterator();mc.getTextureManager().deleteTexture(it.next());it.remove();}t=mc.getTextureManager().getDynamicTextureLocation("unbox-friend",new net.minecraft.client.renderer.texture.DynamicTexture(image));textures.put(data,t);}org.lwjgl.opengl.GL11.glEnable(org.lwjgl.opengl.GL11.GL_TEXTURE_2D);org.lwjgl.opengl.GL11.glColor4f(1,1,1,Painter.opacity);mc.getTextureManager().bindTexture(t);net.minecraft.client.renderer.GlStateManager.color(1,1,1,1);Gui.drawModalRectWithCustomSizedTexture(x,y,0,0,size,size,size,size);}catch(Exception e){Painter.icon("logo",x,y,size,SolidTheme.muted());}}
 }
}
