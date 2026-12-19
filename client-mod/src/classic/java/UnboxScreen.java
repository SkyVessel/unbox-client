package dev.unbox.client;

import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.options.VideoSettingsScreen;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.components.Tooltip;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.KeyMapping;
import net.minecraft.network.chat.Component;
import com.mojang.blaze3d.platform.InputConstants;
import org.lwjgl.glfw.GLFW;
import java.util.*;
import java.util.function.*;

/** Feather-style module cards with separate actions and live, typed settings. */
public class UnboxScreen extends Screen {
    private int left,top,pw,ph,scroll,maxScroll,bodyTop,bodyBottom;
    private float menuScale=1;
    private static final int CARD_GAP=12, FRAME_WIDTH=744, FRAME_HEIGHT=500;
    private int cardSize,cardRadius,columns;
    private static final int SWITCH_ON=0xffb99ade;
    private static final int INK=0xff141414, MUTED=0xff262626, FOCUS=0xff323232;
    private static final int PAPER=0x73ffffff, CARD=0x85ffffff, CARD_HOVER=0xecffffff, FIELD=0x8affffff;
    private boolean installedDetail(){return detail.startsWith("installed:");}
    private ModOptions.Mod detailMod(){if(installedDetail()){var e=ModLibrary.find(detail.substring(10));return new ModOptions.Mod(detail,e.name(),"Installed",e.version());}return ModOptions.mod(detail);}
    private double targetScroll,visualScroll;private long scrollFrame;
    private final PanelEntrance entrance=new PanelEntrance();
    private float renderedOpacity;
    boolean transitionReady(){return renderedOpacity>=1;}
    public float menuOffsetY(){return 0;}
    @Override public void added(){entrance.reset();}
    public float menuScale(){return menuScale;}
    private String settingQuery="";private EditBox settingSearch;private int previewScene;private String query="",category="Survival",detail="",tab="General",notice="";
    private boolean editing,dragging,resizing,snap=true;
    private String selected="fps";private int dragX,dragY;
    private final List<AbstractWidget> content=new ArrayList<>();
    private final List<Row> rows=new ArrayList<>();
    private final Map<String,String> resetUndo=new HashMap<>();
    private final Map<String,PanelStyle.Motion> toggleMotions=new HashMap<>();
    private EditBox search;private KeyMapping recording;private ModOptions.Option recordingOption;
    private record Row(int y,String label,boolean active) {Row(int y,String label){this(y,label,true);}}
    private Choice expandedChoice;private int dropdownIndex;
    private final Deque<String> canvasUndo=new ArrayDeque<>();
    private void rememberCanvas(){canvasUndo.push(CrosshairPattern.pixels());while(canvasUndo.size()>30)canvasUndo.removeLast();}
    private void toggleModule(String id){if(PvpModules.contains(id)){PvpModules.toggle(id);notice=PvpModules.error();return;}if(!ClientFeaturePolicy.allowed(id)){notice=ClientFeaturePolicy.reason(id);return;}UnboxClient.set(id,!UnboxClient.configured(id));UnboxClient.save();}
    private final Screen parent;
    public UnboxScreen(){this(null);}
    public UnboxScreen(Screen parent,String id){this(parent);detail=id;}
    public UnboxScreen(Screen parent){super(Component.literal("Unbox Client"));this.parent=parent;}
    public void editHud(){startEditor();}
    public boolean isEditingHud(){return editing;}
    @Override protected void init(){
        clearWidgets();content.clear();rows.clear();expandedChoice=null;targetScroll=visualScroll=scroll;scrollFrame=0;
        int physicalWidth=minecraft.getWindow().getGuiScaledWidth(),physicalHeight=minecraft.getWindow().getGuiScaledHeight();
        if(!editing && detail.isEmpty()){
            var window=minecraft.getWindow();
            double density=Math.sqrt(Math.min(1,window.getGuiScale()/(double)Math.max(1,window.calculateScale(0,false))));
            ClassicLayout layout=new ClassicLayout(window.getWidth(),window.getHeight(),density);
            double metrics=Math.max(1.25,Math.min(1.4/layout.pixels,(layout.width-428)/760));
            menuScale=(float)(layout.pixels*physicalWidth/window.getWidth()*metrics);
            double unit=menuScale*window.getGuiScale(),base=Math.min(window.getWidth()/1440.,window.getHeight()/810.);
            cardSize=(int)Math.round(Math.max(88,196*density)*base/unit);
            cardRadius=Math.max(1,(int)Math.round(9*base/unit));
            int availableWidth=(int)Math.round((layout.width-428)/metrics);
            columns=Math.max(1,(availableWidth-24)/(cardSize+CARD_GAP));
            pw=columns*(cardSize+CARD_GAP)-CARD_GAP+36;
            ph=(int)Math.round((layout.height-256)/metrics);
        }else{
            pw=FRAME_WIDTH;ph=FRAME_HEIGHT;
            menuScale=editing?1:Math.min(physicalWidth*.80f/pw,physicalHeight*.84f/ph);
        }
        width=Math.round(physicalWidth/menuScale);height=Math.round(physicalHeight/menuScale);
        if(editing)return;
        left=(width-pw)/2;top=(height-ph)/2;
        button(left+pw-43,top+15,28,27,"Close",()->onClose()).icon="close";
        if(detail.isEmpty())initGrid();else initDetail();
    }
    private void initGrid(){
        Action edit=button(left+pw-155,top+15,103,27,"Edit HUD",this::startEditor);edit.accent=true;edit.active=minecraft.player!=null;
        int sy=top+62;
        search=addRenderableWidget(new EditBox(font,left+pw-207,sy+7,179,20,PanelStyle.text("Search mods")));
        search.addFormatter((v,i)->PanelStyle.text(v).getVisualOrderText());search.setBordered(false);search.setTextShadow(false);search.setTextColor(INK);search.setValue(query);
        search.setResponder(s->{query=s;scroll=0;refreshGrid();});
        String[] cats=PvpModules.available()?new String[]{"Survival","PvP","Installed"}:new String[]{"Survival","Installed"};
        int x=left+18;for(String cat:cats){int w=76;Action b=button(x,sy,w,29,cat,()->{category=cat;scroll=0;init();});b.selected=cat.equals(category);x+=w+4;}
        bodyTop=top+108;bodyBottom=top+ph-31;refreshGrid();
    }
    private void clearContent(){for(var w:content)removeWidget(w);content.clear();rows.clear();}
    private <T extends AbstractWidget>T body(T widget){content.add(addRenderableWidget(widget));return widget;}
    private void refreshGrid(){targetScroll=visualScroll=scroll;
        clearContent();
        String filter=query.toLowerCase(Locale.ROOT);
        List<ModOptions.Mod> matches;
        boolean installed=category.equals("Installed");
        if(installed){
            matches=ModLibrary.additional().stream()
                .filter(e->(e.name()+" "+e.description()+" "+e.id()).toLowerCase(Locale.ROOT).contains(filter))
                .map(e->new ModOptions.Mod("installed:"+e.id(),e.name(),"Installed",e.description())).toList();
        }else{
            matches=java.util.stream.Stream.concat(ModOptions.MODS.stream(),category.equals("Survival")?java.util.stream.Stream.empty():PvpModules.entries().stream())
                .filter(m->(m.title()+" "+m.hint()).toLowerCase(Locale.ROOT).contains(filter))
                .filter(m->category.equals("Survival")||PvpModules.shared(m.id())||PvpModules.contains(m.id()))
                .sorted(Comparator.comparing(m->!ClientHud.flag("favorite."+m.id(),false))).toList();
        }
        int size=cardSize, step=size+CARD_GAP;
        maxScroll=Math.max(0,((matches.size()+columns-1)/columns)*step-12-(bodyBottom-bodyTop));
        scroll=Math.clamp(scroll,0,maxScroll);
        for(int i=0;i<matches.size();i++){
            var mod=matches.get(i);
            int x=left+18+(i%columns)*step, y=bodyTop+(i/columns)*step-scroll;
            Card card=body(new Card(x,y,size,size,mod));
            if(installed)continue;
            card.favorite=body(new Action(x+size-26,y+7,20,20,"Favorite "+mod.title(),()->{
                UnboxClient.set("favorite."+mod.id(),!ClientHud.flag("favorite."+mod.id(),false));
                UnboxClient.save();
                refreshGrid();
            }));
            card.favorite.icon="favorite";
            card.favorite.selected=ClientHud.flag("favorite."+mod.id(),false);
            if(!mod.id().equals("performance")){
                int toggleWidth=Math.min(38,size/2-6);
                card.toggle=body(new Action(x+size-toggleWidth-4,y+size-25,toggleWidth,22,"Toggle "+mod.title(),()->toggleModule(mod.id())));
                card.toggle.module=mod.id();
                card.toggle.compact=true;
            }
        }
        updateVisibility();
    }

    private static final boolean INSTALLED_ICON_PREVIEW=false;
    private static void modIcon(GuiGraphicsExtractor g,String id,int x,int y,int size){
        boolean installed=id.startsWith("installed:");
        String module=installed?id.substring(10):id;
        if(installed){
            if(!ModLibrary.draw(g,module,x,y,size))PanelStyle.icon(g,"mods",x,y,size,MUTED);
        }else{
            PanelStyle.icon(g,ClassicIcons.iconFor(module),x,y,size,INK);
        }
    }
    private static String fit(String text,int pixels){while(text.length()>2&&PanelStyle.width(text)>pixels)text=text.substring(0,text.length()-2)+"…";return text;}
    public void showDetail(String id){openDetail(id);}
    private void openDetail(String id){if(PvpModules.contains(id)){PvpModules.open(id,this);return;}minecraft.setScreen(new UnboxScreen(this,id));}
    private void initDetail(){
        if(detail.equals("spatial"))try{SpatialSettings.sync();}catch(ReflectiveOperationException e){notice="Could not synchronize Spatial GUI settings";}
        button(left+17,top+15,54,27,"Back",()->{if(parent instanceof UnboxScreen){onClose();return;}detail="";scroll=0;targetScroll=0;recording=null;notice="";init();});
        if(installedDetail()){bodyTop=top+66;bodyBottom=top+ph-32;refreshSettings();return;}
        if(!detail.equals("performance")){
            Action enabled=button(left+pw-155,top+15,103,27,"Toggle "+detailMod().title(),()->toggleModule(detail));enabled.module=detail;
            int x=left+18;for(String s:ModOptions.tabs(detail)){Action b=button(x,top+60,84,26,s,()->{tab=s;scroll=0;init();});b.selected=tab.equals(s);x+=90;}
            settingSearch=addRenderableWidget(new EditBox(font,left+pw-192,top+68,172,18,PanelStyle.text("Search settings")));settingSearch.addFormatter((v,i)->PanelStyle.text(v).getVisualOrderText());settingSearch.setBordered(false);settingSearch.setTextShadow(false);settingSearch.setTextColor(INK);settingSearch.setValue(settingQuery);settingSearch.setResponder(v->{settingQuery=v;scroll=0;refreshSettings();});
            button(left+pw-117,top+ph-27,99,22,resetUndo.isEmpty()?(detail.equals("freecam")?"Reset keybind":"Reset settings"):"Undo reset",this::resetDetail).active=ClientFeaturePolicy.scope(detail)!=ClientFeaturePolicy.Scope.HOST_MANAGED||minecraft.getSingleplayerServer()!=null;
        }
        bodyTop=top+101;bodyBottom=top+ph-32;refreshSettings();
    }
    private static String optionValue(ModOptions.Option o){return ImportedSettings.owns(o.key())?ImportedSettings.value(o):ModOptions.value(o);}
    private static boolean optionAvailable(ModOptions.Option o){return ImportedSettings.owns(o.key())?ImportedSettings.available(o):ModOptions.available(o);}
    private void openIntegratedSettings(String module){var entry=ModLibrary.find(module);if(entry!=null)openDetail("installed:"+entry.id());else notice="This mod is not installed.";}
    private void installedSettings(){
        String id=detail.substring(10);int x=left+18,w=pw-Math.max(192,pw/3)-47,y=bodyTop-scroll;
        for(KeyMapping key:ModLibrary.keys(id)){rows.add(new Row(y,Component.translatable(key.getName()).getString()));Action a=body(new Action(x+w/2,y+9,w/2-12,27,"Change keybind",()->{recording=key;notice="Press a key. Esc cancels. Delete clears.";}));a.key=key;y+=46;}
        var options=ImportedSettings.open(id,this);
        for(var o:options){rows.add(new Row(y,o.label(),optionAvailable(o)));int cx=x+w/2,cw=w/2-12;
            if(o.kind().equals("toggle")){Action a=body(new Action(x+w-59,y+10,44,23,o.label(),()->{UnboxClient.set(o.key(),!Boolean.parseBoolean(optionValue(o)));notice=ImportedSettings.notice();}));a.option=o;a.active=optionAvailable(o);}
            else if(o.kind().equals("choice"))body(new Choice(cx,y+9,cw,27,o)).active=optionAvailable(o);
            else{EditBox box=body(new EditBox(font,cx,y+12,cw-56,22,PanelStyle.text(o.label())));box.setMaxLength(512);box.setValue(optionValue(o));box.setTextColor(INK);box.setBordered(false);box.addFormatter((v,i)->PanelStyle.text(v).getVisualOrderText());body(new Action(cx+cw-50,y+9,50,27,"Apply",()->{UnboxClient.set(o.key(),box.getValue());notice=ImportedSettings.notice();box.setValue(optionValue(o));})).active=optionAvailable(o);}
            y+=46;
        }
        Screen settings=options.isEmpty()||ImportedSettings.hasCustomEditor()?ModLibrary.settings(id,this):null;
        if(settings!=null){body(new Action(x,y+9,w,27,options.isEmpty()?"Mod settings":"More settings",()->minecraft.setScreen(settings)));y+=46;}
        if(y==bodyTop-scroll){rows.add(new Row(y,"This mod does not expose settings."));y+=46;}
        maxScroll=Math.max(0,y+scroll-bodyBottom);scroll=Math.clamp(scroll,0,maxScroll);updateVisibility();
    }
    private void resetDetail(){
        if(PvpSettings.supports(detail)){PvpSettings.reset(detail);notice=PvpSettings.notice(detail);refreshSettings();return;}
        KeyMapping key=detail.equals("zoom")?UnboxClient.zoomKey:detail.equals("freelook")?freelookKey():detail.equals("minimap")?UnboxClient.mapKey:detail.equals("freecam")?FreecamController.key():detail.equals("veinminer")?SurvivalHostMods.key():ClientIntegrations.key(detail);
        var cfg=Freelook.config;
        if(resetUndo.isEmpty()){
            for(String section:ModOptions.tabs(detail))for(var o:ModOptions.options(detail,section))resetUndo.put(o.key(),UnboxClient.CONFIG.getProperty(o.key(),"\u0000"));
            UnboxClient.CONFIG.forEach((k,v)->{String name=k.toString();if(name.startsWith(detail+".")&&!name.equals(detail+".x")&&!name.equals(detail+".y"))resetUndo.put(name,v.toString());});
            if(key!=null){resetUndo.put("$key",key.saveString());key.setKey(key.getDefaultKey());KeyMapping.resetMapping();minecraft.options.save();}
            if(detail.equals("freelook")){resetUndo.put("$toggle",""+cfg.isToggle());resetUndo.put("$camera",cfg.getPerspective().name());cfg.setToggle(false);cfg.setPerspective(3);cfg.save();}
            ModOptions.reset(detail);notice=detail.equals("freecam")?"Keybind reset. Camera options are in Freecam settings.":"Settings reset. Positions preserved.";
        }else{
            ModOptions.reset(detail);
            resetUndo.forEach((k,v)->{if(k.startsWith("$"))return;if(v.equals("\u0000"))UnboxClient.CONFIG.remove(k);else UnboxClient.set(k,v);});
            if(key!=null&&resetUndo.containsKey("$key")){key.setKey(InputConstants.getKey(resetUndo.get("$key")));KeyMapping.resetMapping();minecraft.options.save();}
            if(detail.equals("freelook")){cfg.setToggle(Boolean.parseBoolean(resetUndo.get("$toggle")));cfg.setPerspective(switch(resetUndo.get("$camera")){case "FIRST_PERSON"->1;case "THIRD_PERSON_FRONT"->2;default->3;});cfg.save();}
            resetUndo.clear();UnboxClient.save();notice="Reset undone.";
        }
        init();
    }
    private void refreshSettings(){
        clearContent();if(installedDetail()){installedSettings();return;}if(detail.equals("performance")){initPerformance();return;}
        int rightWidth=Math.max(192,pw/3),x=left+18,w=pw-rightWidth-47,y=bodyTop-scroll;
        List<ModOptions.Option> settings=settingQuery.isBlank()?ModOptions.options(detail,tab):ModOptions.tabs(detail).stream().flatMap(t->ModOptions.options(detail,t).stream()).filter(o->(o.label()+" "+o.key()).toLowerCase(Locale.ROOT).contains(settingQuery.toLowerCase(Locale.ROOT))).distinct().toList();
        if(ClientFeaturePolicy.scope(detail)==ClientFeaturePolicy.Scope.HOST_MANAGED&&minecraft.getSingleplayerServer()==null){settings=List.of();rows.add(new Row(y,"Host controls these settings"));y+=46;}
        if(detail.equals("particles")&&tab.equals("General")&&settingQuery.isBlank()){initParticleOverview(x,y,w);return;}
        if(detail.equals("nickname")){
            rows.add(new Row(y,"Local display name"));
            EditBox name=body(new EditBox(font,x+w/2,y+13,w/2-95,22,PanelStyle.text("Local nickname")));name.setMaxLength(16);name.setValue(LocalNickname.get());
            body(new Action(x+w-83,y+9,72,27,"Apply",()->{try{LocalNickname.set(name.getValue());notice="Nickname saved. Press F5 to view your nameplate.";}catch(IllegalArgumentException e){notice=e.getMessage();}}));y+=52;
            rows.add(new Row(y,"Visible to you only. Leave blank to use your account name."));y+=46;
        }
        for(var o:settings){
            rows.add(new Row(y,o.label(),optionAvailable(o)));int cx=x+w/2,cw=w/2-12;
            switch(o.kind()){
                case "text","decimal" -> {EditBox box=body(new EditBox(font,cx,y+12,cw-56,22,PanelStyle.text(o.label())));box.setMaxLength(512);box.setValue(optionValue(o));box.setTextColor(INK);box.setBordered(false);box.addFormatter((v,i)->PanelStyle.text(v).getVisualOrderText());body(new Action(cx+cw-50,y+9,50,27,"Apply",()->{UnboxClient.set(o.key(),box.getValue());UnboxClient.save();notice=PvpSettings.notice(detail);refreshSettings();}));}
                case "keybind" -> body(new Action(cx,y+9,cw,27,recordingOption==o?"Press a key...":InputConstants.getKey(optionValue(o)).getDisplayName().getString(),()->{recordingOption=o;notice="Press a key. Esc cancels. Delete clears.";}));
                case "icon" -> body(new Action(cx,y+9,cw,27,"Edit icon and frames",()->PvpSettings.openIcon(o.key(),this)));

                case "toggle" -> {Action a=body(new Action(x+w-59,y+10,44,23,o.label(),()->{UnboxClient.set(o.key(),!Boolean.parseBoolean(optionValue(o)));UnboxClient.save();refreshSettings();}));a.option=o;}
                case "slider" -> body(new Slider(cx,y+9,cw,27,o));
                case "choice" -> body(new Choice(cx,y+9,cw,27,o));
                case "color" -> {EditBox box=body(new EditBox(font,cx+27,y+15,cw-32,19,PanelStyle.text(o.label()+" hex RGB")));box.addFormatter((v,i)->PanelStyle.text(v).getVisualOrderText());box.setBordered(false);box.setTextShadow(false);box.setMaxLength(7);box.setTextColor(INK);box.setValue(optionValue(o));box.setResponder(v->{boolean valid=v.matches("#[0-9a-fA-F]{6}");box.setTextColor(valid?INK:0xff933814);if(valid){UnboxClient.set(o.key(),v.toUpperCase(Locale.ROOT));UnboxClient.save();}});
                    Action swatch=body(new Action(cx,y+10,21,24,"Choose "+o.label(),()->{colorKey=o;initColor();}));swatch.option=o;}
            }for(var widget:content)if(widget.getY()>=y&&widget.getY()<y+46){widget.active=optionAvailable(o);if(widget instanceof EditBox box&&!widget.active)box.setTextColor(0xff606060);}y+=46;
        }
        if(settingQuery.isBlank()&&detail.equals("crosshair")&&tab.equals("Presets")){
            int cell=(w-16)/4;for(int i=0;i<CrosshairPattern.PRESETS.length;i++){int index=i;body(new Preset(x+(i%4)*(cell+4),y+(i/4)*88,cell,80,index));}y+=180;
        }
        if(settingQuery.isBlank()&&detail.equals("crosshair")&&tab.equals("Canvas")){
            body(new Canvas(left+30,y+10));y+=217;
            body(new Action(left+30,y,82,26,"Clear canvas",()->{rememberCanvas();UnboxClient.set("crosshair.pixels","0".repeat(225));UnboxClient.save();}));
            body(new Action(left+120,y,82,26,"Copy design",()->{minecraft.keyboardHandler.setClipboard(CrosshairPattern.share());notice="Crosshair copied";}));
            body(new Action(left+210,y,82,26,"Paste design",()->{rememberCanvas();notice=CrosshairPattern.importCode(minecraft.keyboardHandler.getClipboard())?"Crosshair imported":"Invalid Unbox crosshair code";}));
            body(new Action(left+300,y,65,26,"Undo",()->{if(!canvasUndo.isEmpty()){UnboxClient.set("crosshair.pixels",canvasUndo.pop());UnboxClient.set("crosshair.shape","Custom");UnboxClient.save();notice="Stroke undone";}}));y+=40;
        }
        if(settingQuery.isBlank()&&(detail.equals("zoom")||detail.equals("freelook")||detail.equals("minimap")||detail.equals("freecam")||detail.equals("veinminer")||detail.equals("building")||detail.equals("variants")||detail.equals("ghast"))){
            KeyMapping key=detail.equals("zoom")?UnboxClient.zoomKey:detail.equals("minimap")?UnboxClient.mapKey:detail.equals("freecam")?FreecamController.key():detail.equals("veinminer")?SurvivalHostMods.key():detail.equals("freelook")?freelookKey():ClientIntegrations.key(detail);
            if(key!=null){rows.add(new Row(y,"Keybind"));Action b=body(new Action(x+w/2,y+9,w/2-12,27,"Change keybind",()->{recording=key;notice="Press a key. Esc cancels. Delete clears.";}));b.key=key;y+=46;}
        }
        if(settingQuery.isBlank()&&detail.equals("freelook")){
            var cfg=Freelook.config;
            rows.add(new Row(y,"Activation"));Action mode=body(new Action(x+w/2,y+9,w/2-12,27,cfg.isToggle()?"Toggle":"Hold",()->{cfg.setToggle(!cfg.isToggle());cfg.save();UnboxClient.set("freelook.mode",cfg.isToggle()?"Toggle":"Hold");UnboxClient.save();refreshSettings();}));y+=46;
            rows.add(new Row(y,"Camera"));body(new Action(x+w/2,y+9,w/2-12,27,cfg.getPerspective().name().replace('_',' '),()->{cfg.nextPerspective();cfg.save();UnboxClient.set("freelook.camera",cfg.getPerspective().name());UnboxClient.save();refreshSettings();}));y+=46;
        }
        if(settingQuery.isBlank()&&detail.equals("freecam")){
            body(new Action(x,y+9,w,27,"Freecam settings",()->openIntegratedSettings("freecam"))).active=FreecamController.available();y+=46;
        }
        if(settingQuery.isBlank()&&detail.equals("spatial")){
            body(new Action(x,y+9,w,27,"Advanced Spatial GUI settings",()->openIntegratedSettings("spatial"))).active=ClientIntegrations.available("spatial");y+=46;
        }
        if(settingQuery.isBlank()&&detail.equals("ghast")){
            body(new Action(x,y+9,w,27,"Call Happy Ghast",()->{notice=HappyGhastRecall.request();if(notice.isEmpty())minecraft.setScreen(null);})).active=HappyGhastRecall.canCall();y+=46;
        }
        if(settingQuery.isBlank()&&detail.equals("resources")){
            body(new Action(x,y+9,w,27,"Browse resource packs",()->notice=ClientIntegrations.openResources(this))).active=ClientIntegrations.active("resources");y+=46;
        }
        if(settingQuery.isBlank()&&detail.equals("inventory")){
            rows.add(new Row(y,"Keybinds and sorting rules"));
            body(new Action(x+w/2,y+9,w/2-12,27,"Advanced settings",()->openIntegratedSettings("inventory"))).active=SurvivalClientMods.available("inventory");y+=46;
        }
        if(PvpSettings.supports(detail)){notice=PvpSettings.notice(detail);if(settings.isEmpty()){rows.add(new Row(y,tab.equals("Keys")?"No key bindings in this module.":"This module has no additional options."));y+=46;}}
        maxScroll=Math.max(0,y+scroll-bodyBottom);scroll=Math.clamp(scroll,0,maxScroll);updateVisibility();
    }
    private void initParticleOverview(int x,int y,int w){
        var density=ModOptions.slider("particles.density","Density %",100,0,100);rows.add(new Row(y,"Overall density"));body(new Slider(x+w/2,y+9,w/2-12,27,density));y+=56;
        String[] titles={"Critical","Smoke","Flames","Portal","Explosions","Block","Potion","Water","Enchant","Hearts","Lava","Snow","Clouds","Totem"};
        int cw=(w-10)/2;for(int i=0;i<titles.length;i++){String title=titles[i];String family=ModOptions.family(title);int px=x+(i%2)*(cw+10),py=y+(i/2)*44;
            Action name=body(new Action(px,py,cw-53,36,"Edit "+title,()->{UnboxClient.set("particles.family",title);tab="Types";scroll=0;init();}));name.display=title+"  ›";
            var o=ModOptions.toggle("particles."+family,title,true);Action toggle=body(new Action(px+cw-49,py+6,44,23,title,()->{UnboxClient.set(o.key(),!Boolean.parseBoolean(optionValue(o)));UnboxClient.save();}));toggle.option=o;
        }
        y+=((titles.length+1)/2)*44;maxScroll=Math.max(0,y+scroll-bodyBottom);scroll=Math.clamp(scroll,0,maxScroll);updateVisibility();
    }
    private KeyMapping freelookKey(){for(KeyMapping key:minecraft.options.keyMappings)if(key.getName().equals("freelook.key.activate"))return key;return null;}
    private void initPerformance(){
        int y=bodyTop-scroll;
        body(new Action(left+18,y+6,220,28,"Open performance tester",()->minecraft.setScreen(new PerformanceScreen(this))));y+=46;
        for(String id:List.of("sodium","lithium","immediatelyfast","entityculling","ferritecore","dynamic_fps")){
            var mod=Platform.mod(id);
            rows.add(new Row(y,mod==null?id:mod.name()));
            body(new Action(left+pw/2,y+9,pw/2-33,27,mod==null?"Not installed":mod.version(),()->{})).active=false;y+=46;
        }
        body(new Action(left+18,y+6,180,28,"Open video settings",this::openVideoSettings));y+=46;
        maxScroll=Math.max(0,y+scroll-bodyBottom);updateVisibility();
    }
    private void openVideoSettings(){
        // Sodium 0.8.9 exposes this factory; use its own controls instead of duplicating engine options.
        if(Platform.loaded("sodium")){
            try{var factory=Class.forName("net.caffeinemc.mods.sodium.client.gui.VideoSettingsScreen").getMethod("createScreen",Screen.class);minecraft.setScreen((Screen)factory.invoke(null,this));return;}
            catch(ReflectiveOperationException e){System.err.println("[Unbox] Sodium settings unavailable: "+e.getMessage());}
        }
        minecraft.setScreen(new VideoSettingsScreen(this,minecraft,minecraft.options));
    }
    private ModOptions.Option colorKey;private String colorBefore;private int colorR,colorG,colorB;private float hue,saturation,brightness;private boolean colorSync;private EditBox hexField;private ModOptions.Option numberKey;private EditBox numberField;private String numberError="";
    private void initColor(){
        colorBefore=optionValue(colorKey);syncColor(colorBefore);clearWidgets();content.clear();rows.clear();
        int x=left+pw/2-215,y=top+78;
        addRenderableWidget(new ColorPlane(x,y+48,300,190));
        var hueOption=ModOptions.slider("","Hue",0,0,360);Slider hs=new Slider(x,y+252,300,27,hueOption);hs.getter=()->Math.round(hue*360);hs.setter=v->{hue=v/360f;applyHsv();};addRenderableWidget(hs);
        hexField=addRenderableWidget(new EditBox(font,x+320,y+49,100,22,PanelStyle.text("Hex color")));hexField.setBordered(false);hexField.setTextColor(INK);hexField.addFormatter((v,i)->PanelStyle.text(v).getVisualOrderText());hexField.setMaxLength(7);hexField.setValue(colorBefore);hexField.setResponder(v->{if(colorSync)return;boolean valid=v.matches("#[0-9a-fA-F]{6}");hexField.setTextColor(valid?INK:0xff933814);if(valid){syncColor(v);UnboxClient.set(colorKey.key(),v.toUpperCase(Locale.ROOT));}});
        String[] swatches={"#FFFFFF","#78E4B0","#7DC8FF","#BCA2FF","#FFAD85","#F4768B","#191E24","#000000"};
        for(int i=0;i<swatches.length;i++){String c=swatches[i];Action a=button(x+320+(i%2)*54,y+88+(i/2)*34,46,26,c,()->{syncColor(c);UnboxClient.set(colorKey.key(),c);syncHex();});a.swatch=Integer.parseInt(c.substring(1),16)|0xff000000;}
        button(x,y+306,100,28,"Cancel",()->{UnboxClient.set(colorKey.key(),colorBefore);UnboxClient.save();colorKey=null;init();});
        button(x+326,y+306,100,28,"Done",()->{UnboxClient.save();colorKey=null;init();}).accent=true;
    }
    private void syncColor(String value){int rgb=Integer.parseInt(value.substring(1),16);colorR=rgb>>16;colorG=(rgb>>8)&255;colorB=rgb&255;float[] hsv=java.awt.Color.RGBtoHSB(colorR,colorG,colorB,null);hue=hsv[0];saturation=hsv[1];brightness=hsv[2];}
    private void syncHex(){if(hexField!=null){colorSync=true;hexField.setValue(ClientHud.value(colorKey.key(),"#FFFFFF"));hexField.setTextColor(INK);colorSync=false;}}
    private void applyHsv(){int rgb=java.awt.Color.HSBtoRGB(hue,saturation,brightness);UnboxClient.set(colorKey.key(),String.format(Locale.ROOT,"#%06X",rgb&0xffffff));syncHex();}
    private void initNumber(ModOptions.Option o){numberKey=o;numberError="";clearWidgets();content.clear();rows.clear();int x=left+pw/2-150,y=top+ph/2-50;
        numberField=addRenderableWidget(new EditBox(font,x,y,300,28,PanelStyle.text("Value")));numberField.addFormatter((v,i)->PanelStyle.text(v).getVisualOrderText());numberField.setMaxLength(8);numberField.setValue(optionValue(o));setInitialFocus(numberField);
        button(x,y+65,100,28,"Cancel",()->{numberKey=null;init();});button(x+200,y+65,100,28,"Apply value",this::applyNumber).accent=true;
    }
    private void applyNumber(){try{int value=Integer.parseInt(numberField.getValue());if(value<numberKey.min()||value>numberKey.max())throw new NumberFormatException();UnboxClient.set(numberKey.key(),value);UnboxClient.save();numberKey=null;init();}catch(NumberFormatException e){numberError="Enter a whole number from "+numberKey.min()+" to "+numberKey.max()+".";}}
    private void updateVisibility(){for(var w:content)w.visible=w.getBottom()>bodyTop&&w.getY()<bodyBottom;}
    private Action button(int x,int y,int w,int h,String text,Runnable action){return addRenderableWidget(new Action(x,y,w,h,text,action));}
    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta){if(!editing){if(minecraft.level==null)extractPanorama(g,delta);extractBlurredBackground(g);}}
    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
        if(!editing&&detail.isEmpty()){long now=System.nanoTime();double dt=scrollFrame==0?0:Math.min(.05,(now-scrollFrame)/1e9);scrollFrame=now;targetScroll=Math.clamp(targetScroll,0,maxScroll);visualScroll+=(targetScroll-visualScroll)*(1-Math.exp(-dt*18));int next=(int)Math.round(visualScroll);if(next!=scroll){int shift=scroll-next;scroll=next;for(var widget:content)widget.setY(widget.getY()+shift);updateVisibility();}}
        int sw=minecraft.getWindow().getGuiScaledWidth(),sh=minecraft.getWindow().getGuiScaledHeight();
        // Place HUD behind the floating settings window; controls always win overlapping input.
        for(String id:ClientHud.IDS){if(minecraft.player==null)continue;if(!editing&&(!detail.isEmpty()||!UnboxClient.enabled(id)))continue;var b=ClientHud.bounds(id,sw,sh,true);ClientHud.draw(g,id,b.x(),b.y(),true);if(!editing&&colorKey==null&&b.contains(mx,my)&&!overPanel(mx,my)){PanelStyle.outline(g,b.x()-2,b.y()-2,b.w()+4,b.h()+4,0xffffffff);}}

        float opacity=1;renderedOpacity=opacity;
        g.pose().pushMatrix();g.pose().scale(menuScale);g.pose().translate(0,menuOffsetY());PanelStyle.opacity(opacity);
        try{for(var child:children())if(child instanceof EditBox box)box.setAlpha(opacity);renderPanel(g,(int)(mx/menuScale),(int)(my/menuScale-menuOffsetY()),delta);}
        finally{PanelStyle.opacity(1);g.pose().popMatrix();}
        if(dragging&&!editing){var b=ClientHud.bounds(selected,sw,sh,true);ClientHud.draw(g,selected,b.x(),b.y(),true);PanelStyle.outline(g,b.x()-2,b.y()-2,b.w()+4,b.h()+4,0xffffffff);}
    }
    private boolean overPanel(double x,double y){return !editing&&x>=left*menuScale&&x<=(left+pw)*menuScale&&y>=(top+menuOffsetY())*menuScale&&y<=(top+ph+menuOffsetY())*menuScale;}
    private void renderPanel(GuiGraphicsExtractor g,int mx,int my,float delta){
        if(editing){renderEditor(g);super.extractRenderState(g,mx,my,delta);return;}
        PanelStyle.round(g,left,top,pw,ph,12,PAPER);
        if(numberKey!=null){int x=left+pw/2-150,y=top+ph/2-50;PanelStyle.label(g,numberKey.label(),x,y-32,INK);PanelStyle.label(g,numberError.isEmpty()?numberKey.min()+" - "+numberKey.max():numberError,x,y+42,numberError.isEmpty()?MUTED:0xff933814);super.extractRenderState(g,mx,my,delta);return;}
        if(colorKey!=null){
            int x=left+pw/2-215,y=top+78;PanelStyle.label(g,colorKey.label().toUpperCase(Locale.ROOT),x,y,INK);PanelStyle.label(g,"Saturation / Brightness",x,y+29,MUTED);PanelStyle.label(g,"HEX",x+320,y+29,MUTED);PanelStyle.label(g,"Hue",x,y+237,MUTED);
            PanelStyle.round(g,x+320,y+238,104,40,5,ClientHud.color(colorKey.key(),colorKey.fallback()));PanelStyle.label(g,"Drag to choose a color. Changes preview immediately.",x,y+287,MUTED);super.extractRenderState(g,mx,my,delta);return;
        }
        if(detail.isEmpty()){
            // Original Unbox monogram; the Feather brand and assets are not shipped.
            PanelStyle.icon(g,"logo",left+14,top+9,38,INK);
            PanelStyle.label(g,"UNBOX",left+55,top+14,INK);PanelStyle.label(g,"CLIENT MODS",left+55,top+29,MUTED);
            PanelStyle.round(g,left+pw-218,top+62,200,29,6,FIELD);
            if(content.isEmpty())PanelStyle.center(g,"No matching mods",width/2,top+180,MUTED);
        }else {
            modIcon(g,detail,left+83,top+16,24);PanelStyle.label(g,detailMod().title().toUpperCase(Locale.ROOT),left+118,top+16,INK);PanelStyle.label(g,detailMod().hint(),left+118,top+32,MUTED);
            if(!detail.equals("performance")&&!installedDetail())PanelStyle.round(g,left+pw-205,top+60,187,29,5,FIELD);
            int rightWidth=Math.max(192,pw/3),rowWidth=detail.equals("performance")?pw-36:pw-rightWidth-47;
            g.enableScissor(left+17,bodyTop,left+pw-17,bodyBottom);
            for(Row row:rows){String rowLabel=row.label;if(PvpSettings.supports(detail)||installedDetail())while(rowLabel.length()>1&&font.width(PanelStyle.text(rowLabel))>rowWidth/2-24)rowLabel=rowLabel.substring(0,rowLabel.length()-2)+"…";PanelStyle.label(g,rowLabel,left+30,row.y+16,row.active?INK:0xff606060);}
            g.disableScissor();
            if(!detail.equals("performance"))renderPreview(g,left+pw-rightWidth-18,bodyTop,rightWidth,bodyBottom-bodyTop);
        }
        if(maxScroll>0){int h=bodyBottom-bodyTop,thumb=Math.max(24,h*h/(h+maxScroll));PanelStyle.round(g,detail.isEmpty()?left+pw-8:left+pw-Math.max(192,pw/3)-30,bodyTop+(h-thumb)*scroll/maxScroll,3,thumb,1,0xff777777);}
        String footer=!notice.isEmpty()?notice:!ModuleBindings.reason(detail).isEmpty()?ModuleBindings.reason(detail):recording!=null?"Press a key. Esc cancels. Delete clears.":detail.isEmpty()?"Right Shift to close":"Saved automatically   ·   Click a number to type";
        PanelStyle.label(g,footer,left+19,top+ph-19,MUTED);
        for(var child:children()){
            if(!(child instanceof AbstractWidget renderable))continue;
            boolean clipped=content.contains(renderable);
            if(clipped)g.enableScissor(left+16,bodyTop,left+pw-12,bodyBottom);
            renderable.extractRenderState(g,mx,my,delta);
            if((renderable==search||renderable==settingSearch)&&renderable instanceof EditBox input && input.getValue().isEmpty()&&!input.isFocused())
                PanelStyle.label(g,input==search?"Search mods...":"Search settings...",input.getX(),input.getY(),MUTED);
            if(clipped)g.disableScissor();
        }
        if(expandedChoice!=null){int x=expandedChoice.getX(),y=dropdownY(),w=expandedChoice.getWidth();PanelStyle.round(g,x-3,y-3,w+6,expandedChoice.option.choices().length*24+6,6,0xffeeeeee);for(int i=0;i<expandedChoice.option.choices().length;i++){boolean hover=mx>=x&&mx<x+w&&my>=y+i*24&&my<y+(i+1)*24;if(i==dropdownIndex||hover)PanelStyle.round(g,x,y+i*24,w,24,4,0x36a0a0a0);PanelStyle.label(g,expandedChoice.option.choices()[i],x+10,y+i*24+7,INK);}}
    }
    private int dropdownY(){return Math.min(expandedChoice.getY()+expandedChoice.getHeight()+3,top+ph-expandedChoice.option.choices().length*24-12);}
    private void renderPreview(GuiGraphicsExtractor g,int x,int y,int w,int h){
        PanelStyle.round(g,x,y,w,h,8,0x4effffff);PanelStyle.label(g,detail.equals("crosshair")||detail.equals("chat")||detail.equals("particles")||detail.equals("scoreboard")||ClientHud.IDS.contains(detail)?"LIVE PREVIEW":"ABOUT",x+15,y+15,MUTED);
        if(detail.equals("armor")&&minecraft.level==null){PanelStyle.center(g,"Join a world to preview equipment",x+w/2,y+85,MUTED);return;}
        if(detail.equals("crosshair")){int cy=y+108;int[] scene={0xff56664c,0xffd7d0be,0xff172231};g.fillGradient(x+12,y+43,x+w-12,y+177,scene[previewScene],PanelStyle.mix(scene[previewScene],0xff000000,.25f));UnboxClient.drawCrosshair(g,x+w/2,cy);PanelStyle.center(g,"Click preview to change contrast",x+w/2,y+191,MUTED);PanelStyle.center(g,ClientHud.value("crosshair.shape","Cross"),x+w/2,y+216,INK);}
        else if(detail.equals("scoreboard")){
            int sx=x+22,sy=y+55,sw=w-44;
            if(ScoreboardAppearance.showTitle()){PanelStyle.fill(g,sx,sy,sx+sw,sy+20,ScoreboardAppearance.background(true));PanelStyle.hudCenter(g,"SURVIVAL",sx+sw/2,sy+6,ScoreboardAppearance.text(true,false),ScoreboardAppearance.shadow());}
            String[] sample={"Day", "Players", "Builds"};String[] scores={"28", "4", "12"};
            for(int i=0;i<3;i++){int yy=sy+20+i*18;PanelStyle.fill(g,sx,yy,sx+sw,yy+18,ScoreboardAppearance.background(false));PanelStyle.hudLabel(g,sample[i],sx+6,yy+5,ScoreboardAppearance.text(false,false),ScoreboardAppearance.shadow());if(ScoreboardAppearance.showScores())PanelStyle.hudLabel(g,scores[i],sx+sw-22,yy+5,ScoreboardAppearance.text(false,true),ScoreboardAppearance.shadow());}
            PanelStyle.label(g,"Example server scoreboard",sx,sy+93,MUTED);
        }
        else if(detail.equals("particles")){
            String family="particles."+ModOptions.particleFamily();int density=UnboxClient.number("particles.density",100,0,100)*UnboxClient.number(family+".density",100,0,100)/100;int count=ClientHud.flag(family,true)?density*28/100:0;
            float time=(System.nanoTime()%20_000_000_000L)/1e9f;int size=Math.max(1,UnboxClient.number(family+".size",100,25,200)/40);int color=ClientHud.flag(family+".tint",false)?ClientHud.color(family+".color","#FFFFFF"):FOCUS;
            for(int i=0;i<count;i++){float phase=(time/(UnboxClient.number(family+".lifetime",100,25,200)/50f)+i*.137f)%1;int px=x+25+(i*43)%Math.max(1,w-50),py=y+125-(int)(phase*65);PanelStyle.round(g,px,py,size,size,size/2,((int)((1-phase)*220*UnboxClient.number(family+".opacity",100,0,100)/100f)<<24)|(color&0xffffff));}
            PanelStyle.label(g,"Sample · "+ClientHud.value("particles.family","Critical"),x+13,y+150,INK);PanelStyle.label(g,"New particles use these settings.",x+13,y+172,MUTED);
        }
        else if(installedDetail()){
            var entry=ModLibrary.find(detail.substring(10));if(!ModLibrary.draw(g,entry.id(),x+w/2-32,y+48,64))PanelStyle.icon(g,"mods",x+w/2-24,y+48,48,MUTED);
            int lineY=y+125;String line="";for(String word:entry.description().replace('\n',' ').split(" ")){if(PanelStyle.width(line+word)>w-26&&!line.isEmpty()){if(lineY>y+h-30)break;PanelStyle.label(g,line,x+13,lineY,MUTED);lineY+=15;line="";}line+=word+" ";}if(lineY<=y+h-30)PanelStyle.label(g,fit(line,w-26),x+13,lineY,MUTED);
        }
        else if(ClientHud.IDS.contains(detail)){
            int[] size=ClientHud.size(detail,true);float fit=Math.min(1.8f,Math.min((w-28f)/Math.max(1,size[0]*ClientHud.scale(detail)*ClientHud.unit()),(h-90f)/Math.max(1,size[1]*ClientHud.scale(detail)*ClientHud.unit())));g.enableScissor(x+8,y+36,x+w-8,y+h-38);g.pose().pushMatrix();g.pose().translate(x+(w-size[0]*ClientHud.scale(detail)*ClientHud.unit()*fit)/2f,y+60);g.pose().scale(fit);ClientHud.draw(g,detail,0,0,true);g.pose().popMatrix();g.disableScissor();PanelStyle.label(g,"Click preview to edit HUD layout",x+14,y+h-28,MUTED);
        }else {
            if(!detail.equals("chat"))modIcon(g,detail,x+w/2-16,y+70,32);
            List<String> notes=switch(detail){
                case "particles"->List.of("Changes affect new particles.","Existing particles fade normally.");
                case "inventory"->List.of("Powered by Inventory Profiles Next.","Use inventory buttons to sort.","Advanced: keybinds and sort rules.","These toggles are managed by Unbox.");
                case "mousetweaks"->List.of("Drag across slots to move stacks.","Scroll over items to transfer them.","This switch controls enhanced mouse gestures.");
                case "shulker"->List.of("The host controls this feature.","Hold Shift over a shulker to preview.","Use right-click and scroll to move items.","Both players need this mod installed.");
                case "effectbars"->List.of("Bars show remaining effect duration.","HUD and inventory have separate toggles.");
                case "bookshelf"->List.of("Aim at a chiseled bookshelf slot.","Inspect the book and enchantments.","Server support is needed for remote data.");
                case "resources"->List.of("Browse opens the resource pack screen.","Use its download button for Resourcify.","Downloaded worlds remain separate.");
                case "spatial"->List.of("Open your inventory or a container.","Unbox menus retain their own layout.");
                case "ghast"->List.of("The host controls ridden flight speed.","Saved separately in each world.","Unridden ghasts keep their normal speed.");
                case "building"->List.of("Creative mode only. Host controlled.","Hold the keybind for the build wheel.","Ctrl+Z undoes; Ctrl+Y redoes.","Survival actions are blocked by the host.");
                case "variants"->List.of("Creative mode only.","Hold the keybind and scroll.","Cycle shapes of the same material.","Survival items are never converted.");
                case "gravestones"->List.of("The host controls this feature.","Mine your named stone to reclaim.","Contents survive world reloads.","Inventory, armor and offhand.");
                case "dynamiclight"->List.of("Powered by Wick · MIT license.","Held and dropped lights glow.","Visual effect only.");
                case "veinminer"->List.of("Powered by VeinMiner.","Press your key to toggle mining.","The host controls mining rules.","Guests can change their own key.");
                case "fallingtree"->List.of("Powered by FallingTree.","Use an axe on a tree trunk.","The host controls felling rules.","Tool durability still applies.");
                case "items"->List.of("Powered by ItemPhysic Lite.","Items rotate and rest on the ground.","Pickup stays controlled by the game.");
                case "freecam"->List.of("Use the configured key to toggle.","WASD moves; Space / Shift lifts.","Sprint accelerates; scroll adjusts speed.","Body remains in the world.");
                case "nickname"->List.of("Your nameplate and player list.","Your account identity stays fixed.","Other players see your real name.");
                case "zoom"->List.of("Zoom changes your field of view.","Your movement stays unchanged.");
                case "freelook"->List.of("Uses the installed Freelook mod.","Server restrictions are respected.");
                case "cape"->List.of("Displays existing OptiFine capes.","Official capes keep priority.","Player names are sent to OptiFine.");
                case "sprint"->List.of("Sprints while moving forward.","Hunger and collisions still apply.");
                case "chat"->List.of("Sample messages", "Chat appearance stays personal.");
                default->List.of();};
            for(int i=0;i<notes.size();i++)PanelStyle.label(g,notes.get(i),x+13,y+135+i*17,MUTED);
            if(detail.equals("chat")){int a=UnboxClient.number("chat.opacity",50,0,100)*255/100;g.enableScissor(x+12,y+44,x+w-12,y+126);g.pose().pushMatrix();g.pose().translate(x+12,y+46);float scale=UnboxClient.number("chat.scale",100,50,100)/100f;g.pose().scale(scale);int cw=(int)((w-24)/scale*UnboxClient.number("chat.width",100,20,100)/100f),spacing=12+UnboxClient.number("chat.spacing",0,0,100)/8;String[] sample={"<Alex> Anyone joining?","<Steve> On my way!","Alex joined the game"};for(int i=0;i<3;i++){PanelStyle.fill(g,0,i*spacing,cw,i*spacing+spacing,(a<<24)|(ClientHud.color("chat.color","#000000")&0xffffff));PanelStyle.label(g,sample[i],4,i*spacing+2,((UnboxClient.number("chat.textOpacity",100,10,100)*255/100)<<24)|0xffffff);}g.pose().popMatrix();g.disableScissor();}
        }
    }
    private class Action extends AbstractWidget {
        final PanelStyle.Motion hover=new PanelStyle.Motion();
        final Runnable action;boolean accent,selected,compact;String display="",icon="",module="";ModOptions.Option option;KeyMapping key;int swatch;
        Action(int x,int y,int w,int h,String label,Runnable run){super(x,y,w,h,PanelStyle.text(label));action=run;setTooltip(Tooltip.create(Component.literal(label)));}
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float delta){
            boolean host=ClientFeaturePolicy.scope(module)==ClientFeaturePolicy.Scope.HOST_MANAGED&&minecraft.getSingleplayerServer()==null;
            boolean hostKnown=module.equals("gravestones")?GraveKeeper.hostKnown():SurvivalHostMods.hostKnown();
            boolean on=host?(module.equals("gravestones")?GraveKeeper.hostEnabled():SurvivalHostMods.hostEnabled(module)):!module.isEmpty()&&!module.equals("performance")&&(PvpModules.contains(module)?PvpModules.enabled(module):UnboxClient.enabled(module));
            boolean flag=option!=null&&option.kind().equals("toggle")&&Boolean.parseBoolean(optionValue(option));
            boolean blocked=!module.isEmpty()&&!ClientFeaturePolicy.allowed(module);
            if(compact){
                String state=PvpModules.contains(module)?PvpModules.status(module):blocked?(host&&hostKnown?(on?"Host: enabled":"Host: disabled"):"Unavailable"):(on?"Enabled":"Disabled");
                if(!state.equals(display)){
                    display=state;
                    setTooltip(Tooltip.create(PanelStyle.text(getMessage().getString()+" · "+state)));
                }
                int trackX=getX()+5,trackY=getY()+4;
                int track=blocked?0xff969696:on?SWITCH_ON:0xff808080;
                PanelStyle.round(g,trackX,trackY,28,14,7,track);
                float position=toggleMotions.computeIfAbsent(module,k->new PanelStyle.Motion()).to(on?1:0);
                PanelStyle.round(g,trackX+2+Math.round(12*position),trackY+2,12,10,5,0xffffffff);
                if(isFocused())PanelStyle.outline(g,getX()+2,getY()+1,34,20,FOCUS);
                return;
            }
            int base=selected||!module.isEmpty()?0xaaffffff:0x00ffffff;
            int bg=PanelStyle.mix(base,0xe0ffffff,hover.to(isHoveredOrFocused()?1:0)*.65f);
            if(option!=null&&option.kind().equals("color")){PanelStyle.round(g,getX(),getY(),width,height,4,active?ClientHud.color(option.key(),option.fallback()):PanelStyle.mix(ClientHud.color(option.key(),option.fallback()),0xff20272d,.75f));return;}
            if(swatch!=0){PanelStyle.round(g,getX(),getY(),width,height,5,swatch);return;}
            PanelStyle.round(g,getX(),getY(),width,height,5,bg);
            if(isFocused())PanelStyle.outline(g,getX(),getY(),width,height,FOCUS);
            if(option!=null&&option.kind().equals("toggle")){PanelStyle.round(g,getX()+3,getY()+6,width-6,12,6,flag?SWITCH_ON:0xff808080);PanelStyle.round(g,getX()+5+Math.round((width-20)*toggleMotions.computeIfAbsent(option.key(),k->new PanelStyle.Motion()).to(flag?1:0)),getY()+8,8,8,4,0xffffffff);return;}
            if(!icon.isEmpty()){
                PanelStyle.icon(g,icon,getX()+width/2-7,getY()+height/2-7,14,icon.equals("close")&&isHoveredOrFocused()?0xff943939:selected?FOCUS:MUTED);return;
            }
            String label=option!=null?optionValue(option):key!=null?(recording==key?"Press a key...":key.getTranslatedKeyMessage().getString()):!module.isEmpty()?(module.equals("performance")?"Configure":PvpSettings.supports(module)?PvpModules.status(module):host?(!hostKnown?"Host required":on?"Host: Enabled":"Host: Disabled"):blocked?"Unavailable":on?"Enabled":"Disabled"):display.isEmpty()?getMessage().getString():display;
            PanelStyle.center(g,label,getX()+width/2,getY()+(height-10)/2,active?INK:MUTED);
        }
        @Override public void onClick(MouseButtonEvent e,boolean doubled){if(active)action.run();}
        @Override public boolean keyPressed(KeyEvent e){

            if(e.isConfirmation()&&active){action.run();return true;}return super.keyPressed(e);}
        @Override protected void updateWidgetNarration(NarrationElementOutput out){defaultButtonNarrationText(out);}
    }
    private class Card extends AbstractWidget {
        final PanelStyle.Motion hover=new PanelStyle.Motion();
        final ModOptions.Mod mod;
        Action favorite,toggle;
        Card(int x,int y,int w,int h,ModOptions.Mod mod){super(x,y,w,h,PanelStyle.text(mod.title()));this.mod=mod;}
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float d){
            PanelStyle.round(g,getX(),getY(),width,height,cardRadius,PanelStyle.mix(CARD,CARD_HOVER,hover.to(isHoveredOrFocused()?1:0)));
            String id=mod.id().startsWith("installed:")?mod.id().substring(10):mod.id();
            if(mod.id().startsWith("installed:") && !INSTALLED_ICON_PREVIEW && ModLibrary.cover(g,id,getX(),getY(),width,cardRadius)){
                int labelWidth=width-(toggle==null?14:49);
                String title=fit(mod.title(),labelWidth-12);
                PanelStyle.round(g,getX()+7,getY()+height-25,PanelStyle.width(title)+12,18,6,0xeaffffff);
                PanelStyle.label(g,title,getX()+13,getY()+height-21,INK);
                if(favorite!=null)PanelStyle.round(g,favorite.getX(),favorite.getY(),20,20,7,0xeaffffff);
            }else{
                int logo=Math.max(20,Math.round(width*.42f));
                if(INSTALLED_ICON_PREVIEW && mod.id().startsWith("installed:"))logo=Math.min(logo,48);
                int logoY=getY()+Math.max(7,(height-logo-27)/2);
                modIcon(g,mod.id(),getX()+(width-logo)/2,logoY,logo);
                if(INSTALLED_ICON_PREVIEW && mod.id().startsWith("installed:")){
                    float labelScale=1.35f;
                    g.pose().pushMatrix();g.pose().translate(getX()+width/2,logoY+logo+8);g.pose().scale(labelScale,labelScale);
                    PanelStyle.center(g,fit(mod.title(),(int)((width-12)/labelScale)),0,0,INK);
                    g.pose().popMatrix();
                }else PanelStyle.center(g,fit(mod.title(),width-12),getX()+width/2,logoY+logo+8,INK);
            }
            if(isFocused())PanelStyle.outline(g,getX(),getY(),width,height,FOCUS);
        }
        @Override public boolean isMouseOver(double x,double y){
            return super.isMouseOver(x,y) && (favorite==null||!favorite.isMouseOver(x,y)) && (toggle==null||!toggle.isMouseOver(x,y));
        }
        @Override public void onClick(MouseButtonEvent e,boolean doubled){openDetail(mod.id());}
        @Override public boolean keyPressed(KeyEvent e){if(e.isConfirmation()){openDetail(mod.id());return true;}return super.keyPressed(e);}
        @Override protected void updateWidgetNarration(NarrationElementOutput out){defaultButtonNarrationText(out);}
    }
    private class Preset extends AbstractWidget {
        final int index;Preset(int x,int y,int w,int h,int index){super(x,y,w,h,PanelStyle.text(CrosshairPattern.PRESETS[index]));this.index=index;}
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float d){String pixels=CrosshairPattern.preset(index);boolean selected=ClientHud.value("crosshair.shape","").equals("Custom")&&CrosshairPattern.pixels().equals(pixels);PanelStyle.round(g,getX(),getY(),width,height,7,selected?PanelStyle.mix(FIELD,FOCUS,.35f):isHoveredOrFocused()?0x36a0a0a0:FIELD);int cx=getX()+width/2,cy=getY()+32;for(int py=0;py<15;py++)for(int px=0;px<15;px++)if(pixels.charAt(py*15+px)=='1')PanelStyle.fill(g,cx+(px-7)*2,cy+(py-7)*2,cx+(px-7)*2+2,cy+(py-7)*2+2,INK);PanelStyle.center(g,getMessage().getString(),cx,getY()+height-19,selected?FOCUS:INK);}
        @Override public void onClick(MouseButtonEvent e,boolean d){rememberCanvas();CrosshairPattern.applyPreset(index);notice="Preset applied. Open Canvas to edit.";}
        @Override public boolean keyPressed(KeyEvent e){if(e.isConfirmation()){rememberCanvas();CrosshairPattern.applyPreset(index);return true;}return super.keyPressed(e);}
        @Override protected void updateWidgetNarration(NarrationElementOutput out){defaultButtonNarrationText(out);}
    }
    private class ColorPlane extends AbstractWidget {
        ColorPlane(int x,int y,int w,int h){super(x,y,w,h,PanelStyle.text("Saturation and brightness"));}
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float d){for(int i=0;i<64;i++){int start=getX()+i*width/64,end=getX()+(i+1)*width/64;g.fillGradient(start,getY(),end,getY()+height,java.awt.Color.HSBtoRGB(hue,i/63f,1),0xff000000);}int x=getX()+Math.round(saturation*(width-1)),y=getY()+Math.round((1-brightness)*(height-1));PanelStyle.outline(g,x-4,y-4,9,9,0xff000000);PanelStyle.outline(g,x-3,y-3,7,7,0xffffffff);}
        void update(double x,double y){saturation=(float)Math.clamp((x-getX())/(width-1),0,1);brightness=1-(float)Math.clamp((y-getY())/(height-1),0,1);applyHsv();}
        @Override public void onClick(MouseButtonEvent e,boolean d){update(e.x(),e.y());}
        @Override protected void onDrag(MouseButtonEvent e,double dx,double dy){update(e.x(),e.y());}
        @Override public boolean keyPressed(KeyEvent e){float step=e.hasShiftDown()?.1f:.01f;if(e.key()==GLFW.GLFW_KEY_LEFT||e.key()==GLFW.GLFW_KEY_RIGHT){saturation=Math.clamp(saturation+(e.key()==GLFW.GLFW_KEY_LEFT?-step:step),0,1);applyHsv();return true;}if(e.key()==GLFW.GLFW_KEY_UP||e.key()==GLFW.GLFW_KEY_DOWN){brightness=Math.clamp(brightness+(e.key()==GLFW.GLFW_KEY_UP?step:-step),0,1);applyHsv();return true;}return super.keyPressed(e);}
        @Override protected void updateWidgetNarration(NarrationElementOutput out){defaultButtonNarrationText(out);}
    }
    private class Canvas extends AbstractWidget {
        boolean paint;
        Canvas(int x,int y){super(x,y,195,195,PanelStyle.text("Crosshair canvas"));setTooltip(Tooltip.create(Component.literal("Left-click to draw. Right-click to erase. Drag to paint.")));}
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float d){String p=CrosshairPattern.pixels();for(int y=0;y<15;y++)for(int x=0;x<15;x++){int c=p.charAt(y*15+x)=='1'?ClientHud.color("crosshair.color","#FFFFFF"):x==7||y==7?0xff374a4b:0xff26343b;PanelStyle.fill(g,getX()+x*13,getY()+y*13,getX()+x*13+12,getY()+y*13+12,c);}}
        @Override protected boolean isValidClickButton(net.minecraft.client.input.MouseButtonInfo button){return button.button()==0||button.button()==1;}
        void paint(MouseButtonEvent e){CrosshairPattern.paint((int)(e.x()-getX())/13,(int)(e.y()-getY())/13,paint);}
        @Override public void onClick(MouseButtonEvent e,boolean d){rememberCanvas();int x=(int)(e.x()-getX())/13,y=(int)(e.y()-getY())/13;paint=e.button()==0&&CrosshairPattern.pixels().charAt(y*15+x)!='1';paint(e);}
        @Override protected void onDrag(MouseButtonEvent e,double dx,double dy){if(e.x()>=getX()&&e.y()>=getY())paint(e);}
        @Override public void onRelease(MouseButtonEvent e){UnboxClient.save();}
        @Override protected void updateWidgetNarration(NarrationElementOutput out){defaultButtonNarrationText(out);}
    }
    private class Choice extends AbstractWidget {
        final ModOptions.Option option;
        Choice(int x,int y,int w,int h,ModOptions.Option o){super(x,y,w,h,PanelStyle.text(o.label()));option=o;}
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float d){
            PanelStyle.round(g,getX(),getY(),width,height,5,FIELD);int n=option.choices().length;if(n>3){PanelStyle.center(g,optionValue(option)+"  ...",getX()+width/2,getY()+8,INK);return;}
            for(int i=0;i<n;i++){int x=getX()+i*width/n,w=width/n;boolean selected=optionValue(option).equals(option.choices()[i]);if(selected)PanelStyle.round(g,x+1,getY()+1,w-2,height-2,4,PanelStyle.mix(FIELD,FOCUS,.35f));PanelStyle.center(g,option.choices()[i],x+w/2,getY()+8,selected?INK:MUTED);}
            if(isFocused())PanelStyle.outline(g,getX(),getY(),width,height,FOCUS);
        }
        private void choose(int index){UnboxClient.set(option.key(),option.choices()[Math.floorMod(index,option.choices().length)]);UnboxClient.save();refreshSettings();}
        @Override public void onClick(MouseButtonEvent e,boolean d){if(option.choices().length>3){expandedChoice=this;dropdownIndex=Math.max(0,Arrays.asList(option.choices()).indexOf(optionValue(option)));}else choose(Math.min(option.choices().length-1,(int)(e.x()-getX())*option.choices().length/width));}
        @Override public boolean keyPressed(KeyEvent e){if(e.isConfirmation()&&option.choices().length>3){expandedChoice=this;dropdownIndex=Math.max(0,Arrays.asList(option.choices()).indexOf(optionValue(option)));return true;}int index=Arrays.asList(option.choices()).indexOf(optionValue(option));if(e.key()==GLFW.GLFW_KEY_LEFT){choose(index-1);return true;}if(e.key()==GLFW.GLFW_KEY_RIGHT||e.isConfirmation()){choose(index+1);return true;}return super.keyPressed(e);}
        @Override protected void updateWidgetNarration(NarrationElementOutput out){defaultButtonNarrationText(out);}
    }
    private class Slider extends AbstractWidget {
        final ModOptions.Option option;IntSupplier getter;IntConsumer setter;
        Slider(int x,int y,int w,int h,ModOptions.Option o){super(x,y,w,h,PanelStyle.text(o.label()));option=o;setTooltip(Tooltip.create(Component.literal("Drag or use arrow keys. Click the number to type. Right-click to reset.")));getter=()->UnboxClient.number(o.key(),Integer.parseInt(o.fallback()),o.min(),o.max());setter=v->{UnboxClient.set(o.key(),v);};}
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float d){int span=width-43,cy=getY()+height/2,n=getter.getAsInt(),px=getX()+(n-option.min())*span/(option.max()-option.min());if(option.label().equals("Hue")){for(int i=0;i<span;i++)PanelStyle.fill(g,getX()+i,cy-4,getX()+i+1,cy+4,java.awt.Color.HSBtoRGB(i/(float)span,1,1));}else {PanelStyle.round(g,getX(),cy-2,span,4,2,MUTED);PanelStyle.round(g,getX(),cy-2,Math.max(1,px-getX()),4,2,FOCUS);}PanelStyle.round(g,px-4,cy-5,8,10,4,0xffffffff);PanelStyle.round(g,getX()+width-37,getY()+1,37,height-2,4,FIELD);PanelStyle.center(g,""+n,getX()+width-18,getY()+8,INK);if(isFocused())PanelStyle.outline(g,getX()-3,getY(),width+6,height,FOCUS);}
        private void update(double x){int n=option.min()+(int)Math.round(Math.clamp((x-getX())/(width-43),0,1)*(option.max()-option.min()));setter.accept(n);}
        @Override public void onClick(MouseButtonEvent e,boolean d){if(!option.key().isEmpty()&&e.x()>=getX()+width-38)initNumber(option);else update(e.x());}
        @Override protected void onDrag(MouseButtonEvent e,double dx,double dy){update(e.x());}
        @Override public void onRelease(MouseButtonEvent e){UnboxClient.save();}
        @Override public boolean keyPressed(KeyEvent e){int n=getter.getAsInt();if(e.key()==GLFW.GLFW_KEY_LEFT||e.key()==GLFW.GLFW_KEY_RIGHT){setter.accept(Math.clamp(n+(e.key()==GLFW.GLFW_KEY_LEFT?-1:1),option.min(),option.max()));UnboxClient.save();return true;}if(e.key()==GLFW.GLFW_KEY_HOME||e.key()==GLFW.GLFW_KEY_END){setter.accept(e.key()==GLFW.GLFW_KEY_HOME?option.min():option.max());UnboxClient.save();return true;}return super.keyPressed(e);}
        @Override protected void updateWidgetNarration(NarrationElementOutput out){defaultButtonNarrationText(out);}
    }
    private void startEditor(){if(minecraft.player==null)return;editing=true;init();}
    private void renderEditor(GuiGraphicsExtractor g){
        PanelStyle.center(g,"Edit HUD · Esc to save and close",width/2,23,PanelStyle.TEXT);
        PanelStyle.center(g,"Drag to move · Corner to resize · Arrows to nudge",width/2,38,PanelStyle.MUTED);
        for(String id:ClientHud.IDS){var b=ClientHud.bounds(id,width,height,true);int c=id.equals(selected)?0xffffffff:0x88ffffff;PanelStyle.outline(g,b.x()-2,b.y()-2,b.w()+4,b.h()+4,c);PanelStyle.fill(g,b.x()+b.w()-3,b.y()+b.h()-3,b.x()+b.w()+4,b.y()+b.h()+4,c);PanelStyle.label(g,ModOptions.mod(id).title(),b.x(),b.y()+b.h()+5,c);}
        if(dragging&&snap){PanelStyle.fill(g,width/2,45,width/2,height-48,0x3086aaff);PanelStyle.fill(g,0,height/2,width,height/2+1,0x3086aaff);}

    }
    @Override public boolean mouseClicked(MouseButtonEvent e,boolean doubled){
        if(expandedChoice!=null){var input=scaledMouse(e);int x=expandedChoice.getX(),y=dropdownY(),index=(int)(input.y()-y)/24;Choice choice=expandedChoice;expandedChoice=null;if(input.x()>=x&&input.x()<x+choice.getWidth()&&input.y()>=y&&index<choice.option.choices().length)choice.choose(index);return true;}
        if(!editing&&detail.isEmpty()&&!overPanel(e.x(),e.y())&&colorKey==null&&recording==null&&e.button()==0){for(String id:ClientHud.IDS.reversed()){if(!UnboxClient.enabled(id)||ClientHud.flag(id+".locked",false))continue;var b=ClientHud.bounds(id,minecraft.getWindow().getGuiScaledWidth(),minecraft.getWindow().getGuiScaledHeight(),true);if(b.contains(e.x(),e.y())){selected=id;dragging=true;resizing=false;dragX=(int)e.x()-b.x();dragY=(int)e.y()-b.y();return true;}}}
        e=scaledMouse(e);
        if(!editing&&colorKey==null&&numberKey==null&&!detail.isEmpty()){int rw=Math.max(192,pw/3),px=left+pw-rw-18;if(e.x()>=px&&e.x()<=px+rw&&e.y()>=bodyTop&&e.y()<=bodyBottom){if(detail.equals("crosshair")){previewScene=(previewScene+1)%3;return true;}if(ClientHud.IDS.contains(detail)){startEditor();return true;}}}
        if(editing&&e.button()==0){for(String id:ClientHud.IDS.reversed()){if(ClientHud.flag(id+".locked",false))continue;var b=ClientHud.bounds(id,width,height,true);if(new ClientHud.Bounds(b.x()-3,b.y()-3,b.w()+9,b.h()+9).contains(e.x(),e.y())){selected=id;dragging=true;resizing=e.x()>b.x()+b.w()-8&&e.y()>b.y()+b.h()-8;dragX=(int)e.x()-b.x();dragY=(int)e.y()-b.y();return true;}}}
        if(recording!=null){recording=null;notice="Keybind unchanged.";}
        if(!editing&&colorKey==null&&numberKey==null&&e.button()==1&&e.y()>=bodyTop&&e.y()<bodyBottom){for(var widget:content){if(!widget.isMouseOver(e.x(),e.y()))continue;ModOptions.Option o=widget instanceof Slider v?v.option:widget instanceof Choice v?v.option:widget instanceof Action v?v.option:null;if(o!=null){if(PvpSettings.owns(o.key())){PvpSettings.resetOption(o);notice=PvpSettings.notice(detail);refreshSettings();return true;}UnboxClient.CONFIG.remove(o.key());UnboxClient.save();notice=o.label()+" reset to default.";refreshSettings();return true;}}}
        for(var w:content)if(w.isMouseOver(e.x(),e.y())&&(e.y()<bodyTop||e.y()>bodyBottom))return false;
        return super.mouseClicked(e,doubled);
    }
    @Override public boolean mouseDragged(MouseButtonEvent e,double dx,double dy){
        if(!editing&&dragging){int sw=minecraft.getWindow().getGuiScaledWidth(),sh=minecraft.getWindow().getGuiScaledHeight();var b=ClientHud.bounds(selected,sw,sh,true);UnboxClient.set(selected+".x",Math.round(Math.clamp((int)e.x()-dragX,0,Math.max(0,sw-b.w()))/ClientHud.unit()));UnboxClient.set(selected+".y",Math.round(Math.clamp((int)e.y()-dragY,0,Math.max(0,sh-b.h()))/ClientHud.unit()));return true;}
        e=scaledMouse(e);dx/=menuScale;dy/=menuScale;
        if(editing&&dragging){var b=ClientHud.bounds(selected,width,height,true);if(resizing){int current=UnboxClient.number(selected+".scale",100,50,200);int n=(int)Math.round(current*Math.max((e.x()-b.x())/Math.max(1,b.w()),(e.y()-b.y())/Math.max(1,b.h())));UnboxClient.set(selected+".scale",Math.clamp(n,50,200));}
            else moveHud((int)e.x()-dragX,(int)e.y()-dragY);return true;}return super.mouseDragged(e,dx,dy);
    }
    private void moveHud(int x,int y){var b=ClientHud.bounds(selected,width,height,true);if(snap){x=Math.round(x/4f)*4;y=Math.round(y/4f)*4;if(Math.abs(x+b.w()/2-width/2)<7)x=(width-b.w())/2;if(Math.abs(y+b.h()/2-height/2)<7)y=(height-b.h())/2;}UnboxClient.set(selected+".x",Math.round(Math.clamp(x,0,Math.max(0,width-b.w()))/ClientHud.unit()));UnboxClient.set(selected+".y",Math.round(Math.clamp(y,0,Math.max(0,height-b.h()))/ClientHud.unit()));}
    @Override public boolean mouseReleased(MouseButtonEvent e){if(dragging&&!editing)UnboxClient.save();dragging=false;resizing=false;return super.mouseReleased(scaledMouse(e));}
    private MouseButtonEvent scaledMouse(MouseButtonEvent e){return new MouseButtonEvent(e.x()/menuScale,e.y()/menuScale-menuOffsetY(),e.buttonInfo());}
    @Override public boolean mouseScrolled(double x,double y,double horizontal,double vertical){if(expandedChoice!=null){dropdownIndex=Math.clamp(dropdownIndex-(int)vertical,0,expandedChoice.option.choices().length-1);return true;}x/=menuScale;y=y/menuScale-menuOffsetY();if(!editing&&colorKey==null&&numberKey==null&&x>=left&&x<=left+pw&&y>=bodyTop&&y<=bodyBottom){if(detail.isEmpty()){targetScroll=Math.clamp(targetScroll-vertical*48,0,maxScroll);return true;}int next=Math.clamp(scroll-(int)(vertical*36),0,maxScroll);if(next!=scroll){scroll=next;if(detail.isEmpty())refreshGrid();else refreshSettings();}return true;}return super.mouseScrolled(x,y,horizontal,vertical);}
    @Override public boolean keyPressed(KeyEvent e){
        if(recordingOption!=null){
            if(e.key()==GLFW.GLFW_KEY_ESCAPE){recordingOption=null;notice="Keybind unchanged.";return true;}
            if(e.key()==GLFW.GLFW_KEY_RIGHT_SHIFT){notice="Right Shift is reserved for the Unbox menu.";return true;}
            String key=e.key()==GLFW.GLFW_KEY_DELETE?InputConstants.UNKNOWN.getName():InputConstants.Type.KEYSYM.getOrCreate(e.key()).getName();
            for(KeyMapping other:minecraft.options.keyMappings)if(other.matches(e)&&!other.saveString().equals(optionValue(recordingOption))){notice="Already used by "+Component.translatable(other.getName()).getString();return true;}
            UnboxClient.set(recordingOption.key(),key);UnboxClient.save();recordingOption=null;notice="Keybind saved.";refreshSettings();return true;
        }
        if(numberKey!=null&&e.isConfirmation()){applyNumber();return true;}
        if(expandedChoice!=null){if(e.key()==GLFW.GLFW_KEY_ESCAPE){expandedChoice=null;return true;}if(e.key()==GLFW.GLFW_KEY_DOWN||e.key()==GLFW.GLFW_KEY_UP){dropdownIndex=Math.floorMod(dropdownIndex+(e.key()==GLFW.GLFW_KEY_DOWN?1:-1),expandedChoice.option.choices().length);return true;}if(e.isConfirmation()){Choice choice=expandedChoice;expandedChoice=null;choice.choose(dropdownIndex);return true;}}
        if(recording!=null){if(e.key()==GLFW.GLFW_KEY_ESCAPE){recording=null;notice="Keybind unchanged.";return true;}var candidate=e.key()==GLFW.GLFW_KEY_DELETE?InputConstants.UNKNOWN:InputConstants.Type.KEYSYM.getOrCreate(e.key());
            if(e.key()==GLFW.GLFW_KEY_RIGHT_SHIFT){notice="Right Shift is reserved for the Unbox menu. Choose another key.";return true;}
            if(e.key()!=GLFW.GLFW_KEY_DELETE){for(KeyMapping other:minecraft.options.keyMappings)if(other!=recording&&other.matches(e)){notice="Already used by "+net.minecraft.network.chat.Component.translatable(other.getName()).getString()+". Choose another key.";return true;}}
            recording.setKey(candidate);KeyMapping.resetMapping();minecraft.options.save();UnboxClient.set(detail+".key",recording.saveString());UnboxClient.save();recording=null;notice="Keybind saved.";return true;}
        if(e.key()==GLFW.GLFW_KEY_RIGHT_SHIFT){if(numberKey!=null||colorKey!=null||editing){onClose();return true;}UnboxClient.save();minecraft.setScreen(minecraft.level==null?parent:null);return true;}
        if(editing&&!ClientHud.flag(selected+".locked",false)){var b=ClientHud.bounds(selected,width,height,true);int dx=e.key()==GLFW.GLFW_KEY_LEFT?-1:e.key()==GLFW.GLFW_KEY_RIGHT?1:0,dy=e.key()==GLFW.GLFW_KEY_UP?-1:e.key()==GLFW.GLFW_KEY_DOWN?1:0;if(dx!=0||dy!=0){boolean previous=snap;snap=false;moveHud(b.x()+dx,b.y()+dy);snap=previous;return true;}}
        return super.keyPressed(e);
    }
    @Override public void onClose(){
        recording=null;
        if(numberKey!=null){numberKey=null;init();return;}
        if(colorKey!=null){UnboxClient.set(colorKey.key(),colorBefore);UnboxClient.save();colorKey=null;init();return;}
        if(editing){UnboxClient.save();editing=false;dragging=resizing=false;minecraft.setScreen(minecraft.level==null?parent:null);return;}
        UnboxClient.save();minecraft.setScreen(parent);
    }
    @Override public void removed(){PvpSettings.flush();if(editing){UnboxClient.save();editing=false;dragging=resizing=false;}super.removed();}
    @Override public boolean isPauseScreen(){return false;}
}
