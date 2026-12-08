package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** Named DAW projects on the server: made, listed, renamed, saved, deleted into the bin and brought back. */
class DawFilesTest {
    static final String PROJECT = "{\"format\":\"jriter-daw\",\"tracks\":[]}";
    DawFilesController files;
    GraveController graveApi;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-dawfiles");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        Library lib = new Library(config);
        Grave grave = new Grave(new Blobs(config));
        files = new DawFilesController(lib, grave);
        graveApi = new GraveController(lib, grave);
    }

    static MockHttpServletRequest as(long who, String json) {
        MockHttpServletRequest r = new MockHttpServletRequest("POST", "/api/daw/files");
        r.setAttribute(Door.WHO, who);
        r.setContentType("application/json");
        r.setContent((json == null ? "" : json).getBytes(StandardCharsets.UTF_8));
        return r;
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> create(long who, String name, String text) {
        String body = "{\"name\":\"" + name + "\"" + (text == null ? "" : ",\"text\":" + com.fasterxml.jackson.databind.node.TextNode.valueOf(text)) + "}";
        return (Map<String, Object>) files.create(as(who, body));
    }

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> list(long who) {
        return (List<Map<String, Object>>) ((Map<String, Object>) files.list(as(who, null))).get("files");
    }

    @Test
    void createListGetRenameSave() {
        Map<String, Object> a = create(1, "  Beat  ", PROJECT);
        assertEquals("Beat", a.get("name"));
        assertEquals(PROJECT, a.get("text"));
        assertEquals(1, list(1).size());
        assertFalse(list(1).get(0).containsKey("text"), "the list has no texts");
        String id = String.valueOf(a.get("id"));
        files.save(as(1, "{\"name\":\"Bass\"}"), id);
        assertEquals("Bass", list(1).get(0).get("name"));
        String more = "{\"format\":\"jriter-daw\",\"tracks\":[],\"bpm\":99}";
        files.save(as(1, "{\"text\":" + com.fasterxml.jackson.databind.node.TextNode.valueOf(more) + "}"), id);
        @SuppressWarnings("unchecked") Map<String, Object> got = (Map<String, Object>) files.get(as(1, null), id);
        assertEquals(more, got.get("text"));
        assertEquals("Bass", got.get("name"));
    }

    @Test
    void refusesGarbageAndOtherAccounts() {
        assertThrows(ApiError.class, () -> create(1, "x", "not a project"));
        Map<String, Object> a = create(1, "Mine", PROJECT);
        String id = String.valueOf(a.get("id"));
        assertEquals(0, list(2).size());
        ApiError e = assertThrows(ApiError.class, () -> files.get(as(2, null), id));
        assertEquals(404, e.status);
        assertThrows(ApiError.class, () -> files.get(as(1, null), "nope"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void deleteGoesToTheBinAndComesBack() {
        Map<String, Object> a = create(1, "Song", PROJECT);
        String id = String.valueOf(a.get("id"));
        Map<String, Object> gone = (Map<String, Object>) files.remove(as(1, null), id);
        assertEquals(0, list(1).size());
        List<Map<String, Object>> bin = (List<Map<String, Object>>) ((Map<String, Object>) graveApi.listing(as(1, null))).get("items");
        assertEquals(1, bin.size());
        assertEquals("daw", bin.get(0).get("kind"));
        assertEquals("DAW project", bin.get(0).get("kind_said"));
        graveApi.bringBack(as(1, null), String.valueOf(gone.get("grave")));
        assertEquals(1, list(1).size());
        assertEquals("Song", list(1).get(0).get("name"));
        Map<String, Object> back = (Map<String, Object>) files.get(as(1, null), String.valueOf(list(1).get(0).get("id")));
        assertEquals(PROJECT, back.get("text"));
    }
}
