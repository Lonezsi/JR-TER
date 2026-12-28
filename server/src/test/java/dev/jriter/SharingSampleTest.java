package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** A guest may keep the samples a DAW project already uses but not write in new ones:
 *  SharingController.belongs serves a sample to a guest when the project text names it. */
class SharingSampleTest {
    DawController daw;
    long song;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-test");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        Library lib = new Library(config);
        daw = new DawController(lib, new Accounts(config));
        song = lib.of(1).insert("songs", Map.of("title", "A", "created_at", 1.0, "updated_at", 1.0));
    }

    static String text(int... samples) {
        StringBuilder s = new StringBuilder("{\"tracks\":[]");
        for (int n : samples) s.append(",\"s").append(n).append("\":\"/api/samples/").append(n).append("/audio\"");
        return s.append("}").toString();
    }

    MockHttpServletRequest put(boolean guest, String text, int base) {
        MockHttpServletRequest r = new MockHttpServletRequest("PUT", "/api/songs/" + song + "/daw");
        r.setAttribute(Door.WHO, 1L);
        if (guest) r.setAttribute(Api.GUEST, 2L);
        r.setContentType("application/json");
        String body = "{\"base\":" + base + ",\"text\":" + new com.fasterxml.jackson.databind.ObjectMapper().valueToTree(text) + "}";
        r.setContent(body.getBytes(StandardCharsets.UTF_8));
        return r;
    }

    MockHttpServletRequest get() {
        MockHttpServletRequest r = new MockHttpServletRequest("GET", "/api/songs/" + song + "/daw");
        r.setAttribute(Door.WHO, 1L);
        return r;
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> saved() { return (Map<String, Object>) daw.get(get(), String.valueOf(song)); }

    @Test
    void guestAddingANewSampleGets403AndNothingIsStored() {
        daw.put(put(false, text(1), 0), String.valueOf(song));
        ApiError e = assertThrows(ApiError.class, () -> daw.put(put(true, text(1, 2), 1), String.valueOf(song)));
        assertEquals(403, e.status);
        assertEquals(text(1), saved().get("text"));
    }

    @Test
    void guestKeepingAnExistingSampleIsFine() {
        daw.put(put(false, text(1), 0), String.valueOf(song));
        Object out = daw.put(put(true, text(1), 1), String.valueOf(song));
        assertEquals(false, ((Map<?, ?>) out).get("conflict"));
    }

    @Test
    void guestRemovingASampleIsFine() {
        daw.put(put(false, text(1), 0), String.valueOf(song));
        Object out = daw.put(put(true, text(), 1), String.valueOf(song));
        assertEquals(false, ((Map<?, ?>) out).get("conflict"));
    }

    @Test
    void guestsFirstSaveCannotNameASample() {
        ApiError e = assertThrows(ApiError.class, () -> daw.put(put(true, text(5), 0), String.valueOf(song)));
        assertEquals(403, e.status);
    }

    @Test
    void ownerMayAddANewSample() {
        daw.put(put(false, text(1), 0), String.valueOf(song));
        Object out = daw.put(put(false, text(1, 3), 1), String.valueOf(song));
        assertEquals(false, ((Map<?, ?>) out).get("conflict"));
    }
}
