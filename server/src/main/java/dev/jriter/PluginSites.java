package dev.jriter;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/**
 * The sites an account has approved to load Web Audio Module plugins from (the DAW's Plugin effect).
 * One list per account, in its home folder as plugin-sites.json. Door puts them into the CSP of that
 * account's app page, so a site that was never approved cannot run a script there. Every entry is
 * an origin and nothing else: it is checked on the way in and again on the way out, so a file
 * edited by hand can never put anything but an origin into a header.
 */
@Component
public class PluginSites {
    static final int MAX = 50;
    private static final Pattern ORIGIN = Pattern.compile(
            "^(https://[a-z0-9]([a-z0-9.-]*[a-z0-9])?|http://(localhost|127\\.0\\.0\\.1))(:[0-9]{1,5})?$");
    private static final ObjectMapper JSON = new ObjectMapper();
    private final Config config;

    public PluginSites(Config config) { this.config = config; }

    /** The origin a raw value stands for, or null when it is not a plain origin. */
    static String clean(Object raw) {
        if (!(raw instanceof String s)) return null;
        String o = s.strip().toLowerCase(java.util.Locale.ROOT);
        if (o.endsWith("/")) o = o.substring(0, o.length() - 1);
        return o.length() <= 200 && ORIGIN.matcher(o).matches() ? o : null;
    }

    private Path file(long acct) { return config.home(acct).resolve("plugin-sites.json"); }

    public List<String> get(long acct) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        try {
            List<Object> raw = JSON.readValue(file(acct).toFile(), new TypeReference<List<Object>>() {});
            for (Object o : raw) {
                String c = clean(o);
                if (c != null && out.size() < MAX) out.add(c);
            }
        } catch (IOException | RuntimeException e) {
            return new ArrayList<>();
        }
        return new ArrayList<>(out);
    }

    public synchronized List<String> add(long acct, Object raw) {
        String o = clean(raw);
        if (o == null) throw new ApiError("That is not a plugin site.");
        List<String> l = get(acct);
        if (l.contains(o)) return l;
        if (l.size() >= MAX) throw new ApiError("That is as many plugin sites as one account can have.");
        l.add(o);
        return save(acct, l);
    }

    public synchronized List<String> remove(long acct, Object raw) {
        String o = clean(raw);
        List<String> l = get(acct);
        if (o == null || !l.remove(o)) return l;
        return save(acct, l);
    }

    private List<String> save(long acct, List<String> l) {
        config.ensureHome(acct);
        Path p = file(acct);
        Path tmp = Path.of(p + ".tmp");
        try {
            JSON.writeValue(tmp.toFile(), l);
            Files.move(tmp, p, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            throw new ApiError("Could not save that.", 500);
        }
        return l;
    }
}
