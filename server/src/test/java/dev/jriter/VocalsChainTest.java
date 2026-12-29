package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** A take's chain: rack.js units and the two vocal-only kinds, old takes too; the shape only.
 *  Also: a number field that is NaN or Infinity is refused with 400 before anything is stored. */
class VocalsChainTest {
    Library lib;
    Blobs blobs;
    VocalsController vocals;
    SamplesController samples;
    VersionsController versions;
    long song;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-test");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        lib = new Library(config);
        blobs = new Blobs(config);
        Grave grave = new Grave(blobs);
        vocals = new VocalsController(lib, blobs, new Accounts(config), grave);
        samples = new SamplesController(lib, blobs);
        versions = new VersionsController(lib, blobs, grave);
        song = lib.of(1).insert("songs", Map.of("title", "A", "created_at", 1.0, "updated_at", 1.0));
    }

    MockHttpServletRequest upload(String name, String... headers) {
        MockHttpServletRequest r = new MockHttpServletRequest("POST", "/x");
        r.setAttribute(Door.WHO, 1L);
        r.addHeader("X-Filename", name);
        for (int i = 0; i < headers.length; i += 2) r.addHeader(headers[i], headers[i + 1]);
        r.setContent("some sound bytes".getBytes(StandardCharsets.UTF_8));
        return r;
    }

    MockHttpServletRequest patch(String json) {
        MockHttpServletRequest r = new MockHttpServletRequest("PATCH", "/x");
        r.setAttribute(Door.WHO, 1L);
        r.setContentType("application/json");
        r.setContent(json.getBytes(StandardCharsets.UTF_8));
        return r;
    }

    int stored() throws Exception {
        Path dir = blobs.dir(1);
        if (!Files.isDirectory(dir)) return 0;
        try (Stream<Path> s = Files.walk(dir)) {
            return (int) s.filter(Files::isRegularFile).count();
        }
    }

    void refused(Runnable call) throws Exception {
        ApiError e = assertThrows(ApiError.class, call::run);
        assertEquals(400, e.status);
        assertEquals(0, stored());
    }

    @SuppressWarnings("unchecked")
    String takeId(Object added) {
        return String.valueOf(((Map<String, Object>) ((Map<String, Object>) added).get("take")).get("id"));
    }

    String newTake() throws Exception {
        return takeId(vocals.add(upload("take.webm", "X-Duration", "2", "X-Offset", "1"), String.valueOf(song)));
    }

    Map<String, Object> row(String table, String id) {
        return lib.of(1).one("SELECT * FROM " + table + " WHERE id = ?", Long.parseLong(id));
    }

    @Test
    void aNonFiniteTakeDurationOrOffsetIsRefusedBeforeStoring() throws Exception {
        for (String bad : List.of("NaN", "Infinity", "-Infinity", "1e999")) {
            refused(() -> { try { vocals.add(upload("take.webm", "X-Duration", bad), String.valueOf(song)); } catch (java.io.IOException e) { throw new RuntimeException(e); } });
            refused(() -> { try { vocals.add(upload("take.webm", "X-Offset", bad), String.valueOf(song)); } catch (java.io.IOException e) { throw new RuntimeException(e); } });
        }
    }

    @Test
    void aNonFiniteGainOrOffsetPatchIsRefusedAndTheTakeIsUnchanged() throws Exception {
        String id = newTake();
        for (String field : List.of("gain", "offset"))
            for (String bad : List.of("\"NaN\"", "\"Infinity\"", "\"-Infinity\"", "1e999")) {
                ApiError e = assertThrows(ApiError.class, () -> {
                    try { vocals.change(patch("{\"" + field + "\":" + bad + "}"), id); } catch (Exception x) { throw x instanceof RuntimeException r ? r : new RuntimeException(x); }
                });
                assertEquals(400, e.status);
            }
        Map<String, Object> r = row("vocal_takes", id);
        assertEquals(1.0, ((Number) r.get("gain")).doubleValue());
        assertEquals(1.0, ((Number) r.get("offset")).doubleValue());
    }

    @Test
    void finiteTakeNumbersStillWorkAndClamp() throws Exception {
        String id = takeId(vocals.add(upload("take.webm", "X-Duration", "2.5", "X-Offset", "-3"), String.valueOf(song)));
        Map<String, Object> r = row("vocal_takes", id);
        assertEquals(2.5, ((Number) r.get("duration")).doubleValue());
        assertEquals(0.0, ((Number) r.get("offset")).doubleValue());
        vocals.change(patch("{\"gain\":9,\"offset\":\"1.5\"}"), id);
        r = row("vocal_takes", id);
        assertEquals(4.0, ((Number) r.get("gain")).doubleValue());
        assertEquals(1.5, ((Number) r.get("offset")).doubleValue());
    }

    @Test
    void aNonFiniteSampleDurationIsRefusedBeforeStoring() throws Exception {
        for (String bad : List.of("NaN", "Infinity", "1e999"))
            refused(() -> { try { samples.add(upload("a.wav", "X-Duration", bad)); } catch (java.io.IOException e) { throw new RuntimeException(e); } });
    }

    @Test
    void aFiniteSampleDurationIsKept() throws Exception {
        samples.add(upload("a.wav", "X-Duration", "1.25"));
        assertEquals(1, stored());
    }

    @Test
    void aNonFiniteVersionDurationHeaderIsRefusedBeforeStoring() throws Exception {
        for (String bad : List.of("NaN", "Infinity", "1e999"))
            refused(() -> { try { versions.upload(upload("a.mp3", "X-Duration", bad), String.valueOf(song)); } catch (java.io.IOException e) { throw new RuntimeException(e); } });
    }

    @Test
    void aNonFiniteVersionDurationPatchIsRefused() {
        long v = lib.of(1).insert("versions", Map.of("song_id", song, "n", 1, "digest", "d", "created_at", 1.0));
        for (String bad : List.of("\"NaN\"", "\"Infinity\"", "1e999")) {
            ApiError e = assertThrows(ApiError.class, () -> versions.patch(patch("{\"duration\":" + bad + "}"), String.valueOf(v)));
            assertEquals(400, e.status);
        }
        assertEquals(0.0, ((Number) row("versions", String.valueOf(v)).get("duration")).doubleValue());
        versions.patch(patch("{\"duration\":3.5}"), String.valueOf(v));
        assertEquals(3.5, ((Number) row("versions", String.valueOf(v)).get("duration")).doubleValue());
    }

    @Test
    void theNewShapePasses() {
        Map<String, Object> eq = Map.of("id", "eq", "type", "eq", "on", true,
                "bands", List.of(Map.of("id", "b1", "type", "highpass", "freq", 80)));
        assertDoesNotThrow(() -> VocalsController.checkChain(List.of(eq,
                Map.of("id", "u1", "type", "reverb", "on", true, "size", 2.5),
                Map.of("id", "u2", "type", "autotune", "on", true, "key", 3, "scale", "major"),
                Map.of("id", "u3", "type", "sidechain", "on", true, "dir", "voice"))));
    }

    @Test
    void anOldTakePasses() {
        assertDoesNotThrow(() -> VocalsController.checkChain(List.of(
                Map.of("type", "eq", "on", true, "lowcut", 80, "low", 0),
                Map.of("type", "limiter", "on", true, "threshold", -12))));
    }

    @Test
    void badShapesAreRefused() {
        assertThrows(ApiError.class, () -> VocalsController.checkChain("nope"));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of(Map.of("type", "flanger"))));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of("junk")));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(Collections.nCopies(17, Map.of("type", "gain"))));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of(Map.of("type", "eq", "bands", "x"))));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of(
                Map.of("type", "eq", "bands", Collections.nCopies(25, Map.of("type", "peaking"))))));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of(Map.of("type", "eq", "bands", List.of(1)))));
    }
}
