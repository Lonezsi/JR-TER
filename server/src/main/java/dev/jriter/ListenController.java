package dev.jriter;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Listen links: anyone holding the token can hear one song, signed out, until the link runs out or is
 * taken back. Not a share: no account, no edit rights, and nothing here reaches the guest proxy.
 * The open routes (/api/listen/...) are the only part the door lets through without a session.
 */
@RestController
public class ListenController {
    private static final String LINK_CLOSED = "That link is not open. It may have run out, or been taken back.";
    private static final double HUNDRED_YEARS = 100 * 365.25 * 86400;

    private final Library library;
    private final Accounts accounts;

    public ListenController(Library library, Accounts accounts) {
        this.library = library;
        this.accounts = accounts;
    }

    /** null, 0 or false is forever (0); otherwise a time in the future, at most 100 years away. */
    static double expiry(Object v) {
        if (v == null || Boolean.FALSE.equals(v)) return 0;
        double at;
        try {
            at = v instanceof Number n ? n.doubleValue() : Double.parseDouble(String.valueOf(v).strip());
        } catch (NumberFormatException e) {
            throw new ApiError("expires_at must be 0 (forever) or a time in the future");
        }
        if (at == 0) return 0;
        double now = Accounts.now();
        if (Double.isNaN(at) || at <= now || at > now + HUNDRED_YEARS)
            throw new ApiError("expires_at must be 0 (forever) or a time in the future");
        return at;
    }

    private Map<String, Object> mySong(long me, Object songId) {
        Map<String, Object> row = library.of(me).one(
                "SELECT id, title, current_version_id, created_at FROM songs WHERE id = ?", songId);
        if (row == null) throw new ApiError("No such song.", 404);
        return row;
    }

    private Map<String, Object> out(Map<String, Object> link) {
        double at = Accounts.dbl(link.get("expires_at"));
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("id", link.get("id"));
        o.put("path", "/#/listen/" + link.get("token"));
        o.put("created_at", link.get("created_at"));
        o.put("expires_at", at);
        o.put("plays", link.get("plays"));
        o.put("open", at == 0 || at > Accounts.now());
        return o;
    }

    private Map<String, Object> mine(long me, String id) {
        Map<String, Object> link = accounts.listenLink(SharingController.id(id, "id"));
        if (link == null || Accounts.num(link.get("from_account")) != me || Accounts.dbl(link.get("revoked_at")) != 0)
            throw new ApiError("No such link.", 404);
        return link;
    }

    // -- the owner's side -------------------------------------------------------------
    @PostMapping("/api/songs/{id}/listen-links")
    public Object make(HttpServletRequest req, @PathVariable String id) {
        long me = Api.acct(req);
        long songId = SharingController.id(id, "id");
        mySong(me, songId);
        double at = expiry(Body.json(req).get("expires_at"));
        Object[] made = accounts.makeListenLink(me, songId, at);
        return out(accounts.listenLink(Accounts.num(made[0])));
    }

    @GetMapping("/api/songs/{id}/listen-links")
    public Object list(HttpServletRequest req, @PathVariable String id) {
        long me = Api.acct(req);
        long songId = SharingController.id(id, "id");
        mySong(me, songId);
        List<Object> links = new ArrayList<>();
        for (Map<String, Object> l : accounts.listenLinksFrom(me, songId)) links.add(out(l));
        return Map.of("links", links);
    }

    @PatchMapping("/api/listen-links/{id}")
    public Object change(HttpServletRequest req, @PathVariable String id) {
        Map<String, Object> link = mine(Api.acct(req), id);
        Map<String, Object> data = Body.json(req);
        if (!data.containsKey("expires_at")) throw new ApiError("expires_at is required");
        accounts.setListenExpiry(Accounts.num(link.get("id")), expiry(data.get("expires_at")));
        return out(accounts.listenLink(Accounts.num(link.get("id"))));
    }

    @DeleteMapping("/api/listen-links/{id}")
    public Object revoke(HttpServletRequest req, @PathVariable String id) {
        Map<String, Object> link = mine(Api.acct(req), id);
        accounts.revokeListenLink(Accounts.num(link.get("id")));
        return Map.of("revoked", link.get("id"));
    }

    // -- whoever holds the link (no session) --------------------------------------------
    private Map<String, Object> open(String token) {
        Map<String, Object> link = accounts.liveListenLink(token);
        if (link == null) throw new ApiError(LINK_CLOSED, 404);
        return link;
    }

    /** The song behind a link; 410 when it is gone or is a different song that got the old id. */
    private Map<String, Object> songOf(Map<String, Object> link) {
        Map<String, Object> row = library.of(Accounts.num(link.get("from_account"))).one(
                "SELECT id, title, current_version_id, created_at FROM songs WHERE id = ?", link.get("song_id"));
        if (row == null || Accounts.dbl(row.get("created_at")) > Accounts.dbl(link.get("created_at")))
            throw new ApiError("The song behind this link is gone.", 410);
        return row;
    }

    private static long versionOf(Map<String, Object> song) {
        return song.get("current_version_id") == null ? 0 : Accounts.num(song.get("current_version_id"));
    }

    @GetMapping("/api/listen/{token}")
    public Object info(@PathVariable String token) {
        Map<String, Object> link = open(token);
        Map<String, Object> song = songOf(link);
        long owner = Accounts.num(link.get("from_account"));
        Library.Db db = library.of(owner);
        long v = versionOf(song);
        Map<String, Object> version = v == 0 ? null : db.one("SELECT duration FROM versions WHERE id = ?", v);
        Object art = null;
        if (db.tableExists("artwork")) {
            Map<String, Object> a = db.one("SELECT id FROM artwork WHERE song_id = ? ORDER BY position, id LIMIT 1", song.get("id"));
            if (a != null) art = a.get("id");
        }
        Map<String, Object> from = accounts.pub(accounts.byId(owner));
        accounts.countListen(Accounts.num(link.get("id")));
        Map<String, Object> o = new LinkedHashMap<>();
        o.put("title", song.get("title"));
        o.put("from", from == null ? "somebody" : from.get("name"));
        o.put("can_play", v != 0);
        o.put("duration", version == null ? 0 : version.get("duration"));
        o.put("art", art);
        o.put("expires_at", Accounts.dbl(link.get("expires_at")));
        return o;
    }

    @GetMapping("/api/listen/{token}/audio")
    public void audio(HttpServletRequest req, HttpServletResponse res, @PathVariable String token) throws Exception {
        Map<String, Object> link = open(token);
        long v = versionOf(songOf(link));
        if (v == 0) throw new ApiError("There is nothing to hear on this song yet.", 404);
        forward(req, res, Accounts.num(link.get("from_account")), "/api/versions/" + v + "/audio");
    }

    @GetMapping("/api/listen/{token}/artwork/{image}")
    public void artwork(HttpServletRequest req, HttpServletResponse res, @PathVariable String token,
                        @PathVariable String image) throws Exception {
        Map<String, Object> link = open(token);
        Map<String, Object> song = songOf(link);
        long owner = Accounts.num(link.get("from_account"));
        long want = SharingController.id(image, "image");
        Library.Db db = library.of(owner);
        if (!db.tableExists("artwork") || db.one("SELECT id FROM artwork WHERE id = ? AND song_id = ?", want, song.get("id")) == null)
            throw new ApiError("That picture is not part of this song.", 404);
        forward(req, res, owner, "/api/artwork/" + want + "/image");
    }

    private static void forward(HttpServletRequest req, HttpServletResponse res, long as, String path) throws Exception {
        req.setAttribute(Door.WHO, as);
        req.getRequestDispatcher(path).forward(req, res);
    }
}
