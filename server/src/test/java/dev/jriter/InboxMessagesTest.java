package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** The Inbox's Messages: shares, joins and guest edits show for the right account and nobody else. */
class InboxMessagesTest {
    Accounts accounts;
    Library lib;
    InboxController ctl;
    long anna, bob, song;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-test");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        accounts = new Accounts(config);
        lib = new Library(config);
        accounts.create("owner", "pw", "", Accounts.OWNER);
        anna = Accounts.num(accounts.create("anna", "pw anna", "Anna", null).get("id"));
        bob = Accounts.num(accounts.create("bob", "pw bob", "Bob", null).get("id"));
        song = lib.of(Accounts.OWNER).insert("songs", Map.of("title", "Night Drive", "created_at", 1.0, "updated_at", 1.0));
        SharingController sharing = new SharingController(lib, accounts, null, null);
        ctl = new InboxController(lib, accounts, sharing, new DevlogController(config));
    }

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> of(long who) {
        MockHttpServletRequest r = new MockHttpServletRequest("GET", "/api/inbox/messages");
        r.setAttribute(Door.WHO, who);
        return (List<Map<String, Object>>) ((Map<String, Object>) ctl.messages(r)).get("messages");
    }

    List<Map<String, Object>> kind(long who, String kind) {
        return of(who).stream().filter(m -> kind.equals(m.get("kind"))).toList();
    }

    @Test
    void shareShowsToBothSidesAndNobodyElse() {
        long share = accounts.addShare(Accounts.OWNER, song, anna, "", "");
        List<Map<String, Object>> got = kind(anna, "shared");
        assertEquals(1, got.size());
        assertEquals("Night Drive", got.get(0).get("title"));
        assertEquals(share, ((Number) got.get(0).get("share")).longValue());
        List<Map<String, Object>> joined = kind(Accounts.OWNER, "joined");
        assertEquals(1, joined.size());
        assertEquals("Anna", joined.get(0).get("who"));
        assertTrue(kind(bob, "shared").isEmpty());
        assertTrue(kind(bob, "joined").isEmpty());
    }

    @Test
    void takenBackShareGoes() {
        long share = accounts.addShare(Accounts.OWNER, song, anna, "", "");
        accounts.revokeShare(share);
        assertTrue(kind(anna, "shared").isEmpty());
        assertTrue(kind(Accounts.OWNER, "joined").isEmpty());
    }

    @Test
    void guestEditShowsUntilUndone() {
        long share = accounts.addShare(Accounts.OWNER, song, anna, "", "");
        Library.Db db = lib.of(Accounts.OWNER);
        long edit = db.insert("guest_edits", Map.of("song_id", song, "account", anna, "share_id", share, "what", "the lyrics",
                "route", "PATCH /x", "before", "{}", "created_at", 5.0, "updated_at", 5.0));
        List<Map<String, Object>> got = kind(Accounts.OWNER, "edit");
        assertEquals(1, got.size());
        assertEquals(edit, ((Number) got.get(0).get("edit")).longValue());
        assertEquals("the lyrics", got.get(0).get("text"));
        assertTrue(kind(bob, "edit").isEmpty());
        db.run("UPDATE guest_edits SET undone_at = 9 WHERE id = ?", edit);
        assertTrue(kind(Accounts.OWNER, "edit").isEmpty());
    }

    @Test
    void newestFirst() {
        accounts.addShare(Accounts.OWNER, song, anna, "", "");
        List<Map<String, Object>> all = of(Accounts.OWNER);
        for (int i = 1; i < all.size(); i++)
            assertTrue((Double) all.get(i - 1).get("at") >= (Double) all.get(i).get("at"));
    }
}