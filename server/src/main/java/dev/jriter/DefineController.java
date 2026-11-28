package dev.jriter;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

/**
 * What a word means, for the rhyme popup's long press: /api/define?word=&lang=hu|en. Asked of
 * Wiktionary by the server, because the page's security policy only lets the browser talk to
 * this server, and so that Wiktionary sees the server and the word, never the person. Answers
 * are kept in memory (including "nothing there"), so a word is looked up once. Sign-in is
 * needed like for any /api route; no account data goes out.
 */
@RestController
public class DefineController {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String BASE = "https://en.wiktionary.org/api/rest_v1/page/definition/";
    private static final Pattern WORD = Pattern.compile("^[a-záéíóöőúüűàâäèêëìîïòôùûçñ'-]{1,40}$");
    static final int MAX_SENSES = 3, MAX_DEFS = 3, CACHE = 2000;

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    /** Least recently used out first. */
    private final Map<String, Map<String, Object>> cache = new LinkedHashMap<>(256, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, Map<String, Object>> eldest) { return size() > CACHE; }
    };

    @GetMapping("/api/define")
    public Object define(@RequestParam(required = false) String word, @RequestParam(required = false) String lang) {
        String w = check(word, lang);
        String key = lang + ":" + w;
        synchronized (cache) {
            Map<String, Object> hit = cache.get(key);
            if (hit != null) return hit;
        }
        Map<String, Object> out = parse(fetch(w), lang, w);
        synchronized (cache) { cache.put(key, out); }
        return out;
    }

    /** The word, lowercased, if it is one we'll look up; a plain 400 otherwise. */
    static String check(String word, String lang) {
        if (!"hu".equals(lang) && !"en".equals(lang)) throw new ApiError("lang must be hu or en");
        String w = word == null ? "" : word.strip().toLowerCase(Locale.ROOT);
        if (!WORD.matcher(w).matches()) throw new ApiError("That isn't a word to look up.");
        return w;
    }

    /** Wiktionary's JSON for the word, or null when it has no page. */
    private String fetch(String word) {
        HttpRequest req = HttpRequest.newBuilder(URI.create(BASE + URLEncoder.encode(word, StandardCharsets.UTF_8).replace("+", "%20")))
            .timeout(Duration.ofSeconds(5))
            .header("User-Agent", "JR-TER/1.0 (self-hosted lyrics tool)")
            .header("Accept", "application/json").build();
        try {
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (res.statusCode() == 404) return null;
            if (res.statusCode() != 200) throw new ApiError("Couldn't reach the dictionary.", 502);
            return res.body();
        } catch (IOException e) {
            throw new ApiError("Couldn't reach the dictionary.", 502);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new ApiError("Couldn't reach the dictionary.", 502);
        }
    }

    /** The first few senses in the asked language, each with a few plain-text definitions. */
    static Map<String, Object> parse(String json, String lang, String word) {
        List<Map<String, Object>> senses = new ArrayList<>();
        if (json != null) {
            try {
                JsonNode entries = JSON.readTree(json).path(lang);
                for (JsonNode e : entries) {
                    if (senses.size() >= MAX_SENSES) break;
                    List<String> defs = new ArrayList<>();
                    for (JsonNode d : e.path("definitions")) {
                        if (defs.size() >= MAX_DEFS) break;
                        String text = plain(d.path("definition").asText(""));
                        if (!text.isEmpty()) defs.add(text);
                    }
                    if (defs.isEmpty()) continue;
                    Map<String, Object> s = new LinkedHashMap<>();
                    s.put("pos", e.path("partOfSpeech").asText(""));
                    s.put("defs", defs);
                    senses.add(s);
                }
            } catch (IOException e) {
                throw new ApiError("Couldn't reach the dictionary.", 502);
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("word", word);
        out.put("lang", lang);
        out.put("senses", senses);
        out.put("source", "Wiktionary");
        out.put("url", "https://en.wiktionary.org/wiki/" + URLEncoder.encode(word, StandardCharsets.UTF_8).replace("+", "%20")
            + "#" + ("hu".equals(lang) ? "Hungarian" : "English"));
        return out;
    }

    /** A definition with its HTML links and entities turned into plain text. */
    static String plain(String html) {
        return HtmlUtils.htmlUnescape(html.replaceAll("<[^>]*>", "")).replaceAll("\\s+", " ").strip();
    }
}
