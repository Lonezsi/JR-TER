package dev.jriter;

import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import java.util.stream.Stream;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * What is switched on and the settings the whole app shares: a port of the routes of
 * jriter/modules/core.py (/api/health lives in WebController). The video.forget() call Python
 * makes when ffmpeg_path changes is Video.forget().
 */
@RestController
public class CoreController {
    static final List<String> EFFECT_KINDS = List.of("eq", "comp", "drive", "delay", "reverb", "width", "gain", "limiter");
    /** config.MODULES, sorted. */
    static final List<String> MODULES = List.of("albums", "appearance", "arrange", "artwork", "auth", "core",
            "daw", "devlog", "export", "grave", "lyrics", "orarend", "playlists", "renders", "samples", "search", "sharing", "songs",
            "sound", "sync", "updater", "versions", "vocals", "youtube");
    private static final long STARTED = System.currentTimeMillis();

    private final Config config;
    private final Settings settings;
    private final Problems problems;
    private final Library library;
    private final Accounts accounts;
    private final Auth auth;
    private final DevlogController devlog;
    private final AppearanceController appearance;
    private final OrarendController orarend;
    private final Updater updater;
    private final Video video;

    public CoreController(Config config, Settings settings, Problems problems, Library library, Accounts accounts,
                          Auth auth, DevlogController devlog, AppearanceController appearance,
                          OrarendController orarend, Updater updater, Video video) {
        this.config = config;
        this.settings = settings;
        this.problems = problems;
        this.library = library;
        this.accounts = accounts;
        this.auth = auth;
        this.devlog = devlog;
        this.appearance = appearance;
        this.orarend = orarend;
        this.updater = updater;
        this.video = video;
    }

    // -- settings ---------------------------------------------------------------------

    @GetMapping("/api/settings")
    public Object getSettings(HttpServletRequest req) { return settings.get(Api.acct(req)); }

    @GetMapping("/api/settings/defaults")
    public Object getDefaults() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("defaults", Settings.defaults());
        return out;
    }

    /** Keep playing is a switch: on or off, nothing else. */
    static void checkAutoplay(Map<String, Object> patch) {
        if (patch.containsKey("autoplay") && !(patch.get("autoplay") instanceof Boolean))
            throw new ApiError("autoplay must be true or false");
    }

    private static boolean number(Object v) { return v instanceof Number; }

    private static boolean whole(Object v) {
        return v instanceof Integer || v instanceof Long || v instanceof Short || v instanceof java.math.BigInteger;
    }

    @PutMapping("/api/settings")
    public Object putSettings(HttpServletRequest req) {
        long acct = Api.acct(req);
        Map<String, Object> patch = new LinkedHashMap<>(Body.json(req));
        java.util.TreeSet<String> unknown = new java.util.TreeSet<>(patch.keySet());
        unknown.removeAll(Settings.defaults().keySet());
        if (!unknown.isEmpty()) throw new ApiError("not a setting: " + String.join(", ", unknown));
        checkAutoplay(patch);
        if (patch.containsKey("ffmpeg_path")) {
            // The server runs this file, so only the owner names it, and never a file in the
            // data folder (a friend's upload lands there under any name they like).
            if (!(patch.get("ffmpeg_path") instanceof String told)) throw new ApiError("ffmpeg_path is a path");
            if (!told.isBlank() && !Api.isOwner(req))
                throw new ApiError("Only the library's owner says where ffmpeg is.", 403);
            if (!told.isBlank() && Video.insideData(config.data, told.strip()))
                throw new ApiError("ffmpeg can't be a file inside JR!TER's data folder.");
        }
        if (patch.containsKey("effect_presets")) patch.put("effect_presets", effectPresets(patch.get("effect_presets")));
        if (patch.containsKey("channel_presets")) patch.put("channel_presets", channelPresets(patch.get("channel_presets")));
        if (patch.containsKey("pinned")) {
            Object pinned = patch.get("pinned");
            boolean ok = pinned instanceof List<?> l && l.size() <= 100;
            if (ok)
                for (Object p : (List<?>) pinned)
                    if (!(p instanceof Map<?, ?> m) || !List.of("song", "album", "playlist", "render").contains(m.get("kind"))
                            || !whole(m.get("id"))) { ok = false; break; }
            if (!ok) throw new ApiError("pinned takes up to 100 {kind, id} entries");
            List<Object> clean = new ArrayList<>();
            for (Object p : (List<?>) pinned) {
                Map<?, ?> m = (Map<?, ?>) p;
                Map<String, Object> e = new LinkedHashMap<>();
                e.put("kind", m.get("kind"));
                e.put("id", m.get("id"));
                clean.add(e);
            }
            patch.put("pinned", clean);
        }
        if (patch.containsKey("rail")) patch.put("rail", rail(patch.get("rail")));
        if (patch.containsKey("lyrics_view")) {
            @SuppressWarnings("unchecked")
            Map<String, Object> base = (Map<String, Object>) Settings.defaults().get("lyrics_view");
            Object view = patch.get("lyrics_view");
            boolean ok = view instanceof Map<?, ?> m && base.keySet().containsAll(m.keySet());
            if (ok) for (Object v : ((Map<?, ?>) view).values()) if (!(v instanceof Boolean)) ok = false;
            if (!ok)
                throw new ApiError("lyrics_view takes " + String.join(", ", Settings.sorted(base.keySet()))
                        + ", each true or false");
            Map<String, Object> merged = new LinkedHashMap<>(base);
            for (Map.Entry<?, ?> e : ((Map<?, ?>) view).entrySet()) merged.put((String) e.getKey(), e.getValue());
            patch.put("lyrics_view", merged);
        }
        Map<String, Object> saved = settings.save(acct, patch);
        // the ffmpeg lookup is cached; somebody who has just typed a path in should be believed
        if (patch.containsKey("ffmpeg_path")) video.forget();
        return saved;
    }

    /** The sidebar's folders (core._rail): things are {kind, id}, folders {folder, name, pin?,
     *  items}, at most eight deep and two thousand entries in all, rebuilt rather than kept. */
    private static Object rail(Object value) {
        if (!(value instanceof Map<?, ?> m) || !(m.get("tree") instanceof List<?> tree))
            throw new ApiError("rail takes {v: 1, tree: [...]}");
        int[] seen = {0};
        List<Object> clean = new ArrayList<>();
        for (Object n : tree) clean.add(railNode(n, 0, seen));
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("v", 1);
        out.put("tree", clean);
        return out;
    }

    private static Object railNode(Object value, int depth, int[] seen) {
        if (++seen[0] > 2000 || !(value instanceof Map<?, ?> n))
            throw new ApiError("rail: too many entries, or one that is not an object");
        Map<String, Object> out = new LinkedHashMap<>();
        if (n.containsKey("folder")) {
            Object id = n.get("folder"), name = n.get("name"), items = n.containsKey("items") ? n.get("items") : List.of();
            if (!(id instanceof String fid) || fid.isEmpty() || fid.length() > 16 || !(name instanceof String nm)
                    || nm.strip().isEmpty() || nm.strip().length() > 80 || !(items instanceof List<?> list) || depth >= 8)
                throw new ApiError("rail: a folder needs an id, a name of up to 80 characters and items, at most 8 deep");
            out.put("folder", fid);
            out.put("name", nm.strip());
            List<Object> kids = new ArrayList<>();
            for (Object i : list) kids.add(railNode(i, depth + 1, seen));
            out.put("items", kids);
            if (Boolean.TRUE.equals(n.get("pin"))) out.put("pin", true);
            return out;
        }
        if (!List.of("song", "album", "playlist", "render").contains(n.get("kind")) || !whole(n.get("id")))
            throw new ApiError("rail: a thing is {kind, id}");
        out.put("kind", n.get("kind"));
        out.put("id", n.get("id"));
        return out;
    }

    /** Saved mixer channels (core.py _channel_presets): [{name, channel}], each channel's JSON at most 64 KB. */
    private static Object channelPresets(Object value) {
        if (!(value instanceof List<?> list) || list.size() > 50) throw new ApiError("channel presets: a list of at most 50");
        List<Object> out = new ArrayList<>();
        for (Object p : list) {
            Object name = p instanceof Map<?, ?> m ? m.get("name") : null, ch = p instanceof Map<?, ?> m2 ? m2.get("channel") : null;
            if (!(name instanceof String n) || n.isBlank() || n.length() > 80 || !(ch instanceof Map<?, ?>))
                throw new ApiError("channel presets: each needs a name and a channel");
            String text;
            try { text = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(ch); } catch (Exception e) { throw new ApiError("channel presets: bad channel"); }
            if (text.length() > 64 * 1024) throw new ApiError("channel presets: " + n.strip() + " is too big to keep");
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("name", n.strip()); o.put("channel", ch);
            out.add(o);
        }
        return out;
    }

    private static Object effectPresets(Object value) {
        if (!(value instanceof Map<?, ?> all)) throw new ApiError("effect presets must be an object");
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<?, ?> en : all.entrySet()) {
            String kind = String.valueOf(en.getKey());
            if (!EFFECT_KINDS.contains(kind) || !(en.getValue() instanceof List<?> presets) || presets.size() > 50)
                throw new ApiError("effect presets: bad entry for '" + kind + "'");
            List<Object> clean = new ArrayList<>();
            for (Object p : presets) {
                Object name = p instanceof Map<?, ?> m ? m.get("name") : null;
                Object values = p instanceof Map<?, ?> m ? m.get("values") : null;
                if (!(name instanceof String n) || n.isBlank() || n.length() > 80 || !(values instanceof Map<?, ?> vals))
                    throw new ApiError("effect presets: each needs a name and values");
                Map<String, Object> item = new LinkedHashMap<>();
                item.put("name", n.strip());
                if (kind.equals("eq")) {
                    Object bandsRaw = vals.containsKey("bands") ? vals.get("bands") : List.of();
                    if (!(bandsRaw instanceof List<?> bands) || bands.size() > 24)
                        throw new ApiError("effect presets: an equaliser holds up to 24 bands");
                    List<Object> kept = new ArrayList<>();
                    for (Object b : bands) {
                        if (!(b instanceof Map<?, ?> bm) || !(bm.get("type") instanceof String t) || t.length() > 12)
                            throw new ApiError("effect presets: bad band");
                        Map<String, Object> band = new LinkedHashMap<>();
                        band.put("type", t);
                        Object on = bm.containsKey("on") ? bm.get("on") : true;
                        band.put("on", !(on == null || Boolean.FALSE.equals(on) || (on instanceof Number x && x.doubleValue() == 0)
                                || "".equals(on)));
                        for (String k : new String[] {"freq", "gain", "q"}) {
                            if (!number(bm.get(k))) throw new ApiError("effect presets: bad band");
                            band.put(k, bm.get(k));
                        }
                        kept.add(band);
                    }
                    Map<String, Object> v = new LinkedHashMap<>();
                    v.put("bands", kept);
                    item.put("values", v);
                } else {
                    if (vals.size() > 16) throw new ApiError("effect presets: values must be numbers");
                    for (Map.Entry<?, ?> ve : vals.entrySet())
                        if (!(ve.getKey() instanceof String) || !number(ve.getValue()))
                            throw new ApiError("effect presets: values must be numbers");
                    item.put("values", new LinkedHashMap<>(vals));
                }
                clean.add(item);
            }
            out.put(kind, clean);
        }
        return out;
    }

    // -- the error list -----------------------------------------------------------------

    @GetMapping("/api/health/errors")
    public Object errors(HttpServletRequest req) {
        Api.acct(req);
        if (!Api.isOwner(req)) throw new ApiError("Only the owner reads the fault log.", 403);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("errors", problems.recent(Api.queryInt(req, "limit", 50)));
        out.putAll(problems.count());
        return out;
    }

    @DeleteMapping("/api/health/errors")
    public Object forgetErrors(HttpServletRequest req) {
        Api.acct(req);
        if (!Api.isOwner(req)) throw new ApiError("Only the owner reads the fault log.", 403);
        problems.clear();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cleared", true);
        return out;
    }

    // -- /api/state -----------------------------------------------------------------------

    private Map<String, Object> storage(long acct) {
        long total = 0, count = 0;
        Path dir = config.home(acct).resolve("blobs");
        if (Files.isDirectory(dir)) {
            try (Stream<Path> s = Files.walk(dir)) {
                for (Path p : (Iterable<Path>) s.filter(Files::isRegularFile)::iterator) {
                    if (p.getFileName().toString().endsWith(".part")) continue;
                    try { total += Files.size(p); count++; } catch (IOException ignored) { /* gone meanwhile */ }
                }
            } catch (IOException ignored) { /* an unreadable folder counts as empty */ }
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("files", count);
        m.put("bytes", total);
        return m;
    }

    private static Map<String, Object> m(Object... kv) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) out.put((String) kv[i], kv[i + 1]);
        return out;
    }

    private static Object n(Map<String, Object> row, String key) {
        return row == null ? 0 : row.get(key);
    }

    private Map<String, Object> summaries(long acct, long actor) {
        Library.Db db = library.of(acct);
        Map<String, Supplier<Object>> s = new LinkedHashMap<>();
        s.put("albums", () -> m("count", n(db.one("SELECT COUNT(*) AS n FROM albums"), "n")));
        s.put("appearance", () -> appearance.state(acct));
        s.put("arrange", () -> m("count", n(db.one("SELECT COUNT(*) AS n FROM arrangements"), "n"),
                "on", n(db.one("SELECT COUNT(*) AS n FROM arrangements WHERE enabled = 1"), "n")));
        s.put("artwork", () -> m("count", n(db.one("SELECT COUNT(*) AS n FROM artwork"), "n")));
        s.put("auth", () -> m("protected", accounts.count() > 0 || auth.hasPassword(),
                "accounts", accounts.count(), "is_owner", actor == Accounts.OWNER,
                "who", accounts.pub(accounts.byId(actor))));
        s.put("daw", () -> m("projects", n(db.one("SELECT COUNT(*) AS n FROM daw_projects"), "n")));
        s.put("samples", () -> m("samples", n(db.one("SELECT COUNT(*) AS n FROM samples WHERE deleted_at = 0"), "n")));
        s.put("export", () -> m("tables",ExportController.TAKEN.size()));
        s.put("grave", () -> m("count", db.tableExists("grave") ? n(db.one("SELECT COUNT(*) AS n FROM grave"), "n") : 0,
                "keep_days", Grave.KEEP_DAYS));
        s.put("lyrics", () -> m("alternatives", n(db.one("SELECT COUNT(*) AS n FROM lyric_sheets"), "n")));
        s.put("orarend", orarend::summary);
        s.put("playlists", () -> m("count", n(db.one("SELECT COUNT(*) AS n FROM playlists"), "n"),
                "yours", n(db.one("SELECT COUNT(*) AS n FROM playlists WHERE album_id IS NULL"), "n")));
        s.put("renders", () -> m("waiting", n(db.one("SELECT COUNT(*) AS n FROM renders WHERE used_at = 0"), "n"),
                "count", n(db.one("SELECT COUNT(*) AS n FROM renders"), "n")));
        // albums, artwork, lyrics, playlists, renders, songs and versions define SEARCH in Python
        s.put("search", () -> m("categories", 7));
        s.put("sharing", () -> m("shared_with_me", accounts.sharesTo(actor).size()));
        s.put("songs", () -> m("count", n(db.one("SELECT COUNT(*) AS n FROM songs"), "n")));
        s.put("sound", () -> m("presets", n(db.one("SELECT COUNT(*) AS n FROM sound_presets"), "n")));
        s.put("sync", () -> actor != Accounts.OWNER ? m()
                : m("folders", n(library.of(Accounts.OWNER).one("SELECT COUNT(*) AS n FROM sync_folders WHERE enabled = 1"), "n")));
        s.put("updater", () -> {
            String commit = updater.commit();
            return commit == null ? m("git", false) : m("git", true, "commit", commit);
        });
        s.put("versions", () -> {
            Map<String, Object> row = db.one("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM versions");
            Map<String, Object> distinct = db.one("SELECT COUNT(DISTINCT digest) AS n FROM versions");
            return m("count", row.get("n"), "bytes", row.get("bytes"), "distinct_files", n(distinct, "n"));
        });
        s.put("vocals", () -> m());
        s.put("youtube", () -> m("published", n(db.one("SELECT COUNT(*) AS n FROM youtube_posts WHERE status = 'published'"), "n")));
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Supplier<Object>> e : s.entrySet()) {
            try {
                out.put(e.getKey(), e.getValue().get());
            } catch (RuntimeException ex) {
                out.put(e.getKey(), m("error", "summary failed"));
            }
        }
        return out;
    }

    @GetMapping("/api/state")
    public Object state(HttpServletRequest req) {
        long acct = Api.acct(req);
        long actor = Api.actor(req);
        Map<String, Object> cfg = settings.get(acct);
        double now = System.currentTimeMillis();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("name", cfg.get("library_name"));
        out.put("version", devlog.version());
        out.put("modules", MODULES);
        out.put("failed", m());
        out.put("summary", summaries(acct, actor));
        out.put("settings", cfg);
        out.put("storage", storage(acct));
        out.put("audio", Api.AUDIO_EXT);
        out.put("started", STARTED / 1000.0);
        out.put("uptime", Math.round((now - STARTED) / 100.0) / 10.0);
        return out;
    }
}
