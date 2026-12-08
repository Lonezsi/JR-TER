package dev.jriter;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Every request passes here first: the same order as jriter/http.py's _route. A broken
 * auth.json shuts everything but /api/health; /orarend becomes a fragment redirect; then
 * the door, by cookie, Foyer, or a scoped machine token. Puts the account in WHO. The security
 * headers (Csp) go on first, so every answer carries them.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class Door extends OncePerRequestFilter {
    public static final String WHO = "jriter.who";
    /** The same list as OPEN_PAGES in jriter/http.py. /glass.css is the shared look: without it the sign-in
     *  page (and every page, for anyone not signed in yet) draws with no glass at all. */
    static final Set<String> OPEN_PAGES = Set.of("/login", "/legal", "/jriter.css", "/glass.css", "/favicon.ico");
    static final Set<String> OPEN_API = Set.of("/api/auth/state", "/api/auth/login", "/api/auth/setup",
            "/api/health", "/api/auth/signup", "/api/appearance/font", "/api/auth/foyer-login");
    static final String[] OPEN_API_UNDER = {"/api/shares/invitation/", "/api/listen/"};
    /** The app itself, open to GET so a share link or guest mode can load it signed out. Same as SHELL in jriter/http.py. */
    static final Set<String> SHELL = Set.of("/", "/index.html", "/sw.js");
    static final String[] SHELL_UNDER = {"/assets/", "/lexicon/", "/img/", "/css/", "/daw/sounds/"};
    static final Map<String, String> PRETTY = Map.of("/orarend", "/#/orarend");
    static final Set<String> DAW_VIEWS = Set.of("chords", "rack", "roll", "script", "song", "mixer", "sampler");
    private static final ObjectMapper JSON = new ObjectMapper();

    private final Auth auth;
    private final Csp csp;
    private final PluginSites pluginSites;

    public Door(Auth auth, Csp csp, PluginSites pluginSites) {
        this.auth = auth;
        this.csp = csp;
        this.pluginSites = pluginSites;
    }

    /** Where an old /daw.html?song=ID&share=S&view=V link goes now. Only plain numbers pass. */
    static String dawAddress(String query) {
        String song = null, share = null, view = null;
        for (String pair : query == null ? new String[0] : query.split("&")) {
            int eq = pair.indexOf('=');
            String k = eq < 0 ? pair : pair.substring(0, eq), v = eq < 0 ? "" : pair.substring(eq + 1);
            if (k.equals("song")) song = v;
            else if (k.equals("share")) share = v;
            else if (k.equals("view")) view = v;
        }
        boolean hasSong = song != null && song.matches("[0-9]+"), hasShare = share != null && share.matches("[0-9]+");
        String at = hasSong && hasShare ? "/#/shared/" + share + "/daw/" + song : hasSong ? "/#/daw/" + song : "/#/daw";
        return at + (view != null && DAW_VIEWS.contains(view) ? "?v=" + view : "");
    }

    /** The account this request is, or null. */
    public static Long who(HttpServletRequest req) { return (Long) req.getAttribute(WHO); }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        String path = req.getRequestURI();
        String method = req.getMethod();
        Csp.secure(res, csp.policy(path)); // first, so redirects and 401s carry the headers too

        String broken = auth.damaged();
        if (broken != null && !path.equals("/api/health")) {
            String body = "JR!TER will not open. " + broken
                    + "\n\nNothing has been changed or overwritten. Repair or restore "
                    + "data/auth.json and this message goes away without a restart.";
            if (path.startsWith("/api/")) json(res, 503, Map.of("error", body, "locked", true));
            else send(res, 503, body, "text/plain; charset=utf-8");
            return;
        }

        if (method.equals("GET") && PRETTY.containsKey(path)) {
            res.setStatus(303);
            res.setHeader("Location", PRETTY.get(path));
            res.setContentLength(0);
            return;
        }
        // The DAW was its own page, /daw.html, until 4.66.0. Its links (a friend's ?share= one
        // included) still open, in the app's #/daw. Same as daw_address in jriter/http.py.
        if (method.equals("GET") && path.equals("/daw.html")) {
            res.setStatus(303);
            res.setHeader("Location", dawAddress(req.getQueryString()));
            res.setContentLength(0);
            return;
        }

        String cookies = req.getHeader("Cookie");
        Long who = auth.accountFor(cookies);
        req.setAttribute(WHO, who);
        // A session that is used stays: one more than a week old is swapped for a fresh one, so only
        // a month without opening JR!TER signs anyone out. An account made from a share link with
        // just a name has no password to sign back in with, and depends on this.
        Long renew = who == null ? null : auth.renewFor(cookies);
        if (renew != null && renew.equals(who)) {
            boolean https = "https".equalsIgnoreCase(req.getHeader("X-Forwarded-Proto"));
            res.addHeader("Set-Cookie", Auth.COOKIE + "=" + auth.issue(who) + "; Path=/; HttpOnly; SameSite=Lax;"
                    + (https ? " Secure;" : "") + " Max-Age=" + (Auth.SESSION_DAYS * 86400));
        }
        if (!isOpen(method, path) && who == null) {
            String raw = req.getHeader("X-Jriter-Token");
            if (raw == null || raw.isBlank()) raw = req.getHeader("X-Jong-Token");
            Long owner = auth.tokenAccount(raw, method, path);
            if (owner == null) {
                if (path.startsWith("/api/")) json(res, 401, Map.of("error", "Sign in to use this library."));
                else {
                    res.setStatus(303);
                    res.setHeader("Location", "/login");
                    res.setContentLength(0);
                }
                return;
            }
            req.setAttribute(WHO, owner);
        }
        // The app page of an account that approved plugin sites names them in its policy (a page's policy is
        // fixed when it loads, so it is this response that matters).
        Long signedIn = Door.who(req);
        if (signedIn != null && method.equals("GET") && (path.equals("/") || path.equals("/index.html"))) {
            java.util.List<String> sites = pluginSites.get(signedIn);
            if (!sites.isEmpty()) Csp.secure(res, csp.policy(path, sites));
        }
        chain.doFilter(req, res);
    }

    static boolean isOpen(String method, String path) {
        if (OPEN_PAGES.contains(path) || OPEN_API.contains(path)) return true;
        if (method.equals("GET") && !path.startsWith("/api/")) {
            if (SHELL.contains(path)) return true;
            for (String under : SHELL_UNDER) if (path.startsWith(under) && path.length() > under.length()) return true;
        }
        for (String under : OPEN_API_UNDER) if (path.startsWith(under) && path.length() > under.length()) return true;
        return false;
    }

    static void json(HttpServletResponse res, int status, Object body) throws IOException {
        send(res, status, JSON.writeValueAsString(body), "application/json");
    }

    static void send(HttpServletResponse res, int status, String body, String type) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        res.setStatus(status);
        res.setContentType(type);
        res.setContentLength(b.length);
        res.getOutputStream().write(b);
    }
}
