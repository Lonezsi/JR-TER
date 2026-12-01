package dev.jriter.desktop;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

class BridgeTest {
    static final String SERVER = "https://lib.example.ts.net";
    static final String KEY = "test-key_123";

    @TempDir Path tmp;
    Bridge bridge;
    AtomicInteger checks = new AtomicInteger();
    String picked = null;
    List<List<String>> ran = new ArrayList<>();

    final Bridge.Actions fake = new Bridge.Actions() {
        boolean paused;
        public void check() { checks.incrementAndGet(); }
        public void pause(boolean on) { paused = on; }
        public boolean paused() { return paused; }
        public String[] last() { return new String[] { "ok", "Nothing new.", "1000" }; }
        public String pick(String kind) { return picked; }
        public void openLog() { }
        public void logon(boolean on) { }
        public boolean logonOn() { return false; }
        public int run(List<String> args, PrintStream out) { ran.add(args); out.println("line one"); out.print("partial"); return 0; }
        public List<Path> vsts() { return List.of(Path.of("C:\\VST\\Serum.vst3")); }
        public void trayChanged() { }
    };

    @BeforeEach void up() throws Exception {
        Config c = new Config(tmp.resolve("client.json"));
        c.set("server", SERVER).addFolder(tmp.toString()).save();
        bridge = new Bridge(() -> Config.load(tmp.resolve("client.json")), fake, KEY).start();
    }

    @AfterEach void down() { bridge.stop(); }

    record Reply(int status, Map<String, String> headers, String body) { JsonNode json() throws IOException { return Config.JSON.readTree(body); } }

    /** Raw socket: HttpURLConnection will not let a test send any Host or Origin it likes. */
    Reply send(String method, String path, String host, String origin, String key, String body) throws IOException {
        try (Socket s = new Socket("127.0.0.1", bridge.port())) {
            StringBuilder r = new StringBuilder(method + " " + path + " HTTP/1.1\r\n");
            r.append("Host: ").append(host == null ? "127.0.0.1:" + bridge.port() : host).append("\r\n");
            if (origin != null) r.append("Origin: ").append(origin).append("\r\n");
            if (key != null) r.append("X-Jriter-Desktop: ").append(key).append("\r\n");
            byte[] b = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
            if (body != null) r.append("Content-Type: application/json\r\nContent-Length: ").append(b.length).append("\r\n");
            r.append("Connection: close\r\n\r\n");
            OutputStream o = s.getOutputStream();
            o.write(r.toString().getBytes(StandardCharsets.UTF_8));
            o.write(b);
            o.flush();
            String all = new String(s.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            int split = all.indexOf("\r\n\r\n");
            String head = all.substring(0, split);
            String[] lines = head.split("\r\n");
            Map<String, String> h = new HashMap<>();
            for (int i = 1; i < lines.length; i++) { int c = lines[i].indexOf(':'); h.put(lines[i].substring(0, c).toLowerCase(), lines[i].substring(c + 1).trim()); }
            String payload = all.substring(split + 4);
            if ("chunked".equals(h.get("transfer-encoding"))) payload = payload.replaceAll("(?s)^[0-9a-fA-F]+\r\n", "").replaceAll("\r\n0\r\n\r\n$", "").replaceAll("\r\n$", "");
            return new Reply(Integer.parseInt(lines[0].split(" ")[1]), h, payload);
        }
    }

    Reply ok(String method, String path, String body) throws IOException { return send(method, path, null, SERVER, KEY, body); }

    @Test void noKeyIsRefused() throws Exception { assertEquals(403, send("GET", "/state", null, SERVER, null, null).status()); }
    @Test void wrongKeyIsRefused() throws Exception { assertEquals(403, send("GET", "/state", null, SERVER, "nope", null).status()); }
    @Test void wrongOriginIsRefused() throws Exception {
        assertEquals(403, send("GET", "/state", null, "https://evil.example", KEY, null).status());
        assertEquals(403, send("GET", "/state", null, null, KEY, null).status());
    }
    @Test void wrongHostIsRefused() throws Exception { assertEquals(403, send("GET", "/state", "evil.example:80", SERVER, KEY, null).status()); }

    @Test void preflightAnswersTheRightOriginOnly() throws Exception {
        Reply r = send("OPTIONS", "/state", null, SERVER, null, null);
        assertEquals(204, r.status());
        assertEquals(SERVER, r.headers().get("access-control-allow-origin"));
        assertEquals("true", r.headers().get("access-control-allow-private-network"));
        assertTrue(r.headers().get("access-control-allow-headers").contains("X-Jriter-Desktop"));
        assertEquals(403, send("OPTIONS", "/state", null, "https://evil.example", null, null).status());
    }

    @Test void stateTellsWhatTheTrayKnows() throws Exception {
        Reply r = ok("GET", "/state", null);
        assertEquals(200, r.status());
        assertEquals(SERVER, r.headers().get("access-control-allow-origin"));
        assertEquals("no-store", r.headers().get("cache-control"));
        JsonNode j = r.json();
        assertEquals("JRITER", j.path("app").asText());
        assertEquals(1, j.path("folders").size());
        assertFalse(j.path("folders").get(0).path("missing").asBoolean());
        assertEquals("Nothing new.", j.path("last").path("text").asText());
        assertFalse(j.path("logon").asBoolean());
    }

    @Test void checkCallsTheTray() throws Exception {
        assertEquals(200, ok("POST", "/check", "{}").status());
        assertEquals(1, checks.get());
    }

    @Test void pauseFlipsTheWatcher() throws Exception {
        assertTrue(ok("POST", "/pause", "{\"on\":true}").json().path("paused").asBoolean());
        assertTrue(ok("GET", "/state", null).json().path("paused").asBoolean());
    }

    @Test void removeFolderWritesTheConfig() throws Exception {
        assertEquals(200, ok("POST", "/folders/remove", "{\"path\":" + Config.JSON.writeValueAsString(tmp.toString()) + "}").status());
        assertTrue(Config.load(tmp.resolve("client.json")).folders().isEmpty());
        assertEquals(400, ok("POST", "/folders/remove", "{\"path\":\"nope\"}").status());
    }

    @Test void vstRenderOnlyForAnInstalledPlugin() throws Exception {
        picked = "C:\\in.mid";
        assertEquals(400, ok("POST", "/vst-render", "{\"plugin\":\"..\\\\evil\"}").status());
        assertTrue(ran.isEmpty());
        assertEquals("Serum", ok("GET", "/vsts", null).json().path("vsts").get(0).path("name").asText());
    }

    @Test void aJobsLinesComeBack() throws Exception {
        picked = "C:\\song.flp";
        String id = ok("POST", "/render", "{}").json().path("job").asText();
        assertFalse(id.isEmpty());
        JsonNode j = null;
        for (int i = 0; i < 50; i++) {
            j = ok("GET", "/jobs/" + id, null).json();
            if (j.path("done").asBoolean()) break;
            Thread.sleep(50);
        }
        assertTrue(j.path("done").asBoolean());
        assertEquals("line one", j.path("lines").get(0).asText());
        assertEquals("partial", j.path("lines").get(1).asText());
        assertEquals(List.of("render", "C:\\song.flp"), ran.get(0));
        assertEquals(404, ok("GET", "/jobs/nope", null).status());
    }

    @Test void aCancelledPickerStartsNothing() throws Exception {
        picked = null;
        assertTrue(ok("POST", "/render", "{}").json().path("job").isNull());
        assertTrue(ran.isEmpty());
    }

    @Test void theWelcomeIsOfferedOnceAndThenSavedInClientJson() throws Exception {
        JsonNode st = ok("GET", "/state", null).json();
        assertFalse(st.path("welcomed").asBoolean());
        assertEquals("watch", st.path("setup").path("fl_mode").asText());
        assertEquals("copy", st.path("setup").path("samples_mode").asText());
        Path fl = Files.createDirectories(tmp.resolve("projects"));
        Path smp = Files.createDirectories(tmp.resolve("packs"));
        String body = Config.JSON.createObjectNode().put("fl_projects", fl.toString()).put("fl_mode", "watch")
                .put("samples_dir", smp.toString()).put("samples_mode", "copy").toString();
        Reply r = ok("POST", "/setup", body);
        assertEquals(200, r.status());
        assertTrue(r.json().path("welcomed").asBoolean());
        Config c = Config.load(tmp.resolve("client.json"));
        assertTrue(c.welcomed());
        assertEquals(fl.toString(), c.flProjects());
        assertTrue(c.folders().contains(fl.toString()));
        assertEquals(1, checks.get());
        assertEquals(400, ok("POST", "/setup", "{\"fl_mode\":\"later\"}").status());
    }

    @Test void pickingAFolderOnlySaysWhichAndSavesNothing() throws Exception {
        picked = tmp.resolve("x").toString();
        assertEquals(picked, ok("POST", "/setup/pick", "{\"for\":\"fl\"}").json().path("path").asText());
        assertFalse(Config.load(tmp.resolve("client.json")).welcomed());
        picked = null;
        assertTrue(ok("POST", "/setup/pick", "{\"for\":\"samples\"}").json().path("path").isNull());
        assertEquals(400, ok("POST", "/setup/pick", "{\"for\":\"c-drive\"}").status());
    }

    @Test void theOneShotsAreListedAndServedFromTheChosenFolderOnly() throws Exception {
        Path smp = Files.createDirectories(tmp.resolve("packs/Drums"));
        Files.writeString(smp.resolve("Kick.wav"), "RIFFkick");
        Files.writeString(tmp.resolve("secret.wav"), "RIFFsecret");
        Config c = Config.load(tmp.resolve("client.json"));
        c.set("samples_dir", tmp.resolve("packs").toString()).set("samples_mode", "copy").save();
        JsonNode list = ok("GET", "/samples", null).json().path("sounds");
        assertEquals(1, list.size());
        assertEquals("Drums/Kick.wav", list.get(0).path("path").asText());
        assertEquals("packs / Drums", list.get(0).path("folder").asText());
        Reply got = ok("GET", "/samples/file?path=Drums%2FKick.wav", null);
        assertEquals(200, got.status());
        assertEquals("RIFFkick", got.body());
        assertEquals(404, ok("GET", "/samples/file?path=..%2Fsecret.wav", null).status());
        assertEquals(404, ok("GET", "/samples/file", null).status());
        assertEquals(403, send("GET", "/samples/file?path=Drums%2FKick.wav", null, SERVER, null, null).status());
        c.set("samples_mode", "leave").save();
        assertEquals(0, ok("GET", "/samples", null).json().path("sounds").size());
        assertEquals(404, ok("GET", "/samples/file?path=Drums%2FKick.wav", null).status());
    }

    @Test void linkedOneShotsAreListedAndServedToo() throws Exception {
        Path smp = Files.createDirectories(tmp.resolve("packs/Drums"));
        Files.writeString(smp.resolve("Kick.wav"), "RIFFkick");
        Files.writeString(tmp.resolve("secret.wav"), "RIFFsecret");
        Config c = Config.load(tmp.resolve("client.json"));
        c.set("samples_dir", tmp.resolve("packs").toString()).set("samples_mode", "link").save();
        JsonNode list = ok("GET", "/samples", null).json().path("sounds");
        assertEquals(1, list.size());
        assertEquals("Drums/Kick.wav", list.get(0).path("path").asText());
        Reply got = ok("GET", "/samples/file?path=Drums%2FKick.wav", null);
        assertEquals(200, got.status());
        assertEquals("RIFFkick", got.body());
        assertEquals(404, ok("GET", "/samples/file?path=..%2Fsecret.wav", null).status());
        assertEquals(403, send("GET", "/samples/file?path=Drums%2FKick.wav", null, SERVER, null, null).status());
    }

    @Test void windowAddressSurvivesTheSignInRedirect() {
        String url = Bridge.windowUrl("https://lib.example.ts.net/", 5123, Bridge.newKey());
        String hash = url.substring(url.indexOf('#'));
        assertTrue(hash.matches("^#\\/[\\w\\-/?=&.%]*$"), hash); // the rule in ui/public/login.html onwards()
        assertFalse(hash.contains("//"));
        assertTrue(url.startsWith("https://lib.example.ts.net/#/?desktop=5123-"));
    }

    @Test void secondLaunchReadsTheRunningTraysAddress() throws Exception {
        Path f = tmp.resolve("bridge.json");
        bridge.writeInfo(f);
        assertEquals(bridge.windowUrl(), Bridge.windowUrlFromFile(f, SERVER));
        assertEquals(SERVER, Bridge.windowUrlFromFile(tmp.resolve("missing.json"), SERVER));
    }
}
