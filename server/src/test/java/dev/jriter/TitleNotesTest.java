package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.function.Function;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** Song and album titles are cut to 200 characters; notes must be text of at most 20000. */
class TitleNotesTest {
    AlbumsController albums;
    SongsController songs;
    long song, album;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-test");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        Library lib = new Library(config);
        Blobs blobs = new Blobs(config);
        Grave grave = new Grave(blobs);
        albums = new AlbumsController(lib, blobs, grave);
        songs = new SongsController(lib, new Accounts(config), grave);
        song = lib.of(1).insert("songs", Map.of("title", "A", "created_at", 1.0, "updated_at", 1.0));
        album = lib.of(1).insert("albums", Map.of("title", "A", "created_at", 1.0, "updated_at", 1.0));
    }

    MockHttpServletRequest req(String json) {
        MockHttpServletRequest r = new MockHttpServletRequest("POST", "/x");
        r.setAttribute(Door.WHO, 1L);
        r.setContentType("application/json");
        r.setContent(json.getBytes(StandardCharsets.UTF_8));
        return r;
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> inner(Object out, String key) {
        return (Map<String, Object>) ((Map<String, Object>) out).get(key);
    }

    /** Each of the four writes, as a function of the JSON body, answering the stored row. */
    Map<String, Function<String, Map<String, Object>>> writes() {
        return Map.of(
            "song create", j -> inner(songs.create(req(j)), "song"),
            "song update", j -> inner(songs.update(req(j), String.valueOf(song)), "song"),
            "album create", j -> inner(albums.create(req(j)), "album"),
            "album update", j -> inner(albums.update(req(j), String.valueOf(album)), "album"));
    }

    @Test
    void longTitleIsCutTo200() {
        String body = "{\"title\":\"" + "x".repeat(500) + "\"}";
        writes().forEach((name, w) -> assertEquals(200, String.valueOf(w.apply(body).get("title")).length(), name));
    }

    @Test
    void notesThatAreNotTextGet400() {
        for (String bad : new String[] {"{\"x\":1}", "[1]", "5", "true"}) {
            String body = "{\"title\":\"t\",\"notes\":" + bad + "}";
            writes().forEach((name, w) -> {
                ApiError e = assertThrows(ApiError.class, () -> w.apply(body), name + " " + bad);
                assertEquals(400, e.status);
            });
        }
    }

    @Test
    void notesLengthIsCapped() {
        String over = "{\"title\":\"t\",\"notes\":\"" + "n".repeat(20001) + "\"}";
        String at = "{\"title\":\"t\",\"notes\":\"" + "n".repeat(20000) + "\"}";
        writes().forEach((name, w) -> {
            assertEquals(400, assertThrows(ApiError.class, () -> w.apply(over), name).status);
            assertEquals(20000, String.valueOf(w.apply(at).get("notes")).length(), name);
        });
    }

    @Test
    void emptyNotesStayEmpty() {
        writes().forEach((name, w) -> {
            assertEquals("", w.apply("{\"title\":\"t\",\"notes\":null}").get("notes"), name);
            assertEquals("", w.apply("{\"title\":\"t\",\"notes\":false}").get("notes"), name);
        });
    }
}
