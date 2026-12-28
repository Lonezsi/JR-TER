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

/** What the grave keeps: DAW projects, audio a sample uses, and entries that could not come back. */
class GraveTest {
    Library lib;
    Grave grave;
    Blobs blobs;
    GraveController api;
    Library.Db db;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-grave");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        lib = new Library(config);
        blobs = new Blobs(config);
        blobs.setLibrary(lib);
        grave = new Grave(blobs);
        api = new GraveController(lib, grave);
        db = lib.of(1);
    }

    static MockHttpServletRequest as(long who) {
        MockHttpServletRequest r = new MockHttpServletRequest("POST", "/api/grave");
        r.setAttribute(Door.WHO, who);
        return r;
    }

    long song(String title) {
        return db.insert("songs", new java.util.LinkedHashMap<>(Map.<String, Object>of("title", title, "created_at", 1, "updated_at", 1)));
    }

    long graveCount() {
        return ((Number) db.one("SELECT COUNT(*) AS n FROM grave").get("n")).longValue();
    }

    @Test
    void aSongKeepsItsDawProjectThroughTheGrave() {
        long id = song("Keeper");
        String text = "{\"format\":\"jriter-daw\",\"tracks\":[]}";
        db.run("INSERT INTO daw_projects (song_id, text, rev, updated_at, updated_by) VALUES (?, ?, 3, 1, 1)", id, text);
        long entry = grave.burySong(db, 1, id);
        db.run("DELETE FROM songs WHERE id = ?", id);
        assertNull(db.one("SELECT 1 FROM daw_projects WHERE song_id = ?", id));
        api.bringBack(as(1), String.valueOf(entry));
        Map<String, Object> back = db.one("SELECT text, rev FROM daw_projects WHERE song_id = ?", id);
        assertNotNull(back, "the DAW project did not come back");
        assertEquals(text, back.get("text"));
        assertEquals(3L, ((Number) back.get("rev")).longValue());
    }

    @Test
    void emptyingTheGraveKeepsAudioASampleUses() throws Exception {
        Path f = Files.createTempFile("jriter-grave", ".wav");
        Files.write(f, "some audio bytes".getBytes(StandardCharsets.UTF_8));
        String digest = blobs.putPath(1, f).digest();
        long song = song("Shared");
        long render = db.insert("renders", new java.util.LinkedHashMap<>(Map.<String, Object>of(
                "song_id", song, "filename", "a.wav", "digest", digest, "created_at", 1)));
        db.run("INSERT INTO samples (name, digest, ext, created_at) VALUES ('a', ?, '.wav', 1)", digest);
        grave.buryRender(db, 1, render);
        db.run("DELETE FROM renders WHERE id = ?", render);
        api.empty(as(1));
        assertTrue(Files.isRegularFile(blobs.pathFor(1, digest)), "the sample's audio was deleted");
    }

    @Test
    void bringingBackWithNothingToBelongToIs409AndKeepsTheEntry() {
        long song = song("Gone");
        long version = db.insert("versions", new java.util.LinkedHashMap<>(Map.<String, Object>of(
                "song_id", song, "n", 1, "digest", "abc", "created_at", 1)));
        long entry = grave.buryVersion(db, 1, version);
        db.run("DELETE FROM versions WHERE id = ?", version);
        db.run("DELETE FROM songs WHERE id = ?", song);
        long before = graveCount();
        ApiError e = assertThrows(ApiError.class, () -> api.bringBack(as(1), String.valueOf(entry)));
        assertEquals(409, e.status);
        assertEquals(before, graveCount(), "the entry was lost");
    }
}
