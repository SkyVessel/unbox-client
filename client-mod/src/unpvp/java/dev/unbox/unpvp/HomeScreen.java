package dev.unbox.unpvp;
import net.minecraft.client.gui.*;
import net.minecraft.client.renderer.*;
import net.minecraft.client.model.ModelPlayer;
import net.minecraft.util.ResourceLocation;
import org.lwjgl.opengl.GL11;

/** Current title / quick-menu design, adapted to native Forge 1.8.9. */
class HomeScreen extends SolidScreen {
    private static ModelPlayer model,slimModel;
    final SocialPanel social=new SocialPanel(this);
    final boolean inWorld;int centerX,logoY,skinX,skinY;private float rotation,lastX;private boolean rotating;
    HomeScreen(boolean inWorld){this(inWorld,null);}
    HomeScreen(boolean inWorld,GuiScreen parent){super(inWorld?"quick":"title",parent);this.inWorld=inWorld;}
    @Override boolean classic(){return true;}
    @Override void classicLayout(){
        net.minecraft.client.gui.ScaledResolution r=new net.minecraft.client.gui.ScaledResolution(mc);int auto=1;while(mc.displayWidth/(auto+1)>=320&&mc.displayHeight/(auto+1)>=240)auto++;
        float density=(float)Math.sqrt(Math.min(1,r.getScaleFactor()/(double)auto));
        scale=page.equals("title")?Math.min(width/1440f,height/810f)*density:.85f*Math.min(width/960f,height/540f)*density;
        logicalWidth=Math.round(width/scale);logicalHeight=Math.round(height/scale);centerX=logicalWidth/2;logoY=logicalHeight/2-145;
        if(page.equals("title")){centerX=766+(logicalWidth-1440)/2;logoY=170+(logicalHeight-810)/2;}
        else{centerX=Math.min(centerX,logicalWidth-410);skinX=Math.max(35,centerX-340);skinY=logicalHeight/2-134;}
    }
    private Button action(int x,int y,int w,int h,String label,String icon,Runnable run,boolean frame){Button b=button(x,y,w,h,label,run);b.icon=icon;b.homeStyle=true;b.framed=frame;return b;}
    @Override void build(){
        boolean title=page.equals("title");
        if(title){
            action(26,32,82,42,"Friends","",()->navigate(new FriendsScreen(this)),true);
            action(centerX-190,logoY+144,380,85,"SINGLEPLAYER","",()->navigate(new GuiSelectWorld(this)),true);
            action(centerX-190,logoY+233,380,85,"MULTIPLAYER","",()->navigate(new MultiplayerScreen(this)),true);
            action(logicalWidth-74,28,48,46,"Quit game","close",()->mc.shutdown(),true);
            action(centerX-190,logoY+334,124,78,"Game settings","settings",()->navigate(new GuiOptions(this,mc.gameSettings)),true);
            action(centerX-62,logoY+334,124,78,"Skins","armor",()->navigate(new SkinsScreen(this)),true);
            action(centerX+66,logoY+334,124,78,"Client Mods","mods",()->navigate(new ModsScreen(this)),true);
        }else{
            action(centerX-80,logoY+132,160,38,"MODS","",()->navigate(new ModsScreen(this)),false);
            action(centerX-128,logoY+132,40,38,"Edit HUD","move",()->{ModsScreen s=new ModsScreen(this);navigate(s);s.editHud();},false).active=mc.theWorld!=null;
            action(centerX+88,logoY+132,40,38,"Game settings","settings",()->navigate(new GuiOptions(this,mc.gameSettings)),false);
            action(skinX+28,skinY+246,124,30,"Change skin","",()->navigate(new SkinsScreen(this)),false);
            action(logicalWidth-45,15,30,28,"Return to game","close",this::close,false);social.build(false);
        }
        action(18,logicalHeight-45,90,24,"Feedback","",()->navigate(new FeedbackScreen(this)),false);
    }
    @Override boolean blurred(){return !page.equals("title");}
    @Override boolean hudVisible(){return !page.equals("title")&&mc.theWorld!=null;}
    @Override public void updateScreen(){super.updateScreen();if(!page.equals("title"))social.tick();}
    @Override void classicPaint(float mx,float my,float partial){
        boolean title=page.equals("title");Painter.icon("logo",centerX-(title?48:40),logoY,title?96:80,Painter.TEXT);
        if(title)Painter.text("Unbox Client  /  Minecraft 1.8.9",16,logicalHeight-20,Painter.MUTED);
        else{Painter.center("U N B O X   C L I E N T",centerX,logoY+93,Painter.TEXT);player(skinX,skinY,180,236,rotation,mx,my,rotating);social.draw();}
    }
    static void player(int x,int y,int w,int h,float angle,float mx,float my,boolean dragging){
        player(x,y,w,h,angle,mx,my,dragging,null,null);
    }
    static void player(int x,int y,int w,int h,float angle,float mx,float my,boolean dragging,ResourceLocation selected,String selectedModel){
        net.minecraft.client.Minecraft mc=net.minecraft.client.Minecraft.getMinecraft();
        GL11.glPushAttrib(GL11.GL_ALL_ATTRIB_BITS);GL11.glPushMatrix();
        try{
            GL11.glEnable(GL11.GL_DEPTH_TEST);GL11.glDepthMask(true);GL11.glDepthFunc(GL11.GL_LEQUAL);GL11.glEnable(GL11.GL_ALPHA_TEST);GL11.glAlphaFunc(GL11.GL_GREATER,.1f);
            float yaw=dragging?0:(float)Math.atan((mx-x-w/2f)/160f)*20,pitch=dragging?0:(float)Math.atan((my-y-h/2f)/160f)*20;
            GlStateManager.enableRescaleNormal();GlStateManager.enableColorMaterial();RenderHelper.enableGUIStandardItemLighting();GlStateManager.color(1,1,1,1);
            float size=h*.43f;GL11.glTranslatef(x+w/2f,y+h/2f,100);GL11.glScalef(size,size,size);GL11.glRotatef(-pitch,1,0,0);GL11.glRotatef(180+angle+yaw,0,1,0);GL11.glTranslatef(0,-.5f,0);
            GlStateManager.bindTexture(0);mc.getTextureManager().bindTexture(selected!=null?selected:LocalSkin.texture()!=null?LocalSkin.texture():mc.thePlayer==null?new ResourceLocation("textures/entity/steve.png"):mc.thePlayer.getLocationSkin());
            if(model==null){model=new ModelPlayer(0,false);slimModel=new ModelPlayer(0,true);}ModelPlayer avatar=(selected!=null?"slim".equals(selectedModel):LocalSkin.texture()!=null?LocalSkin.model().equals("slim"):mc.thePlayer!=null&&mc.thePlayer.getSkinType().equals("slim"))?slimModel:model;
            avatar.bipedHead.rotateAngleY=yaw*(float)Math.PI/180;avatar.bipedHead.rotateAngleX=-pitch*(float)Math.PI/180;avatar.bipedHeadwear.rotateAngleY=avatar.bipedHead.rotateAngleY;avatar.bipedHeadwear.rotateAngleX=avatar.bipedHead.rotateAngleX;
            for(net.minecraft.client.model.ModelRenderer part:new net.minecraft.client.model.ModelRenderer[]{avatar.bipedHead,avatar.bipedBody,avatar.bipedLeftArm,avatar.bipedRightArm,avatar.bipedLeftLeg,avatar.bipedRightLeg,avatar.bipedHeadwear,avatar.bipedLeftArmwear,avatar.bipedRightArmwear,avatar.bipedLeftLegwear,avatar.bipedRightLegwear,avatar.bipedBodyWear})part.render(.0625f);
            RenderHelper.disableStandardItemLighting();GlStateManager.disableRescaleNormal();
        }finally{GL11.glPopMatrix();GL11.glPopAttrib();GL11.glBindTexture(GL11.GL_TEXTURE_2D,0);GlStateManager.bindTexture(0);GlStateManager.disableLighting();GlStateManager.disableDepth();GlStateManager.disableAlpha();GlStateManager.enableBlend();GlStateManager.tryBlendFuncSeparate(770,771,1,0);GlStateManager.color(1,1,1,1);}
    }

    @Override boolean interceptClick(float x,float y,int b){if(!page.equals("title")&&b==0&&x>=skinX&&x<skinX+180&&y>=skinY&&y<skinY+236){rotating=true;lastX=x;return true;}return false;}
    @Override protected void mouseClickMove(int x,int y,int b,long held){if(rotating){float next=x/scale;rotation+=next-lastX;lastX=next;}else super.mouseClickMove(x,y,b,held);}
    @Override protected void mouseReleased(int x,int y,int b){rotating=false;super.mouseReleased(x,y,b);}
    @Override void close(){if(inWorld)super.close();else if(!page.equals("title")){page="title";initGui();}}
}
