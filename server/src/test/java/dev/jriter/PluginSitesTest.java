package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** The sites an account approved for DAW plugins: only plain origins get in, and they stay per account. */
class PluginSitesTest {
    Config config;
    PluginSites sites;
    PluginSitesController api;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-sites");
        config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        sites = new PluginSites(config);
        api = new PluginSitesController(sites);
    }

    @Test
    void onlyPlainOriginsPass() {
        assertEquals("https://plugins.example.com", PluginSites.clean("https://plugins.example.com"));
        assertEquals("https://x.y:8443", PluginSites.clean("HTTPS://X.Y:8443/"));
        assertEquals("http://localhost:5173", PluginSites.clean("http://localhost:5173"));
        assertEquals("http://127.0.0.1:9", PluginSites.clean(" http://127.0.0.1:9 "));
        for (String bad : new String[] {"http://evil.com", "https://a.com/p.js", "https://a.com; script-src *",
                "'unsafe-inline'", "https://*.a.com", "javascript:x", "", "https://", "https://a.com?x=1",
                "https://a.com b.com", "http://localhost.evil.com", "https://-a.com:99999x"})
            assertNull(PluginSites.clean(bad), bad);
        assertNull(PluginSites.clean(null));
        assertNull(PluginSites.clean(5));
    }

    @Test
    void addRemoveAndPerAccount() {
        assertEquals(List.of(), sites.get(1));
        assertEquals(List.of("https://wam.example"), sites.add(1, "https://wam.example/"));
        assertEquals(List.of("https://wam.example"), sites.add(1, "https://WAM.example"));
        assertEquals(List.of("https://wam.example", "http://localhost:8080"), sites.add(1, "http://localhost:8080"));
        assertEquals(List.of(), sites.get(2));
        assertEquals(List.of("http://localhost:8080"), sites.remove(1, "https://wam.example"));
        assertEquals(List.of("http://localhost:8080"), sites.remove(1, "https://not.there"));
        assertThrows(ApiError.class, () -> sites.add(1, "https://a.com/x"));
    }

    @Test
    void theFiftyFirstIsRefused() {
        for (int i = 0; i < PluginSites.MAX; i++) sites.add(1, "https://s" + i + ".example");
        assertThrows(ApiError.class, () -> sites.add(1, "https://one-more.example"));
        assertEquals(PluginSites.MAX, sites.get(1).size());
    }

    @Test
    void aFileEditedByHandCannotPutJunkIntoAHeader() throws Exception {
        config.ensureHome(1);
        Files.writeString(config.home(1).resolve("plugin-sites.json"),
                "[\"https://ok.example\", \"https://bad.example; script-src *\", 5, \"https://ok.example\"]");
        assertEquals(List.of("https://ok.example"), sites.get(1));
        Files.writeString(config.home(1).resolve("plugin-sites.json"), "not json");
        assertEquals(List.of(), sites.get(1));
    }

    @Test
    void theEndpoints() throws Exception {
        MockHttpServletRequest none = new MockHttpServletRequest();
        ApiError e = assertThrows(ApiError.class, () -> api.list(none));
        assertEquals(401, e.status);

        MockHttpServletRequest post = new MockHttpServletRequest("POST", "/api/daw/plugin-sites");
        post.setAttribute(Door.WHO, 3L);
        post.setContent("{\"site\":\"https://wam.example\"}".getBytes());
        assertEquals(Map.of("sites", List.of("https://wam.example")), api.add(post));

        MockHttpServletRequest bad = new MockHttpServletRequest("POST", "/api/daw/plugin-sites");
        bad.setAttribute(Door.WHO, 3L);
        bad.setContent("{\"site\":\"https://wam.example/x.js\"}".getBytes());
        assertEquals(400, assertThrows(ApiError.class, () -> api.add(bad)).status);

        MockHttpServletRequest get = new MockHttpServletRequest("GET", "/api/daw/plugin-sites");
        get.setAttribute(Door.WHO, 3L);
        assertEquals(Map.of("sites", List.of("https://wam.example")), api.list(get));
        MockHttpServletRequest other = new MockHttpServletRequest("GET", "/api/daw/plugin-sites");
        other.setAttribute(Door.WHO, 4L);
        assertEquals(Map.of("sites", List.of()), api.list(other));

        MockHttpServletRequest del = new MockHttpServletRequest("DELETE", "/api/daw/plugin-sites");
        del.setAttribute(Door.WHO, 3L);
        assertEquals(Map.of("sites", List.of()), api.remove(del, "https://wam.example"));
    }
}
