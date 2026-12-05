package dev.unbox.qa;

import net.minecraft.client.server.IntegratedServer;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.*;
import net.minecraft.world.item.*;
import net.minecraft.world.level.*;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.entity.ChestBlockEntity;
import java.io.*;
import java.util.zip.*;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import java.nio.file.*;
import java.util.function.BooleanSupplier;

@Mixin(IntegratedServer.class)
class SharedSaveProbe {
    @Inject(method="tickServer",at=@At("TAIL"))
    private void changeWorldAfterCheckpoint(BooleanSupplier time,CallbackInfo ci) throws Exception {
        var srv=(IntegratedServer)(Object)this;
        if(srv.getPlayerList().getPlayers().isEmpty() || !Files.deleteIfExists(Path.of("mutate-world"))) return;
        var player=srv.getPlayerList().getPlayers().getFirst();
        var p=player.blockPosition().above(2);
        var level=player.level();
        level.setBlockAndUpdate(p,Blocks.CHEST.defaultBlockState());
        var chest=(ChestBlockEntity)level.getBlockEntity(p);
        chest.setItem(0,new ItemStack(Items.EMERALD,11)); chest.setChanged();
        player.getInventory().setItem(8,new ItemStack(Items.DIAMOND,13));
        Files.writeString(Path.of("mutated"),p.getX()+" "+p.getY()+" "+p.getZ());
    }
}

class SavedContents {
    static boolean has(CompoundTag holder,String list,String item,int count) {
        for(var tag:holder.getListOrEmpty(list))
            if(tag instanceof CompoundTag stack && item.equals(stack.getStringOr("id","")) && stack.getIntOr("count",0)==count) return true;
        return false;
    }
    public static void main(String[] args) throws Exception {
        var root=Path.of(args[0]);
        var data=NbtIo.readCompressed(root.resolve("players/data/"+args[1]+".dat"),NbtAccounter.create(32L<<20));
        if(!has(data,"Inventory","minecraft:diamond",13)) throw new AssertionError("Player's final inventory did not persist");
        String[] pos=Files.readString(Path.of("mutated")).trim().split(" ");
        int x=Integer.parseInt(pos[0]),y=Integer.parseInt(pos[1]),z=Integer.parseInt(pos[2]);
        int cx=x>>4,cz=z>>4;
        var file=root.resolve("dimensions/minecraft/overworld/region/r."+(cx>>5)+"."+(cz>>5)+".mca");
        try(var region=new RandomAccessFile(file.toFile(),"r")) {
            region.seek(4L*((cx&31)+(cz&31)*32));
            long sector=region.readInt()>>>8;
            if(sector==0) throw new AssertionError("Missing checkpoint chunk");
            region.seek(sector*4096);
            int length=region.readInt()-1, codec=region.readUnsignedByte();
            byte[] bytes=new byte[length];region.readFully(bytes);
            InputStream payload=new ByteArrayInputStream(bytes);
            if(codec==1) payload=new GZIPInputStream(payload);
            else if(codec==2) payload=new InflaterInputStream(payload);
            else if(codec!=3) throw new IOException("Unexpected compression "+codec);
            var chunk=NbtIo.read(new DataInputStream(payload));
            for(var t:chunk.getListOrEmpty("block_entities"))
                if(t instanceof CompoundTag chest && chest.getIntOr("x",0)==x && chest.getIntOr("y",0)==y && chest.getIntOr("z",0)==z && has(chest,"Items","minecraft:emerald",11)) return;
            throw new AssertionError("Chest or contents did not persist in the recovered chunk");
        }
    }
}
