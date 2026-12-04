package dev.jriter;

import jakarta.servlet.http.HttpServletRequest;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The sites this account lets the DAW load plugins from (see PluginSites). */
@RestController
public class PluginSitesController {
    private final PluginSites sites;

    public PluginSitesController(PluginSites sites) { this.sites = sites; }

    private static Map<String, Object> said(List<String> l) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("sites", l);
        return out;
    }

    @GetMapping("/api/daw/plugin-sites")
    public Object list(HttpServletRequest req) { return said(sites.get(Api.acct(req))); }

    @PostMapping("/api/daw/plugin-sites")
    public Object add(HttpServletRequest req) {
        long acct = Api.acct(req);
        return said(sites.add(acct, Body.json(req).get("site")));
    }

    @DeleteMapping("/api/daw/plugin-sites")
    public Object remove(HttpServletRequest req, @RequestParam(name = "site", defaultValue = "") String site) {
        return said(sites.remove(Api.acct(req), site));
    }
}
