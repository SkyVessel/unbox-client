package dev.unbox.qa;

import dev.unbox.client.SharedWorldSession;
import java.io.IOException;
import java.nio.file.*;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.*;

// Introduce one real concurrent-save change after the bytes were copied.
@Mixin(SharedWorldSession.class)
abstract class CheckpointChangeProbe {
    @Redirect(method="copyWorldFile", at=@At(value="INVOKE", target="Ljava/nio/file/Files;copy(Ljava/nio/file/Path;Ljava/nio/file/Path;[Ljava/nio/file/CopyOption;)Ljava/nio/file/Path;"))
    private static Path changeAfterCopy(Path file, Path target, CopyOption[] options) throws IOException {
        Path copy = Files.copy(file, target, options);
        if (file.endsWith("checkpoint-probe.dat") && !Files.exists(Path.of("change-injected"))) {
            Files.writeString(file, "updated", StandardOpenOption.APPEND);
            Files.createFile(Path.of("change-injected"));
        }
        return copy;
    }
}
