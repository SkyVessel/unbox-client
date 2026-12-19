package dev.unbox.unpvp;

import net.minecraft.client.gui.GuiScreen;
import net.minecraft.client.settings.KeyBinding;
import net.minecraft.client.resources.I18n;
import net.minecraftforge.fml.common.ModContainer;
import org.lwjgl.input.Keyboard;

final class InstalledModScreen extends UiScreen {
 final ModContainer mod;int left,top,pw,ph,scroll,maxScroll;KeyBinding recording;String notice="";
 InstalledModScreen(GuiScreen parent,ModContainer mod){super(parent);this.mod=mod;}
 @Override void layout(){pw=Math.min(760,width-32);ph=height-40;left=(width-pw)/2;top=20;button(left+12,top+12,54,25,"Back",this::close);button(left+pw-40,top+12,28,25,"Close",this::close).icon="close";int y=top+150-scroll;
  for(KeyBinding key:InstalledMods.keys(mod)){Button b=button(left+20,y,pw-40,30,I18n.format(key.getKeyDescription()),()->{recording=key;});b.display=()->I18n.format(key.getKeyDescription())+"  ·  "+(recording==key?"Press a key...":net.minecraft.client.settings.GameSettings.getKeyDisplayString(key.getKeyCode()));b.clip=true;y+=38;}
  GuiScreen config=InstalledMods.settings(mod,this);
  if(config instanceof net.minecraftforge.fml.client.config.GuiConfig){java.util.List<net.minecraftforge.fml.client.config.IConfigElement> entries=new java.util.ArrayList<>();flatten(((net.minecraftforge.fml.client.config.GuiConfig)config).configElements,entries);
   for(net.minecraftforge.fml.client.config.IConfigElement element:entries){final String title=I18n.format(element.getLanguageKey());final String[] choices=element.getValidValues();
    if(element.getType()==net.minecraftforge.fml.client.config.ConfigGuiType.BOOLEAN){Button b=button(left+20,y,pw-40,30,title,()->save(element,!Boolean.parseBoolean(String.valueOf(element.get())),(net.minecraftforge.fml.client.config.GuiConfig)config));b.display=()->title+"  ·  "+element.get();b.clip=true;}
    else if(choices!=null&&choices.length>0){Button b=button(left+20,y,pw-40,30,title,()->{int index=java.util.Arrays.asList(choices).indexOf(String.valueOf(element.get()));save(element,choices[(index+1)%choices.length],(net.minecraftforge.fml.client.config.GuiConfig)config);});b.display=()->title+"  ·  "+element.get();b.clip=true;}
    else{Field f=field(left+pw/2,y+5,pw/2-84,20,String.valueOf(element.get()),title,v->{});f.clip=true;Button b=button(left+pw-72,y,52,30,"Apply",()->save(element,f.value,(net.minecraftforge.fml.client.config.GuiConfig)config));b.clip=true;Button label=button(left+20,y,pw/2-25,30,title,()->{});label.active=false;label.clip=true;}
    y+=38;
   }
   if(hasLists(((net.minecraftforge.fml.client.config.GuiConfig)config).configElements)){Button b=button(left+20,y,pw-40,30,"More settings",()->navigate(config));b.clip=true;y+=38;}
  }else if(config!=null){Button b=button(left+20,y,pw-40,30,"Mod settings",()->navigate(config));b.clip=true;y+=38;}maxScroll=Math.max(0,y+scroll-(top+ph-25));
 }
 private static boolean hasLists(java.util.List<net.minecraftforge.fml.client.config.IConfigElement> entries){for(net.minecraftforge.fml.client.config.IConfigElement e:entries)if(e.showInGui()&&(e.isList()||!e.isProperty()&&hasLists(e.getChildElements())))return true;return false;}
 private static void flatten(java.util.List<net.minecraftforge.fml.client.config.IConfigElement> source,java.util.List<net.minecraftforge.fml.client.config.IConfigElement> target){for(net.minecraftforge.fml.client.config.IConfigElement e:source){if(!e.showInGui())continue;if(!e.isProperty())flatten(e.getChildElements(),target);else if(!e.isList())target.add(e);}}
 private void save(net.minecraftforge.fml.client.config.IConfigElement element,Object value,net.minecraftforge.fml.client.config.GuiConfig config){try{
  String text=String.valueOf(value);if(element.getValidationPattern()!=null&&!element.getValidationPattern().matcher(text).matches())throw new IllegalArgumentException("Invalid value");
  if(element.getType()==net.minecraftforge.fml.client.config.ConfigGuiType.INTEGER||element.getType()==net.minecraftforge.fml.client.config.ConfigGuiType.DOUBLE){double n=Double.parseDouble(text);if(!Double.isFinite(n)||element.getMinValue()!=null&&n<Double.parseDouble(element.getMinValue().toString())||element.getMaxValue()!=null&&n>Double.parseDouble(element.getMaxValue().toString()))throw new IllegalArgumentException("Value outside allowed range");if(element.getType()==net.minecraftforge.fml.client.config.ConfigGuiType.INTEGER){Integer.parseInt(text);}}
  element.set(value);net.minecraftforge.fml.common.FMLCommonHandler.instance().bus().post(new net.minecraftforge.fml.client.event.ConfigChangedEvent.OnConfigChangedEvent(config.modID,config.configID,mc.theWorld!=null,element.requiresMcRestart()));notice=element.requiresMcRestart()?"Saved. Restart Minecraft to apply.":"Settings saved.";
 }catch(RuntimeException e){notice="Could not save: "+e.getMessage();}}
 @Override boolean blurred(){return true;}
 @Override void paint(float mx,float my,float partial){Painter.round(left,top,pw,ph,14,SolidTheme.panel());Painter.center(mod.getName(),left+pw/2,top+20,Painter.TEXT);Painter.text(notice,left+20,top+ph-16,Painter.MUTED);Painter.text(mod.getVersion(),left+20,top+57,Painter.MUTED);String text=mod.getMetadata().description;String line="";int y=top+80;for(String word:(text==null?"":text).replace('\n',' ').split(" ")){if(Painter.width(line+word)>pw-40&&!line.isEmpty()){Painter.text(line,left+20,y,Painter.MUTED);line="";y+=14;if(y>top+130)break;}line+=word+" ";}if(y<=top+130)Painter.text(line,left+20,y,Painter.MUTED);}
 @Override void beginClip(){Painter.clip(left+12,top+148,pw-24,ph-170);}
 @Override boolean insideClip(float x,float y){return x>=left&&x<=left+pw&&y>=top+148&&y<top+ph-22;}
 @Override void scroll(float x,float y,int direction){if(insideClip(x,y)){scroll=UiState.clamp(scroll-direction*36,0,maxScroll);initGui();}}
 private void assign(int code){for(KeyBinding other:mc.gameSettings.keyBindings)if(other!=recording&&other.getKeyCode()==code&&code!=0){notice="That key is already in use. Choose another key.";return;}recording.setKeyCode(code);KeyBinding.resetKeyBindingArrayAndHash();mc.gameSettings.saveOptions();recording=null;}
 @Override boolean interceptKey(char c,int key){if(recording==null)return false;if(key==Keyboard.KEY_ESCAPE)recording=null;else if(key!=Keyboard.KEY_RSHIFT)assign(key==Keyboard.KEY_DELETE?0:key);return true;}
 @Override boolean interceptClick(float x,float y,int button){if(recording==null)return false;assign(button-100);return true;}
}
