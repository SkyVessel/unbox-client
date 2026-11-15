package dev.unbox.client;

import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.options.OptionsScreen;
import net.minecraft.client.gui.screens.worldselection.SelectWorldScreen;
import net.minecraft.client.gui.screens.multiplayer.JoinMultiplayerScreen;
import net.minecraft.client.gui.screens.multiplayer.SafetyScreen;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;
import org.lwjgl.glfw.GLFW;

/** A small, branded entry layer. The world's content stays visible around it. */
public final class UnboxHomeScreen extends Screen {
    private final boolean inWorld;
    private final PanelEntrance entrance=new PanelEntrance();
    public float menuOffsetY(){return entrance.offset();}
    @Override public void added(){entrance.reset();}
    private float scale=1;
    private int logicalWidth,logicalHeight,centerX,logoY;
    private final FriendsOverlay friends=new FriendsOverlay();
    private String friendsState="";private int friendsPage=-1;
    private String draggingHud;
    private int dragX,dragY;
    private final PlayerPreview skinPreview=new PlayerPreview();
    private boolean rotatingSkin;private int skinX,skinY;
    public UnboxHomeScreen(boolean inWorld){super(Component.literal(inWorld?"Unbox quick menu":"Unbox Client"));this.inWorld=inWorld;}
    public float menuScale(){return scale;}
    public boolean inWorld(){return inWorld;}
    @Override protected void init(){
        clearWidgets();scale=.85f*Math.min(width/960f,height/540f)*(float)Math.sqrt(Math.min(1,minecraft.getWindow().getGuiScale()/(double)Math.max(1,minecraft.getWindow().calculateScale(0,false))));logicalWidth=Math.round(width/scale);logicalHeight=Math.round(height/scale);centerX=logicalWidth/2;logoY=logicalHeight/2-145;
        if(inWorld){
            centerX=Math.min(centerX,logicalWidth-410);skinX=Math.max(35,centerX-340);skinY=logicalHeight/2-134;
            add(skinX+28,skinY+246,124,30,"Change skin","",()->minecraft.setScreen(new SkinLibraryScreen(this)));
            friends.build(logicalWidth,logicalHeight,w->addRenderableWidget(w));
            add(centerX-80,logoY+132,160,38,"MODS","",()->minecraft.setScreen(new UnboxScreen(this)));
            add(centerX-128,logoY+132,40,38,"Edit HUD","move",()->{var screen=new UnboxScreen(this);minecraft.setScreen(screen);screen.editHud();});
            add(centerX+88,logoY+132,40,38,"Game settings","settings",()->minecraft.setScreen(new OptionsScreen(this,minecraft.options,false)));
            add(logicalWidth-45,15,30,28,"Return to game","close",this::onClose);
        }else{
            var window=minecraft.getWindow();double density=Math.sqrt(Math.min(1,window.getGuiScale()/(double)Math.max(1,window.calculateScale(0,false))));
            var layout=new SolidLayout("title",window.getWidth(),window.getHeight(),density);
            scale=(float)(layout.pixels/window.getGuiScale());logicalWidth=(int)Math.round(layout.width);logicalHeight=(int)Math.round(layout.height);
            centerX=layout.x(766,314);logoY=layout.y(766,170);
            add(26,32,82,42,"Friends","",()->minecraft.setScreen(new FriendsScreen(this)));
            add(centerX-190,logoY+144,380,85,"SINGLEPLAYER","",()->minecraft.setScreen(new SelectWorldScreen(this)));
            add(centerX-190,logoY+233,380,85,"MULTIPLAYER","",()->minecraft.setScreen(new MultiplayerHubScreen(this)));
            add(24,logicalHeight-95,64,46,"Quit game","close",()->minecraft.stop());
            add(centerX+66,logoY+334,124,78,"Client Mods","mods",()->minecraft.setScreen(new UnboxScreen(this)));
            add(centerX-62,logoY+334,124,78,"Skins","armor",()->minecraft.setScreen(new SkinLibraryScreen(this)));
            add(centerX-190,logoY+334,124,78,"Game settings","settings",()->minecraft.setScreen(new OptionsScreen(this,minecraft.options,false)));
        }
    }
    @Override public void tick(){if(inWorld){String state=SocialBridge.view.toString()+SocialBridge.hosting()+SocialBridge.relayFailed();if(!state.equals(friendsState)||friends.page()!=friendsPage){friendsState=state;friendsPage=friends.page();init();}}}
    private GlassButton add(int x,int y,int w,int h,String label,String icon,Runnable action){return addRenderableWidget(new GlassButton(x,y,w,h,label,icon,action,!inWorld));}
    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta){if(inWorld)extractBlurredBackground(g);else extractPanorama(g,delta);}
    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
        if(inWorld)for(String id:ClientHud.IDS){if(!UnboxClient.enabled(id))continue;var b=ClientHud.bounds(id,width,height,true);ClientHud.draw(g,id,b.x(),b.y(),true);if(b.contains(mx,my)){g.outline(b.x()-2,b.y()-2,b.w()+4,b.h()+4,0xffffffff);}}
        float opacity=entrance.frame();
        g.pose().pushMatrix();g.pose().scale(scale);g.pose().translate(0,menuOffsetY());PanelStyle.opacity(opacity);
        try {PanelStyle.icon(g,"logo",centerX-(inWorld?40:48),logoY,inWorld?80:96,0xfff5f8fa);
        if(inWorld)PanelStyle.center(g,"U N B O X   C L I E N T",centerX,logoY+93,PanelStyle.TEXT);
        if(inWorld){skinPreview.draw(g,skinX,skinY,skinX+180,skinY+236,(int)(mx/scale),(int)(my/scale-menuOffsetY()),rotatingSkin);friends.draw(g);}
        if(!inWorld)PanelStyle.label(g,"Unbox Client  /  Minecraft "+net.minecraft.SharedConstants.getCurrentVersion().id(),16,logicalHeight-24,0xffa5b2b9);
        for(var child:children())if(child instanceof AbstractWidget widget)widget.extractRenderState(g,(int)(mx/scale),(int)(my/scale-menuOffsetY()),delta);
        }finally{PanelStyle.opacity(1);g.pose().popMatrix();}
    }
    @Override public boolean mouseClicked(MouseButtonEvent e,boolean doubled){if(super.mouseClicked(new MouseButtonEvent(e.x()/scale,e.y()/scale-menuOffsetY(),e.buttonInfo()),doubled))return true;
        if(inWorld&&e.button()==0&&e.x()/scale>=skinX&&e.x()/scale<skinX+180&&e.y()/scale-menuOffsetY()>=skinY&&e.y()/scale-menuOffsetY()<skinY+236){rotatingSkin=true;return true;}
        if(inWorld&&e.button()==0)for(String id:ClientHud.IDS.reversed()){if(!UnboxClient.enabled(id)||ClientHud.flag(id+".locked",false))continue;var b=ClientHud.bounds(id,width,height,true);if(b.contains(e.x(),e.y())){draggingHud=id;dragX=(int)e.x()-b.x();dragY=(int)e.y()-b.y();return true;}}return false;}
    @Override public boolean mouseDragged(MouseButtonEvent e,double dx,double dy){if(rotatingSkin){skinPreview.rotate((float)(dx/scale));return true;}if(draggingHud!=null){var b=ClientHud.bounds(draggingHud,width,height,true);UnboxClient.set(draggingHud+".x",Math.round(Math.clamp((int)e.x()-dragX,0,Math.max(0,width-b.w()))/ClientHud.unit()));UnboxClient.set(draggingHud+".y",Math.round(Math.clamp((int)e.y()-dragY,0,Math.max(0,height-b.h()))/ClientHud.unit()));return true;}return super.mouseDragged(e,dx,dy);}
    @Override public boolean mouseReleased(MouseButtonEvent e){if(rotatingSkin){rotatingSkin=false;return true;}if(draggingHud!=null){draggingHud=null;UnboxClient.save();return true;}return super.mouseReleased(new MouseButtonEvent(e.x()/scale,e.y()/scale-menuOffsetY(),e.buttonInfo()));}
    @Override public boolean keyPressed(KeyEvent e){if(inWorld&&e.key()==GLFW.GLFW_KEY_RIGHT_SHIFT){onClose();return true;}return super.keyPressed(e);}
    @Override public void onClose(){if(inWorld){UnboxClient.save();minecraft.setScreen(null);}}
    @Override public boolean shouldCloseOnEsc(){return inWorld;}
    @Override public boolean isPauseScreen(){return false;}
    private static final class GlassButton extends AbstractWidget {
        private final String icon;private final Runnable action;private final boolean framed;private final PanelStyle.Motion hover=new PanelStyle.Motion();
        GlassButton(int x,int y,int w,int h,String text,String icon,Runnable action,boolean framed){super(x,y,w,h,PanelStyle.text(text));this.icon=icon;this.action=action;this.framed=framed;if(!icon.isEmpty())setTooltip(Tooltip.create(Component.literal(text)));}
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){float amount=hover.to(isHoveredOrFocused()?1:0);if(framed){PanelStyle.round(g,getX()-1,getY()-1,width+2,height+2,5,PanelStyle.mix(0x407e7e82,icon.equals("close")?0xffff9098:0xff9abaff,amount));PanelStyle.round(g,getX(),getY(),width,height,4,PanelStyle.mix(0x702a2a2e,icon.equals("close")?0xc5743942:0xc5465270,amount));}else PanelStyle.round(g,getX(),getY(),width,height,4,PanelStyle.mix(0x00333337,0x665e5e64,amount));int color=active?PanelStyle.TEXT:0xff6d777e;if(icon.isEmpty()){float textScale=framed&&height>=70?2:1;g.pose().pushMatrix();g.pose().translate(getX()+width/2f,getY()+(height-10*textScale)/2f);g.pose().scale(textScale);PanelStyle.center(g,getMessage().getString(),0,0,color);g.pose().popMatrix();}else {int size=framed&&height>=70?30:18;PanelStyle.icon(g,icon,getX()+(width-size)/2,getY()+(height-size)/2,size,color);}}
        @Override public void onClick(MouseButtonEvent e,boolean doubled){action.run();}
        @Override public boolean keyPressed(KeyEvent e){if(e.isConfirmation()&&active){action.run();return true;}return super.keyPressed(e);}
        @Override protected void updateWidgetNarration(NarrationElementOutput out){defaultButtonNarrationText(out);}
    }
}
