package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletRequest;

/** POST /api/auth/foyer-login on the jar: a stand-in Foyer checks the password and hands back its cookie. */
class FoyerLoginTest {
    static final String FRIEND = "fri.end.cookie";
    static final String STRANGER = "stra.nger.cookie";
    HttpServer foyer;
    Path tmp;
    Accounts accounts;
    Auth auth;
    AuthController ctl;
    final AtomicReference<String> forwarded = new AtomicReference<>();

    static void reply(com.sun.net.httpserver.HttpExchange ex, int code, String body, String cookie) throws java.io.IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        if (cookie != null) ex.getResponseHeaders().add("Set-Cookie", cookie);
        ex.sendResponseHeaders(code, b.length);
        ex.getResponseBody().write(b);
        ex.close();
    }

    @BeforeEach
    void fresh() throws Exception {
        foyer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        foyer.createContext("/api/account/login", ex -> {
            forwarded.set(ex.getRequestHeaders().getFirst("X-Forwarded-For"));
            String in = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            String c = in.contains("\"friend\"") && in.contains("\"pw\"") ? FRIEND
                    : in.contains("\"stranger\"") && in.contains("\"pw\"") ? STRANGER : null;
            if (c == null) reply(ex, 401, "{\"error\":\"wrong\",\"message\":\"That's not the password.\"}", null);
            else reply(ex, 200, "{\"account\":{}}", "foyer=" + c + "; Path=/; HttpOnly; SameSite=Lax");
        });
        foyer.createContext("/api/account", ex -> {
            if (!ex.getRequestURI().getPath().equals("/api/account")) { reply(ex, 404, "{}", null); return; }
            String cookie = ex.getRequestHeaders().getFirst("Cookie");
            String body = ("foyer=" + FRIEND).equals(cookie)
                    ? "{\"account\":{\"id\":\"f-friend\",\"handle\":\"friend\",\"name\":\"Fri\",\"owner\":false,\"ownerFriend\":true}}"
                    : ("foyer=" + STRANGER).equals(cookie)
                    ? "{\"account\":{\"id\":\"f-str\",\"handle\":\"stranger\",\"name\":\"\",\"owner\":false,\"ownerFriend\":false}}"
                    : "{\"account\":null}";
            reply(ex, 200, body, null);
        });
        foyer.start();
        tmp = Files.createTempDirectory("jriter-test");
        open("http://127.0.0.1:" + foyer.getAddress().getPort());
        accounts.create("owner", "pw", "", Accounts.OWNER);
    }

    void open(String foyerUrl) {
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), foyerUrl);
        accounts = new Accounts(config);
        auth = new Auth(config, accounts);
        ctl = new AuthController(auth, accounts, config);
    }

    @AfterEach
    void stop() { foyer.stop(0); }

    MockHttpServletRequest post(String json) {
        MockHttpServletRequest r = new MockHttpServletRequest("POST", "/api/auth/foyer-login");
        r.setRemoteAddr("127.0.0.1");
        r.setContent(json.getBytes(StandardCharsets.UTF_8));
        return r;
    }

    String friendBody(String handle) { return "{\"handle\":\"" + handle + "\",\"password\":\"pw\"}"; }

    @Test
    void aFriendGetsALibraryAndFoyersCookie() {
        ResponseEntity<Object> res = ctl.foyerLogin(post(friendBody("friend")));
        assertEquals(200, res.getStatusCode().value());
        String cookie = res.getHeaders().getFirst(HttpHeaders.SET_COOKIE);
        assertTrue(cookie.startsWith("foyer=" + FRIEND), cookie);
        assertFalse(cookie.contains("Secure"));
        Long id = auth.accountFor("foyer=" + FRIEND);
        assertNotNull(id);
        assertNotEquals(Accounts.OWNER, id);
        long count = accounts.count();
        ctl.foyerLogin(post(friendBody("@friend")));
        assertEquals(count, accounts.count());
        assertEquals(id, auth.accountFor("foyer=" + FRIEND));
    }

    @Test
    void aWrongPasswordIsFoyersOwnRefusal() {
        ApiError e = assertThrows(ApiError.class, () -> ctl.foyerLogin(post(friendBody("nobody"))));
        assertEquals(401, e.status);
        assertEquals("That's not the password.", e.getMessage());
    }

    @Test
    void aStrangerOpensNoLibrary() {
        long count = accounts.count();
        ApiError e = assertThrows(ApiError.class, () -> ctl.foyerLogin(post(friendBody("stranger"))));
        assertEquals(403, e.status);
        assertEquals(count, accounts.count());
    }

    @Test
    void bothFieldsAreNeeded() {
        assertEquals(400, assertThrows(ApiError.class, () -> ctl.foyerLogin(post("{\"handle\":\"\",\"password\":\"pw\"}"))).status);
        assertEquals(400, assertThrows(ApiError.class, () -> ctl.foyerLogin(post("{\"handle\":\"friend\",\"password\":\"\"}"))).status);
    }

    @Test
    void theVisitorsAddressIsSentOn() {
        MockHttpServletRequest r = post(friendBody("friend"));
        r.addHeader("X-Forwarded-For", "1.2.3.4, 5.6.7.8");
        ctl.foyerLogin(r);
        assertEquals("5.6.7.8", forwarded.get());
    }

    @Test
    void httpsGetsASecureCookie() {
        MockHttpServletRequest r = post(friendBody("friend"));
        r.addHeader("X-Forwarded-Proto", "https");
        ResponseEntity<Object> res = ctl.foyerLogin(r);
        assertTrue(res.getHeaders().getFirst(HttpHeaders.SET_COOKIE).contains("Secure"));
    }

    @Test
    void foyerBeingDownIs503() {
        int port = foyer.getAddress().getPort();
        foyer.stop(0);
        open("http://127.0.0.1:" + port);
        assertEquals(503, assertThrows(ApiError.class, () -> ctl.foyerLogin(post(friendBody("friend")))).status);
        // @AfterEach stops it again, which is harmless
    }

    @Test
    void noFoyerOnThisMachineIs404() {
        open("");
        assertEquals(404, assertThrows(ApiError.class, () -> ctl.foyerLogin(post(friendBody("friend")))).status);
    }

    @Test
    void theDoorLetsItThroughSignedOut() {
        assertTrue(Door.OPEN_API.contains("/api/auth/foyer-login"));
    }
}
