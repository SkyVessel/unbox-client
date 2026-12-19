package dev.unbox.client;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.*;
import java.nio.file.*;

/** A partial belongs to the expected content, across invitations, sources and process restarts. */
final class ResumableModFile implements AutoCloseable {
    private final Path cache, partial;
    private final String hash;
    private final long size;
    private final FileChannel guard;
    private FileChannel output;

    ResumableModFile(Path cache, String hash, long size) throws IOException {
        if (!hash.matches("[0-9a-f]{64}") || size<=0 || size>EnvironmentManifest.MAX_FILE)
            throw new IOException("Invalid shared file");
        this.cache=cache; this.hash=hash; this.size=size;
        Path dir=Files.createDirectories(cache.resolve("partial"));
        partial=dir.resolve(hash+".part");
        guard=FileChannel.open(dir.resolve(hash+".lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
        try {
            if (guard.tryLock()==null) throw new IOException("This file is already being synchronized");
            output=FileChannel.open(partial, StandardOpenOption.CREATE, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
            if (output.size()>size) reset();
            else output.position(output.size());
        } catch(IOException | RuntimeException e) { close(); throw e; }
    }
    synchronized long offset() throws IOException { return output.position(); }
    synchronized void reset() throws IOException { output.truncate(0); output.position(0); }
    synchronized void append(long at, byte[] bytes, int count) throws IOException {
        if (output==null || at!=offset() || count<=0 || count>bytes.length || count>size-at)
            throw new IOException("Incorrect shared file offset or length");
        ByteBuffer b=ByteBuffer.wrap(bytes,0,count);
        while(b.hasRemaining()) output.write(b);
    }
    synchronized boolean finish() throws Exception {
        if(offset()!=size) return false;
        output.force(false);
        if(!EnvironmentManifest.hash(partial).equals(hash)){reset();return false;}
        output.close();
        Files.move(partial,cache.resolve(hash+".jar"),StandardCopyOption.REPLACE_EXISTING);
        return true;
    }
    @Override public synchronized void close() throws IOException {
        try {if(output!=null)output.close();} finally {guard.close();}
    }
}
