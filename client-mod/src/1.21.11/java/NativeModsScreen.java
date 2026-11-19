package dev.unbox.client;

import java.util.*;
import java.util.function.*;
import net.minecraft.client.Minecraft;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.*;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.*;
import net.minecraft.network.chat.Component;
import net.minecraft.util.FormattedCharSequence;
import com.mojang.blaze3d.platform.InputConstants;
import org.lwjgl.glfw.GLFW;

/** 1.21.11 native widget browser. No offscreen surfaces, blur, live previews or UI engine. */
public final class NativeModsScreen extends Screen {
    record Item(String id,String title,String description,String upstream) {}
    private record Slot(AbstractWidget widget,int pane,int x,int y,int w,int h,boolean body) {}
    private final Screen parent;
    private final List<Slot> slots=new ArrayList<>();
    private List<Item> items=List.of();
    private List<FormattedCharSequence> description=List.of();
    private final List<String> sections=new ArrayList<>();
    private String category="Survival",query="",section="General",notice="";
    private Item selected;
    private EditBox search;
    private double listScroll,listTarget,settingsScroll,settingsTarget;
    private int listMax,settingsMax,settingsHeight,top,bottom,listWidth,panelX,panelRight,detailX,detailWidth,listTop,settingsTop,rowHeight=48;
    private double expansion;private long frame;
    private KeyMapping recording;private ModOptions.Option recordingOption;
    private List<ModOptions.Option> imported=List.of();private boolean authorCustom;
    private Button stateButton;private String pendingId;
    public NativeModsScreen(Screen parent){super(Component.literal("Client Mods"));this.parent=parent;}
    public NativeModsScreen(Screen parent,String id){this(parent);pendingId=id;}
    public float menuScale(){return 1;}
    private static Component text(String s){return Component.literal(s);}
    private String fit(String s,int w){return font.width(s)<=w?s:font.plainSubstrByWidth(s,Math.max(0,w-9))+"...";}
    private static String actual(String id){var e=ModLibrary.find(id);return e==null?"":e.id();}
    private Item module(ModOptions.Mod m){var e=ModLibrary.find(m.id());return new Item(m.id(),m.title(),e!=null&&!e.description().isBlank()?e.description():m.hint(),e==null?"":e.id());}
    private List<String> categories(){return PvpModules.available()?List.of("Survival","PvP","Installed"):List.of("Survival","Installed");}
    private void filter(){
        List<Item> next=new ArrayList<>();
        if(category.equals("Installed")){for(var e:ModLibrary.additional())next.add(new Item("installed:"+e.id(),e.name(),e.description(),e.id()));}
        else{
            for(var m:ModOptions.MODS)if(category.equals("Survival")||PvpModules.shared(m.id()))next.add(module(m));
            if(category.equals("PvP"))for(var m:PvpModules.entries())next.add(module(m));
        }
        String q=query.toLowerCase(Locale.ROOT);items=next.stream().filter(i->(i.title+" "+i.id).toLowerCase(Locale.ROOT).contains(q)).toList();
        listMax=Math.max(0,items.size()*rowHeight-(bottom-listTop));listTarget=Math.clamp(listTarget,0,listMax);listScroll=Math.clamp(listScroll,0,listMax);
    }
    public void category(String name){if(!categories().contains(name))return;category=name;listScroll=listTarget=0;filter();build();}
    @Override protected void init(){
        top=18;bottom=height-34;listTop=top+70;rowHeight=Math.max(48,(bottom-listTop+7)/8);
        listWidth=Math.min(300,Math.max(126,(width-32)/3));
        detailWidth=Math.max(100,Math.min(900,width-24)-listWidth-12);
        filter();
        if(pendingId!=null){String id=pendingId;pendingId=null;selectId(id);return;}
        build();frame=0;
    }
    public void selectId(String id){
        if(id.startsWith("installed:"))category="Installed";else if(PvpModules.contains(id))category="PvP";
        filter();
        Item item=items.stream().filter(i->i.id.equals(id)).findFirst().orElse(null);
        if(item==null){if(id.startsWith("installed:")){var e=ModLibrary.find(id.substring(10));if(e!=null)item=new Item(id,e.name(),e.description(),e.id());}else item=module(ModOptions.mod(id));}
        if(item!=null){select(item);int index=items.indexOf(item);if(index>=0){if(index*rowHeight<listScroll)listTarget=index*rowHeight;else if((index+1)*rowHeight>listScroll+bottom-listTop)listTarget=Math.clamp((index+1)*rowHeight-(bottom-listTop),0,listMax);}}
    }
    private void select(Item item){
        selected=item;section="General";settingsScroll=settingsTarget=0;recording=null;recordingOption=null;notice="";
        imported=item.upstream.isEmpty()||PvpSettings.supports(item.id)?List.of():ImportedSettings.open(item.upstream,this);
        authorCustom=!item.upstream.isEmpty()&&!PvpSettings.supports(item.id)&&(imported.isEmpty()||ImportedSettings.hasCustomEditor());
        sections.clear();sections.add("General");
        if(!item.id.startsWith("installed:"))for(String tab:ModOptions.tabs(item.id))if(!sections.contains(tab))sections.add(tab);
        if(!imported.isEmpty()&&!item.id.startsWith("installed:"))sections.add("Author settings");
        sections.add("About");
        build();
    }
    private boolean installed(){return selected!=null&&selected.id.startsWith("installed:");}
    private <T extends AbstractWidget>T place(T widget,int pane,int x,int y,int w,int h,boolean body){slots.add(new Slot(widget,pane,x,y,w,h,body));addRenderableWidget(widget);return widget;}
    private Button button(int pane,int x,int y,int w,String label,Runnable action,boolean body){return place(Button.builder(text(label),b->action.run()).bounds(0,0,Math.max(20,w),20).build(),pane,x,y,w,20,body);}
    private void build(){
        clearWidgets();slots.clear();stateButton=null;
        List<String> cats=categories();
        if(listWidth>=210){int cw=(listWidth-16)/cats.size();for(int i=0;i<cats.size();i++){String cat=cats.get(i);Button b=button(0,8+i*cw,22,cw-2,cat,()->category(cat),false);b.active=!category.equals(cat);}}
        else button(0,8,22,listWidth-16,category+" >",()->category(cats.get((cats.indexOf(category)+1)%cats.size())),false);
        search=place(new EditBox(font,0,0,listWidth-16,18,text("Search mods")),0,8,47,listWidth-16,18,false);search.setHint(text("Search mods..."));search.setValue(query);search.setResponder(v->{query=v;listScroll=listTarget=0;filter();});
        button(0,8,bottom-top+8,(listWidth-20)/2,"Done",this::onClose,false);
        button(0,12+(listWidth-20)/2,bottom-top+8,(listWidth-20)/2,"Edit HUD",()->{var editor=new UnboxScreen(this);minecraft.setScreen(editor);editor.editHud();},false).active=minecraft.player!=null;
        if(selected!=null)buildSettings();
        layout();
    }
    private void buildSettings(){
        int w=detailWidth-20;
        description=font.split(text(selected.description),w);
        button(1,w-12,0,22,"X",()->{selected=null;recording=null;recordingOption=null;build();},false);
        int lineCount=Math.min(3,description.size());
        int controlsY=28+lineCount*10;
        if(!installed()&&!selected.id.equals("performance"))stateButton=button(1,8,controlsY,Math.min(150,w),state(),this::toggle,false);
        controlsY+=24;
        if(sections.size()>1)button(1,8,controlsY,w,section+" >",()->{section=sections.get((sections.indexOf(section)+1)%sections.size());settingsScroll=settingsTarget=0;build();},false);
        settingsTop=top+controlsY+(sections.size()>1?26:2);
        int y=0;
        if(section.equals("About")){settingsHeight=description.size()*11+30;settingsMax=Math.max(0,settingsHeight-(bottom-settingsTop));settingsScroll=Math.clamp(settingsScroll,0,settingsMax);settingsTarget=Math.clamp(settingsTarget,0,settingsMax);return;}
        if(section.equals("General")){
            if(!selected.upstream.isEmpty()&&authorCustom){y=action(y,"Author settings",()->{Screen s=ModLibrary.settings(selected.upstream,this);if(s!=null)minecraft.setScreen(s);else notice="No author settings screen is available.";});}
            if(selected.id.equals("performance")){y=action(y,"Manage performance engines",this::advanced);}
            if(selected.id.equals("eatingpack")){y=action(y,"Resource pack details",()->PvpModules.open("eatingpack",this));}
        }
        boolean authors=installed()||section.equals("Author settings");
        List<ModOptions.Option> options=authors?imported:ModOptions.options(selected.id,section);
        boolean hostOnly=!installed()&&ClientFeaturePolicy.scope(selected.id)==ClientFeaturePolicy.Scope.HOST_MANAGED&&minecraft.getSingleplayerServer()==null;
        if(hostOnly){options=List.of();notice="The host controls these settings.";}
        int columns=w>=380&&options.stream().noneMatch(o->Set.of("text","decimal","color").contains(o.kind()))?2:1;
        int start=y,cw=(w-(columns-1)*6)/columns;
        for(int i=0;i<options.size();i++){var option=options.get(i);if(columns==2){addOption(option,start+(i/2)*26,cw,8+(i%2)*(cw+6));y=start+((i+2)/2)*26;}else{addOption(option,y,w,8);y+=Set.of("text","decimal","color").contains(option.kind())?40:26;}}
        if(section.equals("General")){
            if(!PvpSettings.supports(selected.id))for(KeyMapping key:keys()){String name=Component.translatable(key.getName()).getString();Button b=button(1,8,y,w,fit(name,Math.max(30,w-70))+": "+key.getTranslatedKeyMessage().getString(),()->{recording=key;notice="Press a key. Esc cancels; Delete clears.";},true);b.setTooltip(Tooltip.create(text(name)));y+=26;}
            if(selected.id.equals("freelook")){
                var cfg=Freelook.config;
                y=action(y,"Activation: "+(cfg.isToggle()?"Toggle":"Hold"),()->{cfg.setToggle(!cfg.isToggle());cfg.save();UnboxClient.set("freelook.mode",cfg.isToggle()?"Toggle":"Hold");UnboxClient.save();build();});
                y=action(y,"Camera: "+cfg.getPerspective().name().replace('_',' '),()->{cfg.nextPerspective();cfg.save();UnboxClient.set("freelook.camera",cfg.getPerspective().name());UnboxClient.save();build();});
            }
            if(selected.id.equals("nickname")){
                EditBox name=place(new EditBox(font,0,0,w-65,20,text("Local nickname")),1,8,y,w-65,20,true);name.setMaxLength(16);name.setValue(LocalNickname.get());
                button(1,w-53,y,61,"Apply",()->{try{LocalNickname.set(name.getValue());notice="Local nickname saved.";}catch(IllegalArgumentException e){notice=e.getMessage();}},true);y+=26;
            }
            if(selected.id.equals("ghast"))y=action(y,"Call Happy Ghast",()->{notice=HappyGhastRecall.request();if(notice.isEmpty())minecraft.setScreen(null);});
            if(selected.id.equals("resources"))y=action(y,"Browse resource packs",()->notice=ClientIntegrations.openResources(this));
        }
        if(!installed()&&(section.equals("Canvas")||section.equals("Presets")||selected.id.equals("particles")&&section.equals("Types")))y=action(y,"Open editor",this::advanced);
        if(y==0&&!hostOnly)notice="This mod has no additional settings.";
        settingsHeight=y;settingsMax=Math.max(0,y-(bottom-settingsTop));settingsScroll=Math.clamp(settingsScroll,0,settingsMax);settingsTarget=Math.clamp(settingsTarget,0,settingsMax);
    }
    private void advanced(){minecraft.setScreen(new UnboxScreen(this,selected.id));}
    private int action(int y,String label,Runnable run){button(1,8,y,detailWidth-20,label,run,true);return y+26;}
    private List<KeyMapping> keys(){
        if(installed())return ModLibrary.keys(selected.upstream);
        KeyMapping key=switch(selected.id){case "zoom"->UnboxClient.zoomKey;case "minimap"->UnboxClient.mapKey;case "freecam"->FreecamController.key();case "veinminer"->SurvivalHostMods.key();case "freelook"->freelookKey();default->ClientIntegrations.key(selected.id);};
        return key==null?selected.upstream.isEmpty()?List.of():ModLibrary.keys(selected.upstream):List.of(key);
    }
    private KeyMapping freelookKey(){return Arrays.stream(minecraft.options.keyMappings).filter(k->k.getName().toLowerCase(Locale.ROOT).contains("freelook")).findFirst().orElse(null);}
    private static String value(ModOptions.Option o){return ImportedSettings.owns(o.key())?ImportedSettings.value(o):ModOptions.value(o);}
    private static boolean available(ModOptions.Option o){return ImportedSettings.owns(o.key())?ImportedSettings.available(o):ModOptions.available(o);}
    private void write(ModOptions.Option o,String v){UnboxClient.set(o.key(),v);UnboxClient.save();notice=ImportedSettings.owns(o.key())?ImportedSettings.notice():PvpSettings.supports(selected.id)?PvpSettings.notice(selected.id):"Saved automatically";}
    private void addOption(ModOptions.Option o,int y,int w,int x){
        String title=o.label();AbstractWidget widget;
        switch(o.kind()){
            case "toggle" -> widget=button(1,x,y,w,title+": "+(Boolean.parseBoolean(value(o))?"ON":"OFF"),()->{write(o,""+!Boolean.parseBoolean(value(o)));build();},true);
            case "slider" -> widget=place(new NativeSlider(w,o),1,x,y,w,20,true);
            case "choice" -> widget=button(1,x,y,w,title+": "+value(o),()->{int index=Arrays.asList(o.choices()).indexOf(value(o));write(o,o.choices()[Math.floorMod(index+1,o.choices().length)]);build();},true);
            case "keybind" -> widget=button(1,x,y,w,title+": "+InputConstants.getKey(value(o)).getDisplayName().getString(),()->{recordingOption=o;notice="Press a key. Esc cancels; Delete clears.";},true);
            case "icon" -> widget=button(1,x,y,w,title+"...",()->PvpSettings.openIcon(o.key(),this),true);
            default -> {
                place(new StringWidget(0,0,w,10,text(title),font),1,x,y,w,10,true);y+=12;
                EditBox box=place(new EditBox(font,0,0,Math.max(24,w-45),20,text(title)),1,x,y,w-45,20,true);box.setMaxLength(512);box.setValue(value(o));box.setTooltip(Tooltip.create(text(title)));box.setHint(text(title));
                widget=button(1,x+w-41,y,41,"Apply",()->{String v=box.getValue();if(o.kind().equals("color")&&!v.matches("#[0-9a-fA-F]{6}")){notice="Use a color such as #FFFFFF.";return;}write(o,v);box.setValue(value(o));},true);box.active=available(o);
            }
        }
        widget.active=available(o);widget.setTooltip(Tooltip.create(text(title)));
    }
    private final class NativeSlider extends AbstractSliderButton {
        final ModOptions.Option option;
        NativeSlider(int w,ModOptions.Option o){super(0,0,w,20,text(o.label()),Math.clamp((Double.parseDouble(NativeModsScreen.value(o))-o.min())/Math.max(1,o.max()-o.min()),0,1));option=o;updateMessage();}
        @Override protected void updateMessage(){if(option!=null)setMessage(text(option.label()+": "+Math.round(option.min()+value*(option.max()-option.min()))));}
        @Override protected void applyValue(){int n=(int)Math.round(option.min()+value*(option.max()-option.min()));UnboxClient.set(option.key(),n);}
        @Override public void onRelease(MouseButtonEvent e){super.onRelease(e);UnboxClient.save();}
        @Override public boolean keyPressed(KeyEvent e){boolean handled=super.keyPressed(e);if(handled)UnboxClient.save();return handled;}
    }
    private String state(){return PvpModules.contains(selected.id)?PvpModules.status(selected.id):!ClientFeaturePolicy.allowed(selected.id)?"Unavailable":UnboxClient.enabled(selected.id)?"Enabled":"Disabled";}
    private void toggle(){
        if(PvpModules.contains(selected.id)){PvpModules.toggle(selected.id);notice=PvpModules.error();}
        else if(ClientFeaturePolicy.allowed(selected.id)){UnboxClient.set(selected.id,!UnboxClient.configured(selected.id));UnboxClient.save();}
        else notice=ClientFeaturePolicy.reason(selected.id);
        if(stateButton!=null)stateButton.setMessage(text(state()));
    }
    private void layout(){
        int expanded=Math.min(900,width-24),closed=listWidth;
        panelX=(int)Math.round((width-closed)/2.0+((width-expanded)/2.0-(width-closed)/2.0)*expansion);
        panelRight=(int)Math.round(panelX+closed+(expanded-closed)*expansion);detailX=panelX+listWidth+12;
        for(Slot s:slots){s.widget.setX((s.pane==0?panelX:detailX)+s.x);s.widget.setY((s.body?settingsTop-(int)Math.round(settingsScroll):top)+s.y);s.widget.visible=s.pane==0||selected!=null&&s.widget.getBottom()>settingsTop&&s.widget.getY()<bottom||s.pane==1&&!s.body&&selected!=null;}
    }
    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta){if(minecraft.level==null)extractPanorama(g,delta);}
    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
        long now=System.nanoTime();double dt=frame==0?0:Math.min(1,(now-frame)/1e9);frame=now;
        double target=selected==null?0:1;expansion=SolidTheme.reduced()?target:approach(expansion,target,dt,22);
        listScroll=approach(listScroll,listTarget,dt,20);settingsScroll=approach(settingsScroll,settingsTarget,dt,20);layout();
        g.fill(panelX,top-6,panelRight,bottom+2,0x60101418);
        g.drawString(font,"Client Mods",panelX+8,top+4,0xffffffff);
        g.enableScissor(panelX,listTop,panelX+listWidth,bottom);
        int first=Math.max(0,(int)listScroll/rowHeight),last=Math.min(items.size(),first+(bottom-listTop)/rowHeight+2);
        for(int i=first;i<last;i++){
            Item item=items.get(i);int y=listTop+i*rowHeight-(int)Math.round(listScroll);boolean on=selected!=null&&selected.id.equals(item.id),hover=mx>=panelX+4&&mx<panelX+listWidth-4&&my>=y&&my<y+rowHeight&&my>=listTop&&my<bottom;
            if(on){g.fill(panelX+4,y,panelX+listWidth-5,y+rowHeight-1,0x80272b30);g.renderOutline(panelX+4,y,listWidth-9,rowHeight-1,0xff9da3aa);}else if(hover)g.fill(panelX+4,y,panelX+listWidth-5,y+rowHeight-1,0x353f454b);
            int iconSize=Math.min(48,rowHeight-10),iconY=y+(rowHeight-iconSize)/2;
            if(!ModLibrary.draw(g,item.upstream.isEmpty()?item.id:item.upstream,panelX+10,iconY,iconSize))PanelStyle.icon(g,item.id.startsWith("installed:")?"mods":ClassicIcons.iconFor(item.id),panelX+10,iconY,iconSize,0xffeeeeee);
            float labelScale=listWidth>=210?1.5f:1.15f;
            g.pose().pushMatrix();g.pose().translate(panelX+iconSize+20,y+(rowHeight-9*labelScale)/2);g.pose().scale(labelScale);
            g.drawString(font,fit(item.title,(int)((listWidth-iconSize-30)/labelScale)),0,0,0xffeeeeee);g.pose().popMatrix();
        }
        if(items.isEmpty())g.drawString(font,"No matching mods",panelX+8,listTop+12,0xffbdbdbd);
        g.disableScissor();bar(g,panelX+listWidth-3,listTop,bottom,listScroll,listMax);
        if(selected!=null){
            g.enableScissor(detailX,top-6,Math.max(detailX,panelRight),bottom+2);
            g.drawString(font,fit(selected.title,detailWidth-42),detailX+8,top+4,0xffffffff);
            for(int i=0;i<Math.min(3,description.size());i++)g.drawString(font,description.get(i),detailX+8,top+24+i*10,0xffdddddd);
            g.disableScissor();
            if(section.equals("About")){
                g.enableScissor(detailX,settingsTop,Math.max(detailX,panelRight),bottom);
                int y=settingsTop-(int)Math.round(settingsScroll);var metadata=selected.upstream.isEmpty()?null:ModLibrary.find(selected.upstream);
                if(metadata!=null){g.drawString(font,fit("Version: "+metadata.version(),detailWidth-20),detailX+8,y,0xffaaaaaa);y+=24;}
                for(var line:description){if(y+10>=settingsTop&&y<bottom)g.drawString(font,line,detailX+8,y,0xffeeeeee);y+=11;}
                g.disableScissor();
            }
        }
        for(Slot s:slots){if(!s.widget.visible)continue;if(s.pane==1){g.enableScissor(detailX,s.body?settingsTop:top-6,Math.max(detailX,panelRight),bottom);}
            s.widget.extractRenderState(g,mx,my,delta);if(s.pane==1)g.disableScissor();}
        if(selected!=null){bar(g,Math.min(panelRight-3,detailX+detailWidth-3),settingsTop,bottom,settingsScroll,settingsMax);String message=recording!=null||recordingOption!=null?"Press a key. Esc cancels; Delete clears.":notice;g.drawString(font,fit(message,Math.max(10,width-24)),12,height-12,0xffdddddd);}
    }
    private static double approach(double current,double target,double dt,double speed){double v=current+(target-current)*(1-Math.exp(-dt*speed));return Math.abs(v-target)<.01?target:v;}
    private void bar(GuiGraphicsExtractor g,int x,int y,int end,double value,int max){if(max<=0||end<=y)return;int h=Math.max(12,(end-y)*(end-y)/(end-y+max)),pos=y+(int)((end-y-h)*value/max);g.fill(x,pos,x+2,pos+h,0x99b0b0b0);}
    @Override public boolean mouseClicked(MouseButtonEvent e,boolean doubled){
        layout();if(e.button()==0&&e.x()>=panelX&&e.x()<panelX+listWidth&&e.y()>=listTop&&e.y()<bottom){int i=(int)((e.y()-listTop+listScroll)/rowHeight);if(i>=0&&i<items.size()){select(items.get(i));return true;}}
        for(Slot s:slots){if(!s.widget.visible||!s.widget.active)continue;if(s.pane==1&&(e.x()<detailX||e.x()>=panelRight||s.body&&(e.y()<settingsTop||e.y()>=bottom)))continue;if(s.widget.mouseClicked(e,doubled)){setFocused(s.widget);setDragging(e.button()==0);return true;}}
        return false;
    }
    @Override public boolean mouseScrolled(double x,double y,double h,double v){if(y>=listTop&&y<bottom&&x>=panelX&&x<panelX+listWidth){listTarget=Math.clamp(listTarget-v*rowHeight,0,listMax);return true;}if(selected!=null&&x>=detailX&&x<panelRight&&y>=settingsTop&&y<bottom){settingsTarget=Math.clamp(settingsTarget-v*26,0,settingsMax);return true;}return false;}
    @Override public boolean keyPressed(KeyEvent e){
        if(recording!=null||recordingOption!=null){if(e.key()!=GLFW.GLFW_KEY_ESCAPE){var key=e.key()==GLFW.GLFW_KEY_DELETE||e.key()==GLFW.GLFW_KEY_BACKSPACE?InputConstants.UNKNOWN:InputConstants.getKey(e);if(recording!=null){recording.setKey(key);KeyMapping.resetMapping();minecraft.options.save();}else write(recordingOption,key.getName());notice="Keybind saved.";}recording=null;recordingOption=null;build();return true;}
        if(e.key()==GLFW.GLFW_KEY_RIGHT_SHIFT){UnboxClient.save();minecraft.setScreen(minecraft.level==null?parent:null);return true;}
        if(e.key()==GLFW.GLFW_KEY_ESCAPE&&selected!=null){selected=null;build();return true;}
        if(!(getFocused() instanceof EditBox)&&(e.key()==GLFW.GLFW_KEY_DOWN||e.key()==GLFW.GLFW_KEY_UP)&&!items.isEmpty()){
            int index=selected==null?-1:items.indexOf(selected);index=Math.clamp(index+(e.key()==GLFW.GLFW_KEY_DOWN?1:-1),0,items.size()-1);select(items.get(index));listTarget=Math.clamp(index*rowHeight-(bottom-listTop)/2.,0,listMax);return true;}
        return super.keyPressed(e);
    }
    @Override public void onClose(){UnboxClient.save();PvpSettings.flush();minecraft.setScreen(parent);}
    @Override public void removed(){UnboxClient.save();PvpSettings.flush();super.removed();}
    @Override public boolean isPauseScreen(){return false;}
}
