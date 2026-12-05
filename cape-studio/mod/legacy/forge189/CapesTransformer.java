package dev.unbox.capes.bootstrap;
import net.minecraft.launchwrapper.IClassTransformer;
import org.objectweb.asm.*;
import org.objectweb.asm.tree.*;
public final class CapesTransformer implements IClassTransformer{
 public byte[] transform(String name,String transformed,byte[] bytes){
  if(!"net.minecraft.client.entity.AbstractClientPlayer".equals(transformed))return bytes;
  ClassNode c=new ClassNode();new ClassReader(bytes).accept(c,0);
  for(MethodNode m:c.methods)if(m.name.equals("getLocationCape")||m.name.equals("func_110303_q")){
   for(AbstractInsnNode n:m.instructions.toArray())if(n.getOpcode()==Opcodes.ARETURN){
    InsnList call=new InsnList();call.add(new VarInsnNode(Opcodes.ALOAD,0));
    call.add(new MethodInsnNode(Opcodes.INVOKESTATIC,"dev/unbox/capes/LegacyCape","display","(Lnet/minecraft/util/ResourceLocation;Lnet/minecraft/client/entity/AbstractClientPlayer;)Lnet/minecraft/util/ResourceLocation;",false));
    m.instructions.insertBefore(n,call);
   }
   ClassWriter writer=new ClassWriter(ClassWriter.COMPUTE_MAXS);c.accept(writer);return writer.toByteArray();
  }
  return bytes;
 }
}
