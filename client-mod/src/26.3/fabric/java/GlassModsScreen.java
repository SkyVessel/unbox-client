package dev.unbox.client;

import com.mojang.blaze3d.platform.InputConstants;
import java.util.*;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

import static dev.unbox.client.PanelStyle.*;

/** In-world Mods browser for the 26.3 Fabric client. All settings use their existing owners. */
final class GlassModsScreen extends Screen {
    private static final int W = 730, H = 420, RAIL = 226, ROW = 33;
    private static final int WHITE = 0xfffaf8ff, INK = 0xff352f40, LILAC = 0xffd8baf6, LIGHT = 0xffd5cfdc;
    private static final Set<String> ENGINES = Set.of("sodium","lithium","ferritecore","immediatelyfast","entityculling","dynamic_fps");
    private record Item(String id, String name, String description, String group, boolean integrated) {}
    private record Heading(int y, String title) {}
    private record Line(int y, String text) {}
    private final Screen parent;
    private final List<Item> catalog = new ArrayList<>();
    private final List<AbstractWidget> dynamic = new ArrayList<>();
    private final List<Heading> headings = new ArrayList<>();
    private final List<Line> lines = new ArrayList<>();
    private int x, y, listScroll, maxList, detailScroll, maxDetail, cursor;
    private float scale;
    private EditBox search;
    private String query = "", notice = "";
    private Item selected;
    private String nativeSettingsId;
    private KeyMapping recording;
    private int matchCount;

    GlassModsScreen(Screen parent) {
        super(Component.literal("Mods"));
        this.parent = parent;
        for (var mod : ModOptions.MODS) {
            String group = switch (mod.group()) {
                case "HUD" -> "HUD Mods";
                case "System" -> mod.id().equals("performance") ? "FPS Mods" : "Utilities";
                default -> mod.group();
            };
            catalog.add(new Item(mod.id(), mod.title(), mod.hint(), group, true));
        }
        for (var mod : ModLibrary.additional()) {
            String group = ENGINES.contains(mod.id()) ? "FPS Mods" : "Installed Mods";
            catalog.add(new Item(mod.id(), mod.name(), mod.description(), group, false));
        }
        var order = List.of("HUD Mods","FPS Mods","Controls","Visuals","Survival","Building","Utilities","Installed Mods");
        catalog.sort(Comparator.comparingInt((Item item) -> order.indexOf(item.group())));
        selected = catalog.getFirst();
    }

    @Override protected void init() {
        clearWidgets();
        dynamic.clear();
        scale = Math.min(width / 945f, height / 550f);
        x = Math.round((width / scale - W) / 2);
        y = Math.round((height / scale - H) / 2);
        search = addRenderableWidget(new EditBox(font, x+24, y+62, RAIL-52, 18, text("Search mods")));
        search.setBordered(false);
        search.setTextShadow(false);
        search.setTextColor(WHITE);
        search.setHint(text("Search mods..."));
        search.addFormatter((value, offset) -> text(value).getVisualOrderText());
        search.setValue(query);
        search.setResponder(value -> {
            query = value.strip().toLowerCase(Locale.ROOT);
            listScroll = 0;
            var matches = matches();
            if (!matches.contains(selected)) select(matches.isEmpty() ? null : matches.getFirst());
            rebuild();
        });
        addRenderableWidget(new Control(x+W-40, y+12, 26, 26, "Close", this::onClose, (g,b) ->
            icon(g,"close",b.getX()+6,b.getY()+6,14,LIGHT)));
        rebuild();
    }

    private List<Item> matches() {
        return catalog.stream().filter(i -> (i.name()+" "+i.id()+" "+i.group()).toLowerCase(Locale.ROOT).contains(query)).toList();
    }
    private void select(Item item) {
        selected = item;
        recording = null;
        notice = "";
        detailScroll = 0;
        nativeSettingsId = null;
        var entry = item == null ? null : ModLibrary.find(item.id());
        if (entry != null && Platform.loaded("modmenu")) {
            try {
                var api = Class.forName("com.terraformersmc.modmenu.ModMenu");
                if (Boolean.TRUE.equals(api.getMethod("hasConfigScreen",String.class).invoke(null,entry.id()))) nativeSettingsId=entry.id();
            } catch (ReflectiveOperationException | LinkageError ignored) {
                // The metadata and Unbox controls are usable without the optional config API.
            }
        }
    }
    private void rebuild() {
        for (var widget : dynamic) removeWidget(widget);
        dynamic.clear();
        headings.clear();
        lines.clear();
        List<Item> visible = matches();
        matchCount = visible.size();
        int total = 0;
        String group = "";
        for (var item : visible) {
            if (!group.equals(item.group())) { total += 24; group = item.group(); }
            total += ROW;
        }
        maxList = Math.max(0, total - (H-106));
        listScroll = Math.clamp(listScroll, 0, maxList);
        int rowY = y+92-listScroll;
        group = "";
        for (var item : visible) {
            if (!group.equals(item.group())) {
                group = item.group();
                if (rowY >= y+87 && rowY+20 < y+H-9) headings.add(new Heading(rowY+6, group));
                rowY += 24;
            }
            if (rowY >= y+87 && rowY+ROW <= y+H-8) addItem(rowY,item);
            rowY += ROW;
        }
        if (selected == null) { maxDetail = 0; return; }
        cursor = y+116-detailScroll;
        buildDetails();
        maxDetail = Math.max(0,cursor+detailScroll-(y+H-26));
        if (detailScroll > maxDetail) { detailScroll = maxDetail; rebuild(); }
    }

    private void addItem(int rowY, Item item) {
        control(x+10,rowY,RAIL-20,ROW-2,item.name(),()->{ select(item); rebuild(); },(g,b)->{
            boolean active = item.equals(selected);
            if (active) round(g,b.getX(),rowY,b.getWidth(),b.getHeight(),5,0x404f4360);
            if (active) round(g,b.getX(),rowY+8,3,15,1,LILAC);
            badge(g,item,b.getX()+9,rowY+3,24);
            label(g,fit(item.name(),RAIL-80),b.getX()+43,rowY+10,active?WHITE:LIGHT);
        });
    }
    private void badge(GuiGraphicsExtractor g,Item item,int bx,int by,int size) {
        round(g,bx,by,size,size,Math.max(3,size/6),0xfff8f7fa);
        int inset = size/7;
        if (ModLibrary.draw(g,item.id(),bx+inset,by+inset,size-2*inset)) return;
        if (item.integrated()) icon(g,ClassicIcons.iconFor(item.id()),bx+inset,by+inset,size-2*inset,INK);
        else center(g,item.name().isBlank()?"?":item.name().substring(0,1).toUpperCase(Locale.ROOT),bx+size/2,by+(size-10)/2,INK);
    }

    private void buildDetails() {
        String description = selected.description().strip();
        if (!description.isEmpty()) {
            for (var line : font.split(text(description),W-RAIL-64)) {
                StringBuilder value = new StringBuilder();
                line.accept((index,style,point)->{ value.appendCodePoint(point); return true; });
                detailLine(value.toString()); cursor += 15;
            }
            cursor += 14;
        }
        if (!selected.integrated()) {
            for (var key : ModLibrary.keys(selected.id())) keyRow(Component.translatable(key.getName()).getString(),key);
            if (nativeSettingsId != null) actionRow("Configure mod","Open settings",this::openNative);
            else if (selected.id().equals("sodium") && Platform.loaded("sodium")) {
                actionRow("Video settings","Open settings",this::openSodium);
            }
            return;
        }
        String id = selected.id();
        if (!id.equals("performance")) {
            boolean allowed = ClientFeaturePolicy.allowed(id);
            boolean enabled = UnboxClient.configured(id);
            var widget = actionRow("Module",enabled?"On":"Off",()->{
                UnboxClient.set(id,!UnboxClient.configured(id)); UnboxClient.save(); rebuild();
            });
            if (widget != null) widget.active = allowed;
            if (!allowed) { detailLine(ClientFeaturePolicy.reason(id)); cursor += 23; }
            KeyMapping key = switch(id) {
                case "minimap" -> UnboxClient.mapKey;
                case "zoom" -> UnboxClient.zoomKey;
                case "freecam" -> FreecamController.key();
                case "veinminer" -> SurvivalHostMods.key();
                case "freelook" -> Arrays.stream(minecraft.options.keyMappings).filter(k->k.getName().equals("freelook.key.activate")).findFirst().orElse(null);
                default -> ClientIntegrations.key(id);
            };
            if (key != null) keyRow("Keybind",key);
            for (var option : ModOptions.options(id,"General")) {
                if (option.kind().equals("slider")) { sliderRow(option); continue; }
                if (!option.kind().equals("toggle") && !option.kind().equals("choice")) continue;
                String current = ModOptions.value(option);
                boolean toggle = option.kind().equals("toggle");
                String display = toggle ? Boolean.parseBoolean(current)?"On":"Off" : current;
                var button = actionRow(option.label(),display,()->{
                    String next = toggle ? Boolean.toString(!Boolean.parseBoolean(current))
                        : option.choices()[(Arrays.asList(option.choices()).indexOf(current)+1)%option.choices().length];
                    UnboxClient.set(option.key(),next); UnboxClient.save(); rebuild();
                });
                if (button != null) button.active = editable(option);
            }
        }
        actionRow(id.equals("performance")?"Performance engines":"All settings","Open settings",()->minecraft.gui.setScreen(new UnboxScreen(this,id)));
        if (nativeSettingsId!=null) actionRow("Original mod settings","Open settings",this::openNative);
    }

    private void openNative() {
        Screen screen=ModLibrary.settings(nativeSettingsId,this);
        if (screen!=null) minecraft.gui.setScreen(screen);
        else notice="Could not open this mod's settings.";
    }
    private void openSodium() {
        try {
            var type=Class.forName("net.caffeinemc.mods.sodium.client.gui.VideoSettingsScreen");
            minecraft.gui.setScreen((Screen)type.getMethod("createScreen",Screen.class).invoke(null,this));
        } catch (ReflectiveOperationException | LinkageError e) {
            notice="Could not open Sodium video settings.";
        }
    }

    private void sliderRow(ModOptions.Option option) {
        int rowY=cursor;
        cursor+=34;
        if (!inDetails(rowY,28)) return;
        int left=x+W-174;
        lines.add(new Line(rowY+9,fit(option.label(),W-RAIL-222)));
        var slider=new AbstractWidget(left,rowY,148,27,text(option.label())) {
            int value() { return UnboxClient.number(option.key(),Integer.parseInt(option.fallback()),option.min(),option.max()); }
            void update(int n) {
                UnboxClient.set(option.key(),Math.clamp(n,option.min(),option.max()));
            }
            void fromMouse(double mx) {
                double fraction=Math.clamp((mx-getX()-5)/98.,0,1);
                update(option.min()+(int)Math.round(fraction*(option.max()-option.min())));
            }
            @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float d) {
                int start=getX()+5, cy=getY()+14;
                int pos=Math.round(98f*(value()-option.min())/(option.max()-option.min()));
                round(g,start,cy-2,98,4,2,0x86645e6c);
                round(g,start,cy-2,pos,4,2,LILAC);
                round(g,start+pos-3,cy-5,6,10,3,active?WHITE:LIGHT);
                String number=Integer.toString(value());
                label(g,number,getX()+width-PanelStyle.width(number)-5,getY()+9,LIGHT);
                if (isFocused()) outline(g,getX(),getY(),width,height,LILAC);
            }
            @Override public void onClick(MouseButtonEvent e,boolean doubled) { fromMouse(e.x()); }
            @Override protected void onDrag(MouseButtonEvent e,double dx,double dy) { fromMouse(e.x()); }
            @Override public void onRelease(MouseButtonEvent e) { UnboxClient.save(); }
            @Override public boolean keyPressed(KeyEvent e) {
                if (active && (e.key()==InputConstants.KEY_LEFT || e.key()==InputConstants.KEY_RIGHT)) {
                    update(value()+(e.key()==InputConstants.KEY_LEFT?-1:1)); UnboxClient.save(); return true;
                }
                return super.keyPressed(e);
            }
            @Override protected void updateWidgetNarration(NarrationElementOutput out) { defaultButtonNarrationText(out); }
        };
        slider.active=editable(option);
        dynamic.add(addRenderableWidget(slider));
    }
    private boolean editable(ModOptions.Option option) {
        return ModOptions.available(option) && (ClientFeaturePolicy.scope(selected.id())!=ClientFeaturePolicy.Scope.HOST_MANAGED
            || minecraft.getSingleplayerServer()!=null);
    }

    private void keyRow(String title, KeyMapping key) {
        String value = recording == key ? "Press a key..." : key.getTranslatedKeyMessage().getString();
        actionRow(title,value,()->{recording=key; notice="Esc cancels. Delete clears."; rebuild();});
    }
    private boolean inDetails(int top,int h) { return top >= y+110 && top+h <= y+H-25; }
    private void detailLine(String message) { if (inDetails(cursor,12)) lines.add(new Line(cursor,message)); }
    private Control actionRow(String title,String value,Runnable action) {
        int rowY = cursor; cursor += 34;
        if (!inDetails(rowY,28)) return null;
        int right = x+W-26;
        int controlWidth = Math.clamp(PanelStyle.width(value)+24,52,170);
        lines.add(new Line(rowY+9,fit(title,W-RAIL-controlWidth-75)));
        return control(right-controlWidth,rowY,controlWidth,27,title+" · "+value,action,(g,b)->{
            int color = !b.active ? 0xff9c97a2 : value.equals("On") ? LILAC : WHITE;
            round(g,b.getX(),b.getY(),b.getWidth(),27,6,value.equals("On")?0x63534268:0x66433e4b);
            center(g,fit(value,b.getWidth()-10),b.getX()+b.getWidth()/2,b.getY()+9,color);
        });
    }

    private interface Paint { void render(GuiGraphicsExtractor g, Control widget); }
    private Control control(int bx,int by,int w,int h,String title,Runnable action,Paint paint) {
        var b = addRenderableWidget(new Control(bx,by,w,h,title,action,paint));
        dynamic.add(b);
        return b;
    }
    private static final class Control extends AbstractWidget {
        private final Runnable action;
        private final Paint paint;
        Control(int x,int y,int w,int h,String label,Runnable action,Paint paint) {
            super(x,y,w,h,text(label)); this.action=action; this.paint=paint;
        }
        @Override protected void extractWidgetRenderState(GuiGraphicsExtractor g,int mx,int my,float delta) {
            if (isHoveredOrFocused() && active) round(g,getX(),getY(),width,height,5,0x35e1d4f5);
            paint.render(g,this);
            if (isFocused()) outline(g,getX(),getY(),width,height,LILAC);
        }
        @Override public void onClick(MouseButtonEvent event,boolean doubled) { action.run(); }
        @Override public boolean keyPressed(KeyEvent e) { if (active && e.isConfirmation()) { action.run(); return true; } return super.keyPressed(e); }
        @Override protected void updateWidgetNarration(NarrationElementOutput out) { defaultButtonNarrationText(out); }
    }

    @Override public void extractBackground(GuiGraphicsExtractor g,int mx,int my,float delta) { extractBlurredBackground(g); }
    @Override public void extractRenderState(GuiGraphicsExtractor g,int mx,int my,float delta) {
        g.pose().pushMatrix();
        g.pose().scale(scale);
        roundCorners(g,x,y,RAIL,H,12,0xed24212c,5);
        roundCorners(g,x+RAIL,y,W-RAIL,H,12,0xc02a2631,10);
        title(g,"Mods",x+20,y+18,2f,WHITE);
        label(g,Integer.toString(matchCount),x+RAIL-42,y+25,LIGHT);
        round(g,x+14,y+52,RAIL-28,29,6,0x444f4959);
        if (search.isFocused()) outline(g,x+14,y+52,RAIL-28,29,LILAC);
        for (var h : headings) label(g,h.title(),x+19,h.y(),LILAC);
        if (selected == null) label(g,"No matching mods",x+RAIL+28,y+48,LIGHT);
        else {
            int bx=x+RAIL+26;
            badge(g,selected,bx,y+32,49);
            label(g,selected.group(),bx+64,y+29,LILAC);
            title(g,fit(selected.name(),(W-RAIL-148)/2),bx+64,y+48,2f,WHITE);
            var entry=ModLibrary.find(selected.id());
            label(g,entry==null?"Unbox Client":fit(entry.id()+"  /  "+entry.version(),W-RAIL-120),bx+64,y+78,LIGHT);
            g.fill(bx,y+101,x+W-26,y+102,0x3beae2f4);
            for (var line : lines) label(g,line.text(),bx,line.y(),WHITE);
            if (!notice.isEmpty()) label(g,fit(notice,W-RAIL-46),bx,y+H-18,LILAC);
        }
        scrollMark(g,x+RAIL-5,y+90,H-103,listScroll,maxList);
        scrollMark(g,x+W-6,y+113,H-141,detailScroll,maxDetail);
        for (var child : children()) if (child instanceof AbstractWidget widget)
            widget.extractRenderState(g,(int)(mx/scale),(int)(my/scale),delta);
        g.pose().popMatrix();
    }
    private static void scrollMark(GuiGraphicsExtractor g,int sx,int sy,int h,int offset,int max) {
        if (max==0) return;
        int thumb=Math.max(18,h*h/(h+max));
        round(g,sx,sy+(h-thumb)*offset/max,2,thumb,1,0x729b91aa);
    }
    private static String fit(String s,int w) {
        if (PanelStyle.width(s)<=w) return s;
        int end=s.length();
        while (end>0 && PanelStyle.width(s.substring(0,end)+"…")>w) end=s.offsetByCodePoints(end,-1);
        return s.substring(0,end)+"…";
    }
    private static void title(GuiGraphicsExtractor g,String s,int x,int y,float size,int tint) {
        g.pose().pushMatrix(); g.pose().translate(x,y); g.pose().scale(size); label(g,s,0,0,tint); g.pose().popMatrix();
    }
    private MouseButtonEvent logical(MouseButtonEvent e) { return new MouseButtonEvent(e.x()/scale,e.y()/scale,e.buttonInfo()); }
    @Override public boolean mouseClicked(MouseButtonEvent e,boolean doubled) { return super.mouseClicked(logical(e),doubled); }
    @Override public boolean mouseDragged(MouseButtonEvent e,double dx,double dy) { return super.mouseDragged(logical(e),dx/scale,dy/scale); }
    @Override public boolean mouseReleased(MouseButtonEvent e) { return super.mouseReleased(logical(e)); }
    @Override public boolean mouseScrolled(double mx,double my,double horizontal,double vertical) {
        mx/=scale; my/=scale;
        if (mx<x || mx>x+W || my<y || my>y+H) return false;
        int delta=(int)Math.round(vertical*ROW);
        if (mx<x+RAIL) listScroll=Math.clamp(listScroll-delta,0,maxList);
        else detailScroll=Math.clamp(detailScroll-delta,0,maxDetail);
        rebuild(); return true;
    }
    @Override public boolean keyPressed(KeyEvent e) {
        if (recording!=null) {
            if (e.key()==InputConstants.KEY_ESCAPE) { recording=null; notice=""; rebuild(); return true; }
            if (e.key()==InputConstants.KEY_RSHIFT) { notice="Right Shift opens the Unbox menu."; return true; }
            if (e.key()!=InputConstants.KEY_DELETE) for (var key:minecraft.options.keyMappings) {
                if (key!=recording && key.matches(e)) { notice="Already used by "+Component.translatable(key.getName()).getString(); return true; }
            }
            recording.setKey(e.key()==InputConstants.KEY_DELETE?InputConstants.UNKNOWN:InputConstants.Type.KEYBOARD.getOrCreate(e.key()));
            KeyMapping.resetMapping(); minecraft.options.save();
            if (selected.integrated()) { UnboxClient.set(selected.id()+".key", recording.saveString()); UnboxClient.save(); }
            recording=null; notice="Keybind saved."; rebuild(); return true;
        }
        if (e.key()==InputConstants.KEY_PAGEUP || e.key()==InputConstants.KEY_PAGEDOWN) {
            int direction=e.key()==InputConstants.KEY_PAGEUP?-1:1;
            if (getFocused() instanceof AbstractWidget b && b.getX()>=x+RAIL) detailScroll=Math.clamp(detailScroll+direction*(H-150),0,maxDetail);
            else listScroll=Math.clamp(listScroll+direction*(H-130),0,maxList);
            rebuild(); return true;
        }
        if (e.key()==InputConstants.KEY_RSHIFT) { minecraft.gui.setScreen(null); return true; }
        return super.keyPressed(e);
    }
    @Override public void onClose() { minecraft.gui.setScreen(parent); }
    @Override public boolean isPauseScreen() { return false; }
}
