package dev.jriter.desktop;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;

/**
 * The desktop window's local endpoint. Lives on 127.0.0.1 only. Every request must come from
 * the library's own page (Origin), under the right Host, with this run's key. The key is passed to
 * the window in the address (#/?desktop=PORT-KEY) and kept by the page; nothing else knows it.
 */
public final class Bridge {
    /** What the tray can do for the window. Faked in tests, so no dialogs open there. */
    public interface Actions {
        void check();
        void pause(boolean on);
        boolean paused();
        /** {kind, text, at-epoch-millis} of the watcher's last message, or null. */
        String[] last();
        /** A folder/file picker on the PC. Null if cancelled. kind: "folder", "flp" or "midi-wav". */
        String pick(String kind);
        void openLog();
        void logon(boolean on);
        boolean logonOn();
        /** Runs a jriter-cli command, output to out. Returns the exit code. */
        int run(List<String> args, PrintStream out);
        List<Path> vsts();
        void trayChanged();
    }

    /** One render or VST render; its lines are what the command printed. */
    static final class Job {
        final String id, title;
        final List<String> lines = new ArrayList<>();
        volatile boolean done;
        volatile int code;
        Job(String id, String title) { this.id = id; this.title = title; }
    }

    private final Supplier<Config> cfg;
    private final Actions act;
    private final String key;
    private HttpServer http;
    private final ExecutorService jobsPool = Executors.newSingleThreadExecutor(daemon("jriter-job"));
    private final Map<String, Job> jobs = new LinkedHashMap<>();
    private int jobSeq;
    private long logonAt;
    private boolean logonCached;

    public Bridge(Supplier<Config> cfg, Actions act) { this(cfg, act, newKey()); }
    Bridge(Supplier<Config> cfg, Actions act, String key) { this.cfg = cfg; this.act = act; this.key = key; }

    static String newKey() {
        byte[] b = new byte[32];
        new SecureRandom().nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    private static ThreadFactory daemon(String name) {
        return r -> { Thread t = new Thread(r, name); t.setDaemon(true); return t; };
    }

    public String key() { return key; }
    public int port() { return http.getAddress().getPort(); }

    public Bridge start() throws IOException {
        http = HttpServer.create(new InetSocketAddress(InetAddress.getByName("127.0.0.1"), 0), 0);
        http.createContext("/", this::handle);
        // A picker blocks its request for as long as it is open: /state must still answer meanwhile.
        http.setExecutor(Executors.newCachedThreadPool(daemon("jriter-bridge")));
        http.start();
        return this;
    }

    public void stop() { if (http != null) http.stop(0); jobsPool.shutdownNow(); }

    /** The address the window opens. Shaped like a route so it survives the sign-in redirect. */
    public static String windowUrl(String server, int port, String key) {
        return server.replaceAll("/+$", "") + "/#/?desktop=" + port + "-" + key;
    }

    public String windowUrl() { return windowUrl(cfg.get().server(), port(), key); }

    // ---- where the running tray's endpoint is written, for a second JRITER.exe launch ----

    static Path infoPath() {
        String local = Optional.ofNullable(System.getenv("LOCALAPPDATA")).orElse(System.getProperty("java.io.tmpdir"));
        return Path.of(local, "JRITER", "bridge.json");
    }

    public void writeInfo(Path file) throws IOException {
        Files.createDirectories(file.getParent());
        ObjectNode o = Config.JSON.createObjectNode();
        o.put("port", port()).put("key", key);
        Files.write(file, Config.JSON.writeValueAsBytes(o));
    }

    /** The window address for the running tray, or the plain server address if it can't be read. */
    public static String windowUrlFromFile(Path file, String server) {
        try {
            JsonNode n = Config.JSON.readTree(Files.readAllBytes(file));
            int port = n.path("port").asInt(0);
            String key = n.path("key").asText("");
            if (port > 0 && key.matches("[\\w-]+")) return windowUrl(server, port, key);
        } catch (IOException | RuntimeException ignored) { }
        return server;
    }

    // ---- requests ----

    static String originOf(String server) {
        try {
            URI u = URI.create(server);
            return (u.getScheme() + "://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "")).toLowerCase();
        } catch (RuntimeException e) { return ""; }
    }

    private void handle(HttpExchange ex) throws IOException {
        try {
            String origin = originOf(cfg.get().server());
            String host = ex.getRequestHeaders().getFirst("Host");
            String got = ex.getRequestHeaders().getFirst("Origin");
            if (!("127.0.0.1:" + port()).equals(host) || got == null || !got.toLowerCase().equals(origin)) { send(ex, 403, origin, "{\"error\":\"no\"}"); return; }
            if (ex.getRequestMethod().equals("OPTIONS")) {
                var h = ex.getResponseHeaders();
                h.set("Access-Control-Allow-Origin", got);
                h.set("Access-Control-Allow-Methods", "GET, POST");
                h.set("Access-Control-Allow-Headers", "X-Jriter-Desktop, Content-Type");
                h.set("Access-Control-Allow-Private-Network", "true");
                h.set("Access-Control-Max-Age", "600");
                h.set("Vary", "Origin");
                ex.sendResponseHeaders(204, -1);
                ex.close();
                return;
            }
            String sent = Optional.ofNullable(ex.getRequestHeaders().getFirst("X-Jriter-Desktop")).orElse("");
            if (!MessageDigest.isEqual(sent.getBytes(StandardCharsets.UTF_8), key.getBytes(StandardCharsets.UTF_8))) { send(ex, 403, origin, "{\"error\":\"no\"}"); return; }
            JsonNode in = Config.JSON.createObjectNode();
            if (ex.getRequestMethod().equals("POST")) {
                byte[] body = ex.getRequestBody().readNBytes(65536);
                if (body.length > 0) try { in = Config.JSON.readTree(body); } catch (IOException e) { send(ex, 400, origin, err("bad json")); return; }
            }
            if (ex.getRequestMethod().equals("GET") && ex.getRequestURI().getPath().equals("/samples/file")) { sampleFile(ex, origin); return; }
            ObjectNode out = route(ex.getRequestMethod(), ex.getRequestURI().getPath(), in);
            send(ex, out.has("error") ? out.path("status").asInt(400) : 200, origin, out.toString());
        } catch (RuntimeException | IOException e) {
            send(ex, 500, "", err(String.valueOf(e.getMessage())));
        }
    }

    private static String err(String m) { return Config.JSON.createObjectNode().put("error", m).toString(); }

    private ObjectNode bad(String m) { return Config.JSON.createObjectNode().put("error", m).put("status", 400); }

    private void send(HttpExchange ex, int code, String origin, String body) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        var h = ex.getResponseHeaders();
        h.set("Content-Type", "application/json; charset=utf-8");
        h.set("Cache-Control", "no-store");
        h.set("Vary", "Origin");
        if (code != 403 && !origin.isEmpty()) h.set("Access-Control-Allow-Origin", origin);
        ex.sendResponseHeaders(code, b.length);
        try (OutputStream o = ex.getResponseBody()) { o.write(b); }
    }

    /** One sound from the chosen one-shots folder, as raw bytes. Anything else is a 404. */
    private void sampleFile(HttpExchange ex, String origin) throws IOException {
        Config c = cfg.get();
        String rel = null;
        String q = ex.getRequestURI().getRawQuery();
        if (q != null) for (String kv : q.split("&")) if (kv.startsWith("path=")) rel = java.net.URLDecoder.decode(kv.substring(5), StandardCharsets.UTF_8);
        Optional<Path> file = Setup.readable(c.samplesMode()) && !c.samplesDir().isEmpty() ? Setup.resolve(Path.of(c.samplesDir()), rel) : Optional.empty();
        if (file.isEmpty()) { send(ex, 404, origin, err("no such sound")); return; }
        byte[] b = Files.readAllBytes(file.get());
        var h = ex.getResponseHeaders();
        h.set("Content-Type", "application/octet-stream");
        h.set("Cache-Control", "no-store");
        h.set("Vary", "Origin");
        if (!origin.isEmpty()) h.set("Access-Control-Allow-Origin", origin);
        ex.sendResponseHeaders(200, b.length);
        try (OutputStream o = ex.getResponseBody()) { o.write(b); }
    }

    private ObjectNode ok() { return Config.JSON.createObjectNode(); }

    private ObjectNode route(String method, String path, JsonNode in) throws IOException {
        boolean post = method.equals("POST");
        if (!post && path.startsWith("/jobs/")) {
            Job j; synchronized (jobs) { j = jobs.get(path.substring(6)); }
            if (j == null) return bad("no such job").put("status", 404);
            return jobJson(j);
        }
        switch (post ? "POST " + path : "GET " + path) {
            case "GET /state": return state();
            case "POST /check": act.check(); return ok().put("ok", true);
            case "POST /pause": act.pause(in.path("on").asBoolean(true)); act.trayChanged(); return ok().put("paused", act.paused());
            case "POST /folders/add": {
                String p = act.pick("folder");
                if (p == null) return ok().putNull("added");
                Path d = Path.of(p).toAbsolutePath().normalize();
                if (!Files.isDirectory(d)) return bad("not a folder");
                Config c = cfg.get();
                if (c.folders().contains(d.toString())) return ok().put("added", (String) null).put("already", true);
                c.addFolder(d.toString()).save();
                act.check();
                return ok().put("added", d.toString());
            }
            case "POST /folders/remove": {
                String p = in.path("path").asText("");
                Config c = cfg.get();
                if (!c.folders().contains(p)) return bad("not watched");
                c.removeFolder(p).save();
                return ok().put("removed", p);
            }
            case "POST /render": {
                String p = act.pick("flp");
                if (p == null) return ok().putNull("job");
                return ok().put("job", startJob("Render " + Path.of(p).getFileName(), List.of("render", p)));
            }
            case "POST /plugins": {
                String p = act.pick("flp");
                if (p == null) return ok().putNull("projects");
                ByteArrayOutputStream buf = new ByteArrayOutputStream();
                PrintStream ps = new PrintStream(buf, true, StandardCharsets.UTF_8);
                int code = act.run(List.of("plugins", p, "--json"), ps);
                String text = buf.toString(StandardCharsets.UTF_8).trim();
                try {
                    JsonNode arr = Config.JSON.readTree(text);
                    if (arr.isArray()) return ok().set("projects", arr);
                } catch (IOException ignored) { }
                return bad(text.isEmpty() ? "exit " + code : text);
            }
            case "GET /vsts": {
                ArrayNode a = Config.JSON.createArrayNode();
                for (Path v : act.vsts()) a.addObject().put("name", stem(v)).put("path", v.toString());
                return ok().set("vsts", a);
            }
            case "POST /vst-render": {
                String plugin = in.path("plugin").asText("");
                boolean known = act.vsts().stream().anyMatch(v -> stem(v).equals(plugin));
                if (!known) return bad("unknown plugin");
                String f = act.pick("midi-wav");
                if (f == null) return ok().putNull("job");
                return ok().put("job", startJob("VST render " + plugin, List.of("vst", "render", plugin, f)));
            }
            case "POST /setup/pick": {
                String which = in.path("for").asText("");
                if (!which.equals("fl") && !which.equals("samples")) return bad("pick fl or samples");
                String p = act.pick(which.equals("fl") ? "fl-folder" : "samples-folder");
                ObjectNode o = ok();
                if (p == null) return o.putNull("path");
                return o.put("path", Path.of(p).toAbsolutePath().normalize().toString());
            }
            case "POST /setup": {
                Config c = cfg.get();
                String err = Setup.apply(c, in.path("fl_projects").asText(""), in.path("fl_mode").asText(c.flMode()),
                        in.path("samples_dir").asText(""), in.path("samples_mode").asText(c.samplesMode()));
                if (err != null) return bad(err);
                c.save();
                if (c.flMode().equals("watch")) act.check();
                return state();
            }
            case "GET /samples": {
                Config c = cfg.get();
                ArrayNode a = Config.JSON.createArrayNode();
                if (Setup.readable(c.samplesMode()) && !c.samplesDir().isEmpty())
                    for (Setup.Sound s : Setup.sounds(Path.of(c.samplesDir())))
                        a.addObject().put("path", s.rel()).put("folder", s.folder()).put("name", s.name()).put("size", s.size());
                return ok().set("sounds", a);
            }
            case "POST /log": act.openLog(); return ok().put("ok", true);
            case "POST /logon": {
                act.logon(in.path("on").asBoolean(false));
                synchronized (this) { logonAt = 0; }
                return ok().put("logon", logon());
            }
            default: return bad("not found").put("status", 404);
        }
    }

    static String stem(Path p) { return p.getFileName().toString().replaceAll("\\.[^.]*$", ""); }

    private synchronized boolean logon() {
        long now = System.currentTimeMillis();
        if (now - logonAt > 15_000) { logonCached = act.logonOn(); logonAt = now; }
        return logonCached;
    }

    private ObjectNode state() {
        Config c = cfg.get();
        ObjectNode o = ok();
        o.put("app", "JRITER");
        o.put("version", Optional.ofNullable(Bridge.class.getPackage().getImplementationVersion()).orElse(""));
        o.put("paused", act.paused());
        o.put("interval", c.intervalMinutes());
        ArrayNode fs = o.putArray("folders");
        for (String f : c.folders()) fs.addObject().put("path", f).put("missing", !Files.isDirectory(Path.of(f)));
        String[] last = act.last();
        ObjectNode l = o.putObject("last");
        if (last != null) l.put("kind", last[0]).put("text", last[1]).put("at", Long.parseLong(last[2]));
        o.put("logon", logon());
        o.put("fl", FlRender.find(c.flPath()).isPresent());
        o.put("plugalyzer", VstHost.findPlugalyzer(c).isPresent());
        o.put("welcomed", c.welcomed());
        Path home = Path.of(System.getProperty("user.home"));
        ObjectNode su = o.putObject("setup");
        su.put("fl_projects", c.flProjects()).put("fl_mode", c.flMode());
        su.put("samples_dir", c.samplesDir()).put("samples_mode", c.samplesMode());
        su.put("guess_fl", Setup.guessFlProjects(home).map(Path::toString).orElse(""));
        su.put("guess_packs", Setup.guessPacks(home, FlRender.find(c.flPath())).map(Path::toString).orElse(""));
        ArrayNode js = o.putArray("jobs");
        synchronized (jobs) { for (Job j : jobs.values()) js.addObject().put("id", j.id).put("title", j.title).put("done", j.done); }
        return o;
    }

    private ObjectNode jobJson(Job j) {
        ObjectNode o = ok();
        o.put("title", j.title);
        ArrayNode ls = o.putArray("lines");
        synchronized (j.lines) { j.lines.forEach(ls::add); }
        o.put("done", j.done).put("code", j.code);
        return o;
    }

    private String startJob(String title, List<String> args) {
        Job j;
        synchronized (jobs) {
            j = new Job("j" + (++jobSeq), title);
            jobs.put(j.id, j);
            while (jobs.size() > 20) jobs.remove(jobs.keySet().iterator().next());
        }
        final Job job = j;
        jobsPool.submit(() -> {
            LineSink sink = new LineSink(job.lines);
            PrintStream ps = new PrintStream(sink, false, StandardCharsets.UTF_8);
            try { job.code = act.run(args, ps); }
            catch (RuntimeException e) { synchronized (job.lines) { job.lines.add(String.valueOf(e.getMessage())); } job.code = 1; }
            finally { ps.flush(); sink.finish(); job.done = true; }
        });
        return j.id;
    }

    /** Collects what a command prints, one list entry per line. */
    private static final class LineSink extends OutputStream {
        private final List<String> lines;
        private final ByteArrayOutputStream cur = new ByteArrayOutputStream();
        LineSink(List<String> lines) { this.lines = lines; }
        @Override public void write(int b) {
            if (b == '\n') flushLine(); else cur.write(b);
        }
        void finish() { if (cur.size() > 0) flushLine(); }
        private void flushLine() {
            String s = cur.toString(StandardCharsets.UTF_8).replaceAll("\\r$", "");
            cur.reset();
            synchronized (lines) { lines.add(s); }
        }
    }
}
