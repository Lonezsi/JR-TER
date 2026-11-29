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
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.function.Supplier;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.util.HtmlUtils;

/**
 * What a word means, for the rhyme popup's long press: /api/define?word=&lang=hu|en. Asked of
 * several dictionaries by the server, in parallel, because the page's security policy only lets
 * the browser talk to this server, and so that they see the server and the word, never the
 * person:
 *   - English Wiktionary (both languages). If the word is an inflected form (házban), the root
 *     it points at (ház) is looked up too, because the rare, inflected words are the ones whose
 *     own entry says only "inessive singular of ...".
 *   - Hungarian Wiktionary, Wikiszótár (Hungarian words, explained in Hungarian).
 *   - WordNet through Datamuse (English words).
 *   - Urban Dictionary, only for English words nobody above knows: slang.
 * The answer lists each source that had something under "sources"; "senses" is all of them
 * flattened, for older pages. Answers are kept in memory (including "nothing there"), so a word
 * is looked up once, unless a source couldn't be reached, which is asked again next time.
 * Sign-in is needed like for any /api route; no account data goes out.
 */
@RestController
public class DefineController {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final String BASE = "https://en.wiktionary.org/api/rest_v1/page/definition/";
    private static final String HU_API = "https://hu.wiktionary.org/w/api.php?action=parse&format=json&formatversion=2&redirects=1&prop=wikitext&page=";
    private static final String DATAMUSE = "https://api.datamuse.com/words?md=d&max=1&sp=";
    private static final String URBAN = "https://api.urbandictionary.com/v0/define?term=";
    private static final Pattern WORD = Pattern.compile("^[a-záéíóöőúüűàâäèêëìîïòôùûçñ'-]{1,40}$");
    static final int MAX_SENSES = 3, MAX_DEFS = 3, CACHE = 2000, SLANG_DEFS = 2, SLANG_LENGTH = 300;

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3))
        .followRedirects(HttpClient.Redirect.NORMAL).build();
    private final Executor pool = Executors.newCachedThreadPool(r -> { Thread t = new Thread(r, "define"); t.setDaemon(true); return t; });
    /** Least recently used out first. */
    private final Map<String, Map<String, Object>> cache = new LinkedHashMap<>(256, 0.75f, true) {
        @Override protected boolean removeEldestEntry(Map.Entry<String, Map<String, Object>> eldest) { return size() > CACHE; }
    };

    /** One source's answer: its name, the page to read more, its senses. */
    record Group(String name, String url, List<Map<String, Object>> senses) {}
    /** What a source gave: groups (maybe none), or failed when it couldn't be reached. */
    private record Got(List<Group> groups, boolean failed) {}

    @GetMapping("/api/define")
    public Object define(@RequestParam(required = false) String word, @RequestParam(required = false) String lang) {
        String w = check(word, lang);
        String key = lang + ":" + w;
        synchronized (cache) {
            Map<String, Object> hit = cache.get(key);
            if (hit != null) return hit;
        }
        List<CompletableFuture<Got>> asked = new ArrayList<>();
        asked.add(attempt(() -> wiktionary(w, lang)));
        if ("hu".equals(lang)) asked.add(attempt(() -> huWiktionary(w)));
        else asked.add(attempt(() -> datamuse(w)));
        List<Got> got = asked.stream().map(CompletableFuture::join).toList();
        boolean failed = got.stream().anyMatch(Got::failed);
        List<Group> groups = new ArrayList<>();
        for (Got g : got) groups.addAll(g.groups());
        if (groups.isEmpty() && "en".equals(lang)) {
            Got slang = attempt(() -> urban(w)).join();
            failed |= slang.failed();
            groups.addAll(slang.groups());
        }
        if (groups.isEmpty() && got.stream().allMatch(Got::failed)) throw new ApiError("Couldn't reach the dictionary.", 502);
        Map<String, Object> out = answer(groups, lang, w);
        if (!failed) synchronized (cache) { cache.put(key, out); }
        return out;
    }

    /** The word, lowercased, if it is one we'll look up; a plain 400 otherwise. */
    static String check(String word, String lang) {
        if (!"hu".equals(lang) && !"en".equals(lang)) throw new ApiError("lang must be hu or en");
        String w = word == null ? "" : word.strip().toLowerCase(Locale.ROOT);
        if (!WORD.matcher(w).matches()) throw new ApiError("That isn't a word to look up.");
        return w;
    }

    private CompletableFuture<Got> attempt(Supplier<List<Group>> source) {
        return CompletableFuture.supplyAsync(() -> {
            try { return new Got(source.get(), false); }
            catch (RuntimeException e) { return new Got(List.of(), true); }
        }, pool);
    }

    private static String enc(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8).replace("+", "%20"); }

    /** The body at a URL, or null when there is no such page (404). */
    private String fetch(String url) {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url))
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

    // ── the sources ─────────────────────────────────────────────────────────

    private static String wikiUrl(String word, String lang) {
        return "https://en.wiktionary.org/wiki/" + enc(word) + "#" + ("hu".equals(lang) ? "Hungarian" : "English");
    }

    private List<Group> wiktionary(String word, String lang) {
        String json = fetch(BASE + enc(word));
        List<Group> out = new ArrayList<>();
        List<Map<String, Object>> senses = senses(json, lang);
        if (!senses.isEmpty()) out.add(new Group("Wiktionary", wikiUrl(word, lang), senses));
        String root = lemmaOf(json, lang);
        if (root != null && !root.equals(word) && WORD.matcher(root).matches()) {
            try {
                List<Map<String, Object>> rs = senses(fetch(BASE + enc(root)), lang);
                if (!rs.isEmpty()) out.add(new Group("Wiktionary: " + root, wikiUrl(root, lang), rs));
            } catch (RuntimeException e) { /* the root is a bonus; the word's own entry stands */ }
        }
        return out;
    }

    private List<Group> huWiktionary(String word) {
        List<Map<String, Object>> senses = parseHu(fetch(HU_API + enc(word)));
        return senses.isEmpty() ? List.of()
            : List.of(new Group("Wikiszótár", "https://hu.wiktionary.org/wiki/" + enc(word), senses));
    }

    private List<Group> datamuse(String word) {
        List<Map<String, Object>> senses = parseDatamuse(fetch(DATAMUSE + enc(word)), word);
        return senses.isEmpty() ? List.of() : List.of(new Group("WordNet (Datamuse)", "https://www.datamuse.com/api/", senses));
    }

    private List<Group> urban(String word) {
        List<Map<String, Object>> senses = parseUrban(fetch(URBAN + enc(word)));
        return senses.isEmpty() ? List.of()
            : List.of(new Group("Urban Dictionary", "https://www.urbandictionary.com/define.php?term=" + enc(word), senses));
    }

    // ── reading what they say ───────────────────────────────────────────────

    private static Map<String, Object> sense(String pos, List<String> defs) {
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("pos", pos);
        s.put("defs", defs);
        return s;
    }

    /** The first few senses in the asked language, each with a few plain-text definitions. */
    static List<Map<String, Object>> senses(String json, String lang) {
        List<Map<String, Object>> senses = new ArrayList<>();
        if (json == null) return senses;
        try {
            for (JsonNode e : JSON.readTree(json).path(lang)) {
                if (senses.size() >= MAX_SENSES) break;
                List<String> defs = new ArrayList<>();
                for (JsonNode d : e.path("definitions")) {
                    if (defs.size() >= MAX_DEFS) break;
                    String text = plain(d.path("definition").asText(""));
                    if (!text.isEmpty()) defs.add(text);
                }
                if (!defs.isEmpty()) senses.add(sense(e.path("partOfSpeech").asText(""), defs));
            }
        } catch (IOException e) {
            throw new ApiError("Couldn't reach the dictionary.", 502);
        }
        return senses;
    }

    private static final Pattern FORM_OF = Pattern.compile("form-of-definition-link[^>]*>.*?title=\"([^\"#]+)\"");

    /** The root a word is only a form of ("inessive singular of ház" -> ház), or null. Only when
     *  every definition is such a pointer: a word with a meaning of its own (szerelem, which is
     *  also a form of szerel) has no need of another entry. */
    static String lemmaOf(String json, String lang) {
        if (json == null) return null;
        String root = null;
        try {
            for (JsonNode e : JSON.readTree(json).path(lang))
                for (JsonNode d : e.path("definitions")) {
                    Matcher m = FORM_OF.matcher(d.path("definition").asText(""));
                    if (!m.find()) return null;
                    if (root == null) root = HtmlUtils.htmlUnescape(m.group(1)).strip().toLowerCase(Locale.ROOT);
                }
        } catch (IOException e) { return null; }
        return root;
    }

    /* The part-of-speech templates a Wikiszótár entry opens each of its meanings with. */
    private static final Map<String, String> HU_POS = Map.of("hunfn", "főnév", "hunmn", "melléknév", "hunige", "ige", "hunhsz", "határozószó");
    private static final Pattern HU_TEMPLATE = Pattern.compile("^\\s*\\{\\{(hun[a-zé]+)(?:\\|[^}]*)?}}");
    private static final Pattern HU_DEF = Pattern.compile("^#(?![:*#])\\s*(.+)$");

    /** Wikiszótár's wikitext as senses: "# meaning" lines under a {{hunfn}}-style template;
     *  examples (#:), translations and the rest are left. */
    static List<Map<String, Object>> parseHu(String json) {
        List<Map<String, Object>> senses = new ArrayList<>();
        if (json == null) return senses;
        String text;
        try {
            text = JSON.readTree(json).path("parse").path("wikitext").asText("");
        } catch (IOException e) {
            throw new ApiError("Couldn't reach the dictionary.", 502);
        }
        String pos = null;
        List<String> defs = new ArrayList<>();
        for (String line : text.split("\\R")) {
            if (line.contains("{{-ford-}}")) break;
            Matcher t = HU_TEMPLATE.matcher(line);
            if (t.find() && HU_POS.containsKey(t.group(1))) {
                if (pos != null && !defs.isEmpty()) senses.add(sense(pos, defs));
                pos = HU_POS.get(t.group(1));
                defs = new ArrayList<>();
                continue;
            }
            Matcher d = HU_DEF.matcher(line);
            if (pos != null && d.find() && defs.size() < MAX_DEFS) {
                String clean = plain(wikitext(d.group(1)));
                if (!clean.isEmpty()) defs.add(clean);
            }
        }
        if (pos != null && !defs.isEmpty()) senses.add(sense(pos, defs));
        return senses.size() > MAX_SENSES ? new ArrayList<>(senses.subList(0, MAX_SENSES)) : senses;
    }

    /** Wikitext inline markup as plain text: links to their text, templates and quotes gone. */
    static String wikitext(String s) {
        String out = s.replaceAll("<ref[^>]*>.*?</ref>|<ref[^>]*/>", "");
        String prev;
        do { prev = out; out = out.replaceAll("\\{\\{[^{}]*}}", ""); } while (!out.equals(prev));
        out = out.replaceAll("\\[\\[[^\\]|]*\\|([^\\]]*)]]", "$1").replaceAll("\\[\\[([^\\]]*)]]", "$1");
        return out.replace("'''", "").replace("''", "");
    }

    private static final Map<String, String> POS = Map.of("n", "noun", "v", "verb", "adj", "adjective", "adv", "adverb");

    /** Datamuse's definitions ("adj\tGloomy...") for the word asked, grouped by part of speech.
     *  Datamuse answers with the closest spelling when it lacks the word, so another word is nothing. */
    static List<Map<String, Object>> parseDatamuse(String json, String word) {
        List<Map<String, Object>> senses = new ArrayList<>();
        if (json == null) return senses;
        try {
            JsonNode first = JSON.readTree(json).path(0);
            if (!word.equals(first.path("word").asText(""))) return senses;
            Map<String, List<String>> byPos = new LinkedHashMap<>();
            for (JsonNode d : first.path("defs")) {
                String[] parts = d.asText("").split("\t", 2);
                String text = plain(parts[parts.length - 1]);
                if (text.isEmpty()) continue;
                List<String> list = byPos.computeIfAbsent(parts.length > 1 ? POS.getOrDefault(parts[0], "") : "", k -> new ArrayList<>());
                if (list.size() < MAX_DEFS) list.add(text);
            }
            for (Map.Entry<String, List<String>> e : byPos.entrySet()) {
                if (senses.size() >= MAX_SENSES) break;
                senses.add(sense(e.getKey(), e.getValue()));
            }
        } catch (IOException e) {
            throw new ApiError("Couldn't reach the dictionary.", 502);
        }
        return senses;
    }

    /** Urban Dictionary's two best-liked entries, as plain, shortened text. */
    static List<Map<String, Object>> parseUrban(String json) {
        List<Map<String, Object>> senses = new ArrayList<>();
        if (json == null) return senses;
        try {
            List<JsonNode> list = new ArrayList<>();
            JSON.readTree(json).path("list").forEach(list::add);
            list.sort(Comparator.comparingInt((JsonNode n) -> n.path("thumbs_up").asInt(0)).reversed());
            List<String> defs = new ArrayList<>();
            for (JsonNode n : list) {
                if (defs.size() >= SLANG_DEFS) break;
                String text = plain(n.path("definition").asText("").replace("[", "").replace("]", ""));
                if (text.isEmpty()) continue;
                defs.add(text.length() > SLANG_LENGTH ? text.substring(0, SLANG_LENGTH).stripTrailing() + "…" : text);
            }
            if (!defs.isEmpty()) senses.add(sense("slang", defs));
        } catch (IOException e) {
            throw new ApiError("Couldn't reach the dictionary.", 502);
        }
        return senses;
    }

    /** Wiktionary alone, as the answer used to be: the senses, the source and its page. */
    static Map<String, Object> parse(String json, String lang, String word) {
        List<Group> groups = new ArrayList<>();
        List<Map<String, Object>> senses = senses(json, lang);
        if (!senses.isEmpty()) groups.add(new Group("Wiktionary", wikiUrl(word, lang), senses));
        return answer(groups, lang, word);
    }

    /** The answer: each source's group, and every sense flattened for pages that read only that.
     *  "source" and "url" are the first source's (Wiktionary's page when nothing was found). */
    static Map<String, Object> answer(List<Group> groups, String lang, String word) {
        List<Map<String, Object>> flat = new ArrayList<>();
        List<Map<String, Object>> sources = new ArrayList<>();
        for (Group g : groups) {
            flat.addAll(g.senses());
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("name", g.name());
            s.put("url", g.url());
            s.put("senses", g.senses());
            sources.add(s);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("word", word);
        out.put("lang", lang);
        out.put("senses", flat);
        out.put("source", groups.isEmpty() ? "Wiktionary" : groups.get(0).name());
        out.put("url", groups.isEmpty() ? wikiUrl(word, lang) : groups.get(0).url());
        out.put("sources", sources);
        return out;
    }

    /** A definition with its HTML links and entities turned into plain text. */
    static String plain(String html) {
        return HtmlUtils.htmlUnescape(html.replaceAll("<[^>]*>", "")).replaceAll("\\s+", " ").strip();
    }
}
