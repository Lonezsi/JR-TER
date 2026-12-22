package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** The most-opened lists take any limit but answer between 1 and 200 rows (SQLite's LIMIT -1 means no limit). */
class MostOpenedLimitTest {
    AlbumsController albums;
    SongsController songs;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-test");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        Library lib = new Library(config);
        Blobs blobs = new Blobs(config);
        Grave grave = new Grave(blobs);
        albums = new AlbumsController(lib, blobs, grave);
        songs = new SongsController(lib, new Accounts(config), grave);
        for (int i = 0; i < 205; i++) {
            lib.of(1).insert("songs", Map.of("title", "s" + i, "opened", 1, "created_at", 1.0, "updated_at", 1.0));
            lib.of(1).insert("albums", Map.of("title", "a" + i, "opened", 1, "created_at", 1.0, "updated_at", 1.0));
        }
    }

    MockHttpServletRequest req(String limit) {
        MockHttpServletRequest r = new MockHttpServletRequest("GET", "/x");
        r.setAttribute(Door.WHO, 1L);
        if (limit != null) r.setParameter("limit", limit);
        return r;
    }

    @SuppressWarnings("unchecked")
    int count(Object out, String key) {
        return ((List<Object>) ((Map<String, Object>) out).get(key)).size();
    }

    void check(String limit, int want) {
        assertEquals(want, count(songs.mostOpened(req(limit)), "songs"), "songs limit=" + limit);
        assertEquals(want, count(albums.mostOpened(req(limit)), "albums"), "albums limit=" + limit);
    }

    @Test
    void negativeLimitGivesOneRow() { check("-1", 1); }

    @Test
    void zeroLimitGivesOneRow() { check("0", 1); }

    @Test
    void hugeLimitIsCappedAt200() { check("999", 200); }

    @Test
    void noLimitGivesSix() { check(null, 6); }
}
