package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Listen links: a token opens one song for listening, until it runs out or is taken back. */
class ListenLinksTest {
    Accounts accounts;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-listen");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        accounts = new Accounts(config);
    }

    long make(long song, double at) { return Accounts.num(accounts.makeListenLink(1, song, at)[0]); }

    String token(long id) { return String.valueOf(accounts.listenLink(id).get("token")); }

    @Test
    void aMadeLinkIsFoundByItsTokenAndNothingElse() {
        long id = make(5, 0);
        assertNotNull(accounts.liveListenLink(token(id)));
        assertNull(accounts.liveListenLink("nonsense"));
        assertNull(accounts.liveListenLink(""));
        assertNull(accounts.liveListenLink(null));
    }

    @Test
    void aLinkThatRanOutIsClosedAndExtendingItReopensIt() {
        long id = make(5, Accounts.now() + 3600);
        assertNotNull(accounts.liveListenLink(token(id)));
        accounts.setListenExpiry(id, Accounts.now() - 10);
        assertNull(accounts.liveListenLink(token(id)));
        accounts.setListenExpiry(id, Accounts.now() + 3600);
        assertNotNull(accounts.liveListenLink(token(id)));
    }

    @Test
    void zeroIsForever() {
        long id = make(5, 0);
        assertNotNull(accounts.liveListenLink(token(id)));
    }

    @Test
    void aTakenBackLinkIsClosed() {
        long id = make(5, 0);
        accounts.revokeListenLink(id);
        assertNull(accounts.liveListenLink(token(id)));
        assertTrue(accounts.listenLinksFrom(1, 5).isEmpty());
    }

    @Test
    void takingBackASongsSharesAlsoClosesItsListenLinks() {
        long mine = make(5, 0), other = make(6, 0);
        accounts.revokeSharesFor(1, 5L);
        assertNull(accounts.liveListenLink(token(mine)));
        assertNotNull(accounts.liveListenLink(token(other)));
        accounts.revokeSharesFor(1, null);
        assertNull(accounts.liveListenLink(token(other)));
    }

    @Test
    void playsAreCounted() {
        long id = make(5, 0);
        accounts.countListen(id);
        accounts.countListen(id);
        assertEquals(2L, Accounts.num(accounts.listenLink(id).get("plays")));
    }

    @Test
    void theExpiryTakesOnlyForeverOrTheFuture() {
        assertEquals(0, ListenController.expiry(null));
        assertEquals(0, ListenController.expiry(0));
        double later = Accounts.now() + 3600;
        assertEquals(later, ListenController.expiry(later), 0.001);
        assertThrows(ApiError.class, () -> ListenController.expiry(Accounts.now() - 5));
        assertThrows(ApiError.class, () -> ListenController.expiry("soon"));
        assertThrows(ApiError.class, () -> ListenController.expiry(Accounts.now() + 1e10));
    }

    @Test
    void onlyTheListenRoutesAreOpenToAStranger() {
        assertTrue(Door.isOpen("GET", "/api/listen/abc"));
        assertTrue(Door.isOpen("GET", "/api/listen/abc/audio"));
        assertFalse(Door.isOpen("GET", "/api/listen/"));
        assertFalse(Door.isOpen("GET", "/api/listen-links/1"));
        assertFalse(Door.isOpen("GET", "/api/songs/1/listen-links"));
    }
}
