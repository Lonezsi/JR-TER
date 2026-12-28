package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

/** Audit 3 and 14: a guest library's audio comes in, and erase forgets the Google sign-in. */
class ExportImportTest {
    static final ObjectMapper JSON = new ObjectMapper();
    Config config;
    Library lib;
    Blobs blobs;
    RendersController renders;
    ExportController export;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-import");
        config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        config.ensureHome(1);
        lib = new Library(config);
        blobs = new Blobs(config);
        Grave grave = new Grave(blobs);
        VersionsController versions = new VersionsController(lib, blobs, grave);
        renders = new RendersController(lib, blobs, versions, grave);
        export = new ExportController(lib, blobs, new Accounts(config), config);
    }

    static MockHttpServletRequest asking(String method, byte[] body) {
        MockHttpServletRequest r = new MockHttpServletRequest(method, "/x");
        r.setAttribute(Door.WHO, 1L);
        if (body != null) r.setContent(body);
        return r;
    }

    static byte[] wav() {
        int n = 2000;
        byte[] b = new byte[44 + n * 2];
        java.nio.ByteBuffer w = java.nio.ByteBuffer.wrap(b).order(java.nio.ByteOrder.LITTLE_ENDIAN);
        w.put("RIFF".getBytes()).putInt(36 + n * 2).put("WAVEfmt ".getBytes()).putInt(16)
         .putShort((short) 1).putShort((short) 1).putInt(8000).putInt(16000).putShort((short) 2).putShort((short) 16)
         .put("data".getBytes()).putInt(n * 2);
        for (int i = 0; i < n; i++) w.putShort((short) (Math.sin(i / 3.0) * 9000));
        return b;
    }

    /** A render as a library file carries it, with its audio taken out of this library. */
    Map<String, Object> renderRow(byte[] audio) throws Exception {
        MockHttpServletRequest up = asking("POST", audio);
        up.addHeader("X-Filename", "guest.wav");
        renders.upload(up);
        Map<String, Object> row = lib.of(1).query("SELECT * FROM renders").get(0);
        assertEquals(".wav", row.get("ext"));
        lib.of(1).run("DELETE FROM renders");
        Files.delete(blobs.pathFor(1, (String) row.get("digest")));
        return row;
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> bringIn(Map<String, Object> row, byte[] audio, String name) throws Exception {
        ByteArrayOutputStream raw = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(raw)) {
            z.putNextEntry(new ZipEntry("library.json"));
            z.write(JSON.writeValueAsBytes(Map.of("format", "jriter-library", "version", 2,
                    "tables", Map.of("renders", List.of(row)))));
            z.closeEntry();
            z.putNextEntry(new ZipEntry(name));
            z.write(audio);
            z.closeEntry();
        }
        return (Map<String, Object>) export.bringIn(asking("POST", raw.toByteArray()));
    }

    @Test
    void aGuestZipWithItsAudioComesInWhole() throws Exception {
        byte[] audio = wav();
        Map<String, Object> row = renderRow(audio);
        String digest = (String) row.get("digest");
        Map<String, Object> said = bringIn(row, audio, "audio/" + digest + ".wav");
        assertEquals(0, said.get("missing_audio"), said.toString());
        assertEquals(1, said.get("renders"), said.toString());
        assertTrue(Files.isRegularFile(blobs.pathFor(1, digest)));
    }

    @Test
    void anOlderCopyWithADoubledDotStillComesIn() throws Exception {
        byte[] audio = wav();
        Map<String, Object> row = renderRow(audio);
        String digest = (String) row.get("digest");
        Map<String, Object> said = bringIn(row, audio, "audio/" + digest + "..wav");
        assertEquals(0, said.get("missing_audio"), said.toString());
        assertTrue(Files.isRegularFile(blobs.pathFor(1, digest)));
    }

    @Test
    void aRenderYouAlreadyHaveIsNotAddedTwice() throws Exception {
        byte[] audio = wav();
        Map<String, Object> row = renderRow(audio);
        String name = "audio/" + row.get("digest") + ".wav";
        assertEquals(1, bringIn(row, audio, name).get("renders"));
        Map<String, Object> again = bringIn(row, audio, name);   // threw (UNIQUE digest) before
        assertEquals(0, again.get("renders"), again.toString());
        assertEquals(0, again.get("missing_audio"), again.toString());
        assertEquals(1, lib.of(1).query("SELECT id FROM renders").size());
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> bringInTables(Map<String, Object> tables) throws Exception {
        ByteArrayOutputStream raw = new ByteArrayOutputStream();
        try (ZipOutputStream z = new ZipOutputStream(raw)) {
            z.putNextEntry(new ZipEntry("library.json"));
            z.write(JSON.writeValueAsBytes(Map.of("format", "jriter-library", "version", 2, "tables", tables)));
            z.closeEntry();
        }
        return (Map<String, Object>) export.bringIn(asking("POST", raw.toByteArray()));
    }

    @Test
    void aDigestThatIsAPathOutsideTheLibraryIsMissingAudio() throws Exception {
        Path outside = Files.createTempFile("jriter-outside", ".wav");
        Files.write(outside, wav());
        String absolute = outside.toAbsolutePath().toString();
        String relative = "../../../../../../../../.." + absolute.replace('\\', '/').replaceFirst("^[A-Za-z]:", "");
        for (String digest : List.of(absolute, relative)) {
            Map<String, Object> song = Map.of("id", 1, "title", "A", "created_at", 1.0, "updated_at", 1.0);
            Map<String, Object> version = Map.of("id", 1, "song_id", 1, "n", 1, "digest", digest, "ext", ".wav", "created_at", 1.0);
            Map<String, Object> said = bringInTables(Map.of("songs", List.of(song), "versions", List.of(version)));
            assertEquals(1, said.get("missing_audio"), said.toString());
            assertEquals(0, lib.of(1).query("SELECT id FROM versions WHERE digest = ?", digest).size());
            assertTrue(Files.isRegularFile(outside), "the file outside the library was touched");
        }
        Files.deleteIfExists(outside);
    }

    @Test
    void aCopyWithAudioNamesItsFilesWithOneDot() throws Exception {
        MockHttpServletRequest up = asking("POST", wav());
        up.addHeader("X-Filename", "one.wav");
        renders.upload(up);
        MockHttpServletRequest get = asking("GET", null);
        get.setParameter("audio", "1");
        var answer = export.take(get);
        ByteArrayOutputStream raw = new ByteArrayOutputStream();
        ((StreamingResponseBody) answer.getBody()).writeTo(raw);
        int audioFiles = 0;
        try (ZipInputStream z = new ZipInputStream(new ByteArrayInputStream(raw.toByteArray()))) {
            for (ZipEntry e; (e = z.getNextEntry()) != null; ) {
                if (!e.getName().startsWith("audio/")) continue;
                audioFiles++;
                assertTrue(e.getName().matches("audio/[0-9a-f]{64}\\.\\w+"), e.getName());
            }
        }
        assertEquals(1, audioFiles);
    }

    @Test
    @SuppressWarnings("unchecked")
    void eraseForgetsTheGoogleAccountOnThisMachine() throws Exception {
        Path home = config.home(1);
        Files.writeString(home.resolve("youtube.json"), "{\"accounts\":{}}");
        Files.createDirectories(home.resolve("youtube").resolve("work"));
        Files.writeString(home.resolve("youtube").resolve("work").resolve("job.json"), "{}");
        String name = (String) ((Map<String, Object>) export.whatEraseTakes(asking("GET", null))).get("library");

        Map<String, Object> said = (Map<String, Object>) export.erase(asking("POST",
                JSON.writeValueAsString(Map.of("confirm", name)).getBytes(StandardCharsets.UTF_8)));
        assertFalse(Files.exists(home.resolve("youtube.json")), "the Google sign-in is still on disk");
        assertFalse(Files.exists(home.resolve("youtube")), "the YouTube folder is still there");
        assertTrue(((List<String>) said.get("gone")).stream().anyMatch(g -> g.contains("youtube.json")), said.toString());
    }
}
