package dev.jriter.desktop;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class SetupTest {
    @TempDir Path tmp;

    Config cfg() { return new Config(tmp.resolve("client.json")); }

    Path dir(String rel) throws Exception { return Files.createDirectories(tmp.resolve(rel)); }

    Path file(String rel, int bytes) throws Exception {
        Path p = tmp.resolve(rel);
        Files.createDirectories(p.getParent());
        Files.write(p, new byte[bytes]);
        return p;
    }

    @Test void flProjectsGuessIsTheDocumentsFolderWhenItExists() throws Exception {
        assertTrue(Setup.guessFlProjects(tmp).isEmpty());
        Path d = dir("Documents/Image-Line/FL Studio/Projects");
        assertEquals(Optional.of(d), Setup.guessFlProjects(tmp));
    }

    @Test void packsGuessPrefersTheOneBesideTheProgram() throws Exception {
        dir("Documents/Image-Line/FL Studio/Packs");
        Path beside = dir("FL/Data/Patches/Packs");
        assertEquals(Optional.of(beside), Setup.guessPacks(tmp, Optional.of(tmp.resolve("FL/FL64.exe"))));
        assertEquals(Optional.of(tmp.resolve("Documents/Image-Line/FL Studio/Packs")), Setup.guessPacks(tmp, Optional.empty()));
        assertTrue(Setup.guessPacks(tmp.resolve("nowhere"), Optional.empty()).isEmpty());
    }

    @Test void watchAddsTheFolderAndSwitchingAwayTakesItBack() throws Exception {
        Path a = dir("a"), b = dir("b"), s = dir("s");
        Config c = cfg();
        assertNull(Setup.apply(c, a.toString(), "watch", s.toString(), "copy"));
        assertEquals(List.of(a.toString()), c.folders());
        assertTrue(c.welcomed());
        assertNull(Setup.apply(c, b.toString(), "watch", s.toString(), "copy"));
        assertEquals(List.of(b.toString()), c.folders());
        assertNull(Setup.apply(c, b.toString(), "demand", s.toString(), "leave"));
        assertEquals(List.of(), c.folders());
        assertEquals("demand", c.flMode());
        assertEquals("leave", c.samplesMode());
        assertEquals(b.toString(), c.flProjects());
    }

    @Test void otherWatchedFoldersStayAndSavedFileKeepsTheKeys() throws Exception {
        Path a = dir("a"), other = dir("other");
        Config c = cfg();
        c.addFolder(other.toString());
        assertNull(Setup.apply(c, a.toString(), "watch", "", "leave"));
        assertEquals(List.of(other.toString(), a.toString()), c.folders());
        c.save();
        Config back = Config.load(tmp.resolve("client.json"));
        assertEquals(a.toString(), back.flProjects());
        assertEquals("watch", back.flMode());
        assertTrue(back.welcomed());
    }

    @Test void badAnswersAreRefusedAndChangeNothing() throws Exception {
        Config c = cfg();
        assertNotNull(Setup.apply(c, "", "sometimes", "", "copy"));
        assertNotNull(Setup.apply(c, "", "watch", "", "bogus"));
        assertNotNull(Setup.apply(c, tmp.resolve("nope").toString(), "watch", "", "copy"));
        assertNotNull(Setup.apply(c, "", "watch", tmp.resolve("nope").toString(), "copy"));
        assertFalse(c.welcomed());
        assertEquals(List.of(), c.folders());
    }

    @Test void linkModeIsAcceptedAndKept() throws Exception {
        Path s = dir("Packs");
        Config c = cfg();
        assertNull(Setup.apply(c, "", "leave", s.toString(), "link"));
        assertEquals("link", c.samplesMode());
        assertEquals(s.toString(), c.samplesDir());
        assertTrue(Setup.readable("link"));
        assertTrue(Setup.readable("copy"));
        assertFalse(Setup.readable("leave"));
    }

    @Test void emptyPathsAreFineAndDefaultsAreWatchAndCopy() {
        Config c = cfg();
        assertEquals("watch", c.flMode());
        assertEquals("copy", c.samplesMode());
        assertFalse(c.welcomed());
        assertNull(Setup.apply(c, "", "leave", "", "leave"));
        assertTrue(c.welcomed());
        assertEquals("", c.flProjects());
    }

    @Test void soundsAreNamedByTheirFolderAndSkipWhatIsNotASound() throws Exception {
        Path root = dir("Packs");
        file("Packs/Drums/Kicks/Hard.wav", 10);
        file("Packs/Drums/readme.txt", 10);
        file("Packs/Top.FLAC", 10);
        file("Packs/.hidden/Secret.wav", 10);
        file("Packs/Empty.wav", 0);
        List<Setup.Sound> got = Setup.sounds(root);
        assertEquals(2, got.size());
        Setup.Sound hard = got.stream().filter(s -> s.name().equals("Hard.wav")).findFirst().orElseThrow();
        assertEquals("Packs / Drums / Kicks", hard.folder());
        assertEquals("Drums/Kicks/Hard.wav", hard.rel());
        Setup.Sound top = got.stream().filter(s -> s.name().equals("Top.FLAC")).findFirst().orElseThrow();
        assertEquals("Packs", top.folder());
    }

    @Test void resolveStaysInsideTheFolder() throws Exception {
        Path root = dir("Packs");
        file("Packs/a/Kick.wav", 5);
        file("secret.wav", 5);
        file("Packs/notes.txt", 5);
        file("Packs/.h/Kick.wav", 5);
        assertTrue(Setup.resolve(root, "a/Kick.wav").isPresent());
        assertTrue(Setup.resolve(root, "../secret.wav").isEmpty());
        assertTrue(Setup.resolve(root, tmp.resolve("secret.wav").toString()).isEmpty());
        assertTrue(Setup.resolve(root, "notes.txt").isEmpty());
        assertTrue(Setup.resolve(root, "a").isEmpty());
        assertTrue(Setup.resolve(root, "missing.wav").isEmpty());
        assertTrue(Setup.resolve(root, ".h/Kick.wav").isEmpty());
        assertTrue(Setup.resolve(root, "").isEmpty());
        assertTrue(Setup.resolve(root, null).isEmpty());
    }
}
