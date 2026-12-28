package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** A digest names a file only when it is 64 lowercase hex characters; anything else could point elsewhere. */
class BlobsDigestTest {
    Blobs blobs;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-digest");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        config.ensureHome(1);
        blobs = new Blobs(config);
    }

    @Test
    void onlyA64CharLowercaseHexDigestGivesAPath() {
        String good = "ab".repeat(32);
        Path p = blobs.pathFor(1, good);
        assertTrue(p.startsWith(blobs.dir(1)), p.toString());
        assertEquals(good, p.getFileName().toString());
        for (String bad : new String[] {"../../x", "ab".repeat(31) + "a", "AB".repeat(32), "ab".repeat(33),
                "", "abc", "C:/Windows/win.ini", "/etc/passwd", "..\\..\\x" + "a".repeat(60)}) {
            assertThrows(IllegalArgumentException.class, () -> blobs.pathFor(1, bad), bad);
        }
        assertThrows(IllegalArgumentException.class, () -> blobs.pathFor(1, null));
    }

    @Test
    void deleteLeavesAFileThatIsNotABlobAlone() throws Exception {
        Path outside = Files.createTempFile("jriter-outside", ".wav");
        assertFalse(blobs.delete(1, outside.toAbsolutePath().toString()));
        assertTrue(Files.isRegularFile(outside));
        Files.deleteIfExists(outside);
    }
}
