package dev.jriter;

import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The Inbox's Messages tab: what other people did that concerns you. Nothing is stored for it:
 * every message is worked out from what already exists (shares, guest edits, used invites, the
 * release notes), so there is nothing to migrate and nothing to keep in step. Each source is
 * read for the signed-in account only.
 */
@RestController
public class InboxController {
    private static final int MOST = 100;
    private final Library library;
    private final Accounts accounts;
    private final SharingController sharing;
    private final DevlogController devlog;

    public InboxController(Library library, Accounts accounts, SharingController sharing, DevlogController devlog) {
        this.library = library;
        this.accounts = accounts;
        this.sharing = sharing;
        this.devlog = devlog;
    }

    private static Map<String, Object> msg(String id, String kind, double at, String who, String handle, String title, String text) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", id);
        m.put("kind", kind);
        m.put("at", at);
        m.put("who", who);
        m.put("who_handle", handle);
        m.put("title", title);
        m.put("text", text);
        return m;
    }

    private String[] person(long id) {
        Map<String, Object> p = id == 0 ? null : accounts.pub(accounts.byId(id));
        if (p == null) return new String[] {"somebody", ""};
        String handle = String.valueOf(p.get("handle"));
        String name = String.valueOf(p.get("name"));
        return new String[] {name.isEmpty() || name.equals("null") ? handle : name, handle};
    }

    @GetMapping("/api/inbox/messages")
    @SuppressWarnings("unchecked")
    public Object messages(HttpServletRequest req) {
        long me = Api.acct(req);
        List<Map<String, Object>> out = new ArrayList<>();

        try { // songs shared with me
            Map<String, Object> got = (Map<String, Object>) sharing.sharedWithMe(req);
            for (Object o : (List<Object>) got.get("shared")) {
                Map<String, Object> r = (Map<String, Object>) o;
                Map<String, Object> m = msg("shared:" + r.get("share"), "shared", Accounts.dbl(r.get("created_at")),
                        String.valueOf(r.get("from")), String.valueOf(r.get("from_handle")), String.valueOf(r.get("title")), "");
                m.put("share", r.get("share"));
                out.add(m);
            }
        } catch (RuntimeException e) { /* one source failing must not hide the others */ }

        try { // people who now have one of my songs
            Library.Db db = library.of(me);
            for (Map<String, Object> s : accounts.sharesFrom(me, null)) {
                long to = Accounts.num(s.get("to_account"));
                if (to == Accounts.NOBODY_YET) continue;
                Map<String, Object> song = db.one("SELECT title FROM songs WHERE id = ?", s.get("song_id"));
                if (song == null) continue;
                String[] who = person(to);
                Map<String, Object> m = msg("joined:" + s.get("id"), "joined", Accounts.dbl(s.get("created_at")),
                        who[0], who[1], String.valueOf(song.get("title")), "");
                m.put("song", s.get("song_id"));
                out.add(m);
            }
        } catch (RuntimeException e) { }

        try { // changes a guest made to my songs, that are still standing
            Library.Db db = library.of(me);
            if (db.tableExists("guest_edits"))
                for (Map<String, Object> r : db.query("SELECT g.id, g.account, g.what, g.updated_at, g.song_id, s.title "
                        + "FROM guest_edits g JOIN songs s ON s.id = g.song_id WHERE g.undone_at = 0 "
                        + "ORDER BY g.updated_at DESC LIMIT 50")) {
                    String[] who = person(Accounts.num(r.get("account")));
                    Map<String, Object> m = msg("edit:" + r.get("id"), "edit", Accounts.dbl(r.get("updated_at")),
                            who[0], who[1], String.valueOf(r.get("title")), String.valueOf(r.get("what")));
                    m.put("song", r.get("song_id"));
                    m.put("edit", r.get("id"));
                    out.add(m);
                }
        } catch (RuntimeException e) { }

        if (me == Accounts.OWNER) try { // invites somebody used
            for (Map<String, Object> inv : accounts.invitesBy(me)) {
                if (!Boolean.TRUE.equals(inv.get("used"))) continue;
                String[] who = person(Accounts.num(inv.get("used_by")));
                out.add(msg("invite:" + inv.get("id"), "invite", Accounts.dbl(inv.get("used_at")), who[0], who[1], "",
                        String.valueOf(inv.get("note"))));
            }
        } catch (RuntimeException e) { }

        try { // the newest release notes
            List<Map<String, Object>> all = devlog.entries();
            for (Map<String, Object> e : all.subList(0, Math.min(3, all.size()))) {
                double at = LocalDate.parse(String.valueOf(e.get("date"))).atTime(12, 0).toEpochSecond(ZoneOffset.UTC);
                List<Object> notes = e.get("notes") instanceof List<?> l ? (List<Object>) l : List.of();
                out.add(msg("notice:" + e.get("version"), "notice", at, "JR!TER", "",
                        "JR!TER " + e.get("version") + ": " + e.get("title"), notes.isEmpty() ? "" : String.valueOf(notes.get(0))));
            }
        } catch (RuntimeException e) { }

        out.sort(Comparator.comparingDouble((Map<String, Object> m) -> (Double) m.get("at")).reversed());
        return Map.of("messages", out.size() > MOST ? out.subList(0, MOST) : out);
    }
}