package dev.jriter;

import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The named projects of the loose DAW (#/daw), kept in the account's library as the plain text
 * songToText makes. They are not tied to a song (those are DawController's). Deleting buries the
 * project in the bin like everything else, so it can come back.
 */
@RestController
public class DawFilesController {
    static final int MAX_NAME = 80;
    static final int MAX_FILES = 500;
    private final Library library;
    private final Grave grave;

    public DawFilesController(Library library, Grave grave) {
        this.library = library;
        this.grave = grave;
    }

    private static String name(Object raw, String fallback) {
        String n = raw instanceof String s ? s.strip() : "";
        if (n.isEmpty()) return fallback;
        return n.length() > MAX_NAME ? n.substring(0, MAX_NAME) : n;
    }

    private static Map<String, Object> row(Map<String, Object> r, boolean withText) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", Accounts.num(r.get("id")));
        out.put("name", r.get("name"));
        out.put("updated_at", Accounts.dbl(r.get("updated_at")));
        if (withText) out.put("text", r.get("text"));
        return out;
    }

    private static Map<String, Object> find(Library.Db db, String id) {
        Map<String, Object> r = null;
        try {
            r = db.one("SELECT * FROM daw_files WHERE id = ?", Long.parseLong(id.strip()));
        } catch (NumberFormatException e) {
            // falls through to the 404
        }
        if (r == null) throw new ApiError("That project is gone.", 404);
        return r;
    }

    /** A text a project may hold: a DAW project (or empty, for a new one). */
    private static String text(Object raw) {
        if (raw == null || "".equals(raw)) return "";
        DawController.checkText(raw);
        return (String) raw;
    }

    @GetMapping("/api/daw/files")
    public Object list(HttpServletRequest req) {
        Library.Db db = library.of(Api.acct(req));
        List<Map<String, Object>> rows = db.query("SELECT id, name, updated_at FROM daw_files ORDER BY updated_at DESC, id DESC");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("files", rows.stream().map(r -> row(r, false)).toList());
        return out;
    }

    @PostMapping("/api/daw/files")
    public Object create(HttpServletRequest req) {
        Library.Db db = library.of(Api.acct(req));
        Map<String, Object> body = Body.json(req);
        if (Accounts.num(db.one("SELECT COUNT(*) AS n FROM daw_files").get("n")) >= MAX_FILES)
            throw new ApiError("That is as many DAW projects as one account can have.");
        double now = Accounts.now();
        Map<String, Object> v = new LinkedHashMap<>();
        v.put("name", name(body.get("name"), "Untitled"));
        v.put("text", text(body.get("text")));
        v.put("created_at", now);
        v.put("updated_at", now);
        long id = db.insert("daw_files", v);
        return row(find(db, String.valueOf(id)), true);
    }

    @GetMapping("/api/daw/files/{id}")
    public Object get(HttpServletRequest req, @PathVariable String id) {
        return row(find(library.of(Api.acct(req)), id), true);
    }

    @PutMapping("/api/daw/files/{id}")
    public Object save(HttpServletRequest req, @PathVariable String id) {
        Library.Db db = library.of(Api.acct(req));
        Map<String, Object> cur = find(db, id);
        Map<String, Object> body = Body.json(req);
        String name = body.containsKey("name") ? name(body.get("name"), (String) cur.get("name")) : (String) cur.get("name");
        String text = body.containsKey("text") ? text(body.get("text")) : (String) cur.get("text");
        db.run("UPDATE daw_files SET name = ?, text = ?, updated_at = ? WHERE id = ?", name, text, Accounts.now(), cur.get("id"));
        return row(find(db, id), false);
    }

    @DeleteMapping("/api/daw/files/{id}")
    public Object remove(HttpServletRequest req, @PathVariable String id) {
        long acct = Api.acct(req);
        Library.Db db = library.of(acct);
        Map<String, Object> cur = find(db, id);
        long graveId = grave.buryDawFile(db, acct, cur.get("id"));
        db.run("DELETE FROM daw_files WHERE id = ?", cur.get("id"));
        return Map.of("grave", graveId);
    }
}
