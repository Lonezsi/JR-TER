package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** Condom 6: every answer carries the policy; inline scripts run by hash only. */
class SecurityHeadersTest {
    Door door;
    Csp csp;
    Path web;
    Accounts accounts;
    Auth auth;
    PluginSites sites;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-csp");
        web = Files.createDirectories(tmp.resolve("web"));
        Files.copy(Path.of("..", "ui", "index.html"), web.resolve("index.html"));
        Files.copy(Path.of("..", "ui", "public", "login.html"), web.resolve("login.html"));
        Config config = new Config(tmp.resolve("data"), web, tmp.resolve("glass.css"), "");
        accounts = new Accounts(config);
        auth = new Auth(config, accounts);
        csp = new Csp(config);
        sites = new PluginSites(config);
        door = new Door(auth, csp, sites);
    }

    @Test
    void everyInlineScriptIsAllowedByHash() throws Exception {
        String p = csp.policy("/login");
        for (String f : new String[] {"index.html", "login.html"}) {
            var found = Csp.hashesIn(Files.readString(web.resolve(f), StandardCharsets.UTF_8));
            assertFalse(found.isEmpty(), f + " has an inline script");
            for (String h : found) assertTrue(p.contains("'" + h + "'"), f + " " + h);
        }
    }

    @Test
    void lineEndingsDoNotChangeTheHash() {
        String lf = "<script>\nvar a = 1;\nvar b = 2;\n</script>";
        assertEquals(Csp.hashesIn(lf), Csp.hashesIn(lf.replace("\n", "\r\n")));
        assertTrue(Csp.hashesIn("<script src=\"/x.js\"></script>").isEmpty());
    }

    @Test
    void noUnsafeScriptsAndNoPageGetsScriptsFromOtherSites() {
        for (String path : new String[] {"/", "/login", "/legal", "/plugins.html"}) {
            String p = csp.policy(path);
            String scripts = p.substring(p.indexOf("script-src"), p.indexOf(";", p.indexOf("script-src")));
            assertFalse(scripts.contains("unsafe"), scripts);
            assertTrue(p.contains("frame-ancestors 'none'"));
            assertTrue(p.contains("https://i.ytimg.com"));
            assertTrue(p.contains("worker-src 'self' blob:"));
            assertFalse(scripts.contains("https:"), path + ": " + scripts);
            assertFalse(scripts.contains("blob:"), path + ": " + scripts);
            assertFalse(p.contains("googleapis"));
        }
    }

    @Test
    void theDesktopWindowMayCallItsOwnTrayAndNothingElseNew() {
        for (String path : new String[] {"/", "/login", "/plugins.html"}) {
            String p = csp.policy(path);
            assertTrue(p.contains("connect-src 'self' http://127.0.0.1:*"), p);
            assertFalse(p.contains("connect-src *"));
        }
        String plain = csp.policy("/");
        assertFalse(plain.substring(plain.indexOf("connect-src"), plain.indexOf(";", plain.indexOf("connect-src"))).contains("https:"));
    }

    private MockHttpServletResponse call(String path) throws Exception { return call(path, null); }

    private MockHttpServletResponse call(String path, String cookie) throws Exception {
        int q = path.indexOf('?');
        MockHttpServletRequest req = new MockHttpServletRequest("GET", q < 0 ? path : path.substring(0, q));
        if (cookie != null) req.addHeader("Cookie", cookie);
        req.setRequestURI(q < 0 ? path : path.substring(0, q));
        if (q >= 0) req.setQueryString(path.substring(q + 1));
        MockHttpServletResponse res = new MockHttpServletResponse();
        door.doFilter(req, res, new MockFilterChain());
        return res;
    }

    private static void carries(MockHttpServletResponse res) {
        assertTrue(res.getHeader("Content-Security-Policy").contains("frame-ancestors 'none'"));
        assertEquals("DENY", res.getHeader("X-Frame-Options"));
        assertEquals("nosniff", res.getHeader("X-Content-Type-Options"));
    }

    @Test
    void redirectsAndRefusalsCarryThemToo() throws Exception {
        MockHttpServletResponse redirect = call("/plugins.html"); // "/" is the open app shell now
        assertEquals(303, redirect.getStatus());
        assertEquals("/login", redirect.getHeader("Location"));
        carries(redirect);
        MockHttpServletResponse refused = call("/api/songs");
        assertEquals(401, refused.getStatus());
        carries(refused);
        carries(call("/login"));
    }

    private static String part(String policy, String name) {
        int at = policy.indexOf(name + " ");
        return policy.substring(at, policy.indexOf(";", at));
    }

    @Test
    void anApprovedPluginSiteIsInThatAccountsAppPageAndNobodyElses() throws Exception {
        accounts.create("owner", "pw", "", Accounts.OWNER);
        long anna = Accounts.num(accounts.create("anna", "pw", "", null).get("id"));
        sites.add(1, "https://wam.example");
        String mine = Auth.COOKIE + "=" + auth.issue(1), other = Auth.COOKIE + "=" + auth.issue(anna);

        String p = call("/", mine).getHeader("Content-Security-Policy");
        assertTrue(part(p, "script-src").contains("https://wam.example"), p);
        assertTrue(part(p, "script-src").contains("blob:"), p);
        assertTrue(part(p, "connect-src").contains("https://wam.example"), p);
        assertTrue(p.contains("frame-ancestors 'none'"));
        assertFalse(part(p, "script-src").contains("unsafe"), p);

        for (String q : new String[] {call("/").getHeader("Content-Security-Policy"),
                call("/", other).getHeader("Content-Security-Policy"),
                call("/login", mine).getHeader("Content-Security-Policy"),
                call("/plugins.html", mine).getHeader("Content-Security-Policy")}) {
            assertFalse(q.contains("wam.example"), q);
            assertFalse(part(q, "script-src").contains("blob:"), q);
        }
    }

    @Test
    void oldDawLinksLandInTheAppsDaw() throws Exception {
        // The classic page went in 4.66.0; its links (a friend's ?share= one too) open #/daw, signed in or not.
        String[][] cases = {
            {"/daw.html?song=5&share=7", "/#/shared/7/daw/5"},
            {"/daw.html?song=5", "/#/daw/5"},
            {"/daw.html?song=5&view=mixer", "/#/daw/5?v=mixer"},
            {"/daw.html?view=evil", "/#/daw"},
            {"/daw.html?song=../x&share=7", "/#/daw"},
            {"/daw.html", "/#/daw"},
        };
        for (String[] c : cases) {
            MockHttpServletResponse res = call(c[0]);
            assertEquals(303, res.getStatus(), c[0]);
            assertEquals(c[1], res.getHeader("Location"), c[0]);
            carries(res);
        }
    }
}
