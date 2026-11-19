package dev.unbox.client;

import java.lang.reflect.*;
import java.util.*;
import java.util.function.*;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;

/** Adapts explicit Cloth/YACL setting contracts, preserving their validation and save callbacks. */
final class ImportedSettings {
 private record Binding(ModOptions.Option option,Supplier<Object> read,Consumer<Object> write,Supplier<Boolean> editable) {}
 private static final Map<String,Binding> bindings=new LinkedHashMap<>();
 private static String notice="";
 private static boolean customEditor;
 static boolean hasCustomEditor(){return customEditor;}
 static boolean owns(String key){return key.startsWith("modconfig.");}
 static String value(ModOptions.Option option){Binding b=bindings.get(option.key());return b==null?option.fallback():String.valueOf(b.read.get());}
 static boolean available(ModOptions.Option option){Binding b=bindings.get(option.key());return b!=null&&b.editable.get();}
 static String notice(){return notice;}
 static void write(String key,String value){Binding b=bindings.get(key);if(b==null||!b.editable.get())return;try{Object current=b.read.get();Object next=convert(current,value);b.write.accept(next);notice="Settings saved.";}catch(RuntimeException e){Throwable cause=e;while(cause.getCause()!=null)cause=cause.getCause();notice="Could not save: "+cause.getMessage();}}
 private static Object convert(Object current,String value){
  if(current instanceof Boolean)return Boolean.parseBoolean(value);if(current instanceof Byte)return Byte.valueOf(value);if(current instanceof Short)return Short.valueOf(value);if(current instanceof Integer)return Integer.valueOf(value);if(current instanceof Long)return Long.valueOf(value);
  if(current instanceof Float){float v=Float.parseFloat(value);if(!Float.isFinite(v))throw new IllegalArgumentException("Use a finite number");return v;}
  if(current instanceof Double){double v=Double.parseDouble(value);if(!Double.isFinite(v))throw new IllegalArgumentException("Use a finite number");return v;}
  if(current instanceof Enum<?> e)return Arrays.stream(e.getDeclaringClass().getEnumConstants()).filter(v->v.name().equals(value)).findFirst().orElseThrow();return value;
 }
 static List<ModOptions.Option> open(String id,Screen parent){
  String prefix="modconfig."+id+".";bindings.keySet().removeIf(k->k.startsWith(prefix));notice="";customEditor=false;
  Screen screen=ModLibrary.settings(id,parent);if(screen==null)return List.of();
  try{
   if(screen.getClass().getName().startsWith("dev.isxander.yacl3.")){
    Object config=field(screen,"config");Runnable save=(Runnable)call(config,"saveFunction");
    for(Object category:(Iterable<?>)call(config,"categories")){
     for(Object group:(Iterable<?>)call(category,"groups"))yacl(prefix,(Iterable<?>)call(group,"options"),save);
    }
   }else if(screen.getClass().getName().startsWith("me.shedaniel.clothconfig2.")){
    Runnable save=(Runnable)field(screen,"savingRunnable");
    for(Object list:((Map<?,?>)call(screen,"getCategorizedEntries")).values())cloth(prefix,(Iterable<?>)list,save==null?()->{}:save);
   }
  }catch(RuntimeException e){customEditor=true;notice="Some settings use a custom editor.";}
  return bindings.values().stream().filter(b->b.option.key().startsWith(prefix)).map(Binding::option).toList();
 }
 private static void yacl(String prefix,Iterable<?> options,Runnable save){for(Object option:options){
  Object binding=call(option,"binding"),value=call(binding,"getValue");
  add(prefix,((Component)call(option,"name")).getString(),value,()->call(binding,"getValue"),next->{Object controller=call(option,"controller");if(has(controller,"isInputValid",String.class)&&!Boolean.TRUE.equals(call(controller,"isInputValid",next.toString())))throw new IllegalArgumentException("Invalid value");if(next instanceof Number n&&has(controller,"min")&&has(controller,"max")){double lo=((Number)call(controller,"min")).doubleValue(),hi=((Number)call(controller,"max")).doubleValue();if(n.doubleValue()<lo||n.doubleValue()>hi)throw new IllegalArgumentException("Use a value between "+lo+" and "+hi);}call(option,"requestSet",next);call(option,"applyValue");save.run();},()->Boolean.TRUE.equals(call(option,"available")));
 }}
 private static void cloth(String prefix,Iterable<?> entries,Runnable save){for(Object entry:entries){
  Object value=call(entry,"getValue");if(value instanceof Iterable<?> children&&entry.getClass().getSimpleName().equals("SubCategoryListEntry")){cloth(prefix,children,save);continue;}
  String name=((Component)call(entry,"getFieldName")).getString();if(Boolean.TRUE.equals(call(entry,"isRequiresRestart")))name+=" (restart)";
  if(!(value instanceof Boolean)&&!has(entry,"setValue",String.class)){customEditor=true;continue;}
  if(value instanceof Boolean&&!(field(entry,"bool") instanceof java.util.concurrent.atomic.AtomicBoolean)){customEditor=true;continue;}
  add(prefix,name,value,()->call(entry,"getValue"),next->{
   Object before=call(entry,"getValue");setCloth(entry,next);
   Optional<?> error=(Optional<?>)call(entry,"getError");if(error.isPresent()){setCloth(entry,before);throw new IllegalArgumentException(((Component)error.get()).getString());}
   call(entry,"save");save.run();
  },()->Boolean.TRUE.equals(call(entry,"isEditable")));
 }}
 private static void setCloth(Object entry,Object value){if(value instanceof Boolean b)((java.util.concurrent.atomic.AtomicBoolean)field(entry,"bool")).set(b);else call(entry,"setValue",value.toString());}
 private static void add(String prefix,String title,Object value,Supplier<Object> read,Consumer<Object> write,Supplier<Boolean> editable){
  if(!(value instanceof Boolean||value instanceof Number||value instanceof String||value instanceof Enum<?>)){customEditor=true;return;}
  String kind=value instanceof Boolean?"toggle":value instanceof Enum<?>?"choice":value instanceof Number?"decimal":"text";
  String[] choices=value instanceof Enum<?> e?Arrays.stream(e.getDeclaringClass().getEnumConstants()).map(Enum::name).toArray(String[]::new):null;
  String key=prefix+bindings.size();bindings.put(key,new Binding(new ModOptions.Option(key,title,kind,value.toString(),0,0,choices),read,write,editable));
 }
 private static boolean has(Object owner,String name,Class<?>... parameters){try{owner.getClass().getMethod(name,parameters);return true;}catch(NoSuchMethodException e){return false;}}
 private static Object field(Object owner,String name){for(Class<?> t=owner.getClass();t!=null;t=t.getSuperclass())try{Field f=t.getDeclaredField(name);f.setAccessible(true);return f.get(owner);}catch(NoSuchFieldException ignored){}catch(ReflectiveOperationException e){throw new IllegalStateException(e);}return null;}
 private static Object call(Object owner,String name,Object... args){for(Method m:owner.getClass().getMethods())if(m.getName().equals(name)&&m.getParameterCount()==args.length)try{m.setAccessible(true);return m.invoke(owner,args);}catch(IllegalArgumentException ignored){}catch(ReflectiveOperationException e){throw new IllegalStateException(e);}throw new IllegalArgumentException(name);}
 private ImportedSettings(){}
}
