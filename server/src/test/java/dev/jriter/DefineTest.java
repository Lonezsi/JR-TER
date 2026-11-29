package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The rhyme popup's long press: what Wiktionary says comes out as a few plain sentences. */
class DefineTest {
    static final String JSON = """
        {"en":[
          {"partOfSpeech":"Noun","language":"English","definitions":[
            {"definition":"A <a href=\\"/wiki/thing\\">thing</a> &amp; more."},
            {"definition":"Second."},{"definition":"Third."},{"definition":"Fourth, cut."}]},
          {"partOfSpeech":"Verb","language":"English","definitions":[{"definition":"To go."}]}],
         "hu":[
          {"partOfSpeech":"Noun","language":"Hungarian","definitions":[{"definition":"<i>love</i>   (strong\\naffection)"},{"definition":"<span></span>"}]},
          {"partOfSpeech":"Adjective","language":"Hungarian","definitions":[]},
          {"partOfSpeech":"Verb","language":"Hungarian","definitions":[{"definition":"b"}]},
          {"partOfSpeech":"Adverb","language":"Hungarian","definitions":[{"definition":"c"}]},
          {"partOfSpeech":"Particle","language":"Hungarian","definitions":[{"definition":"d"}]}]}
        """;

    @SuppressWarnings("unchecked")
    List<Map<String, Object>> senses(Map<String, Object> m) { return (List<Map<String, Object>>) m.get("senses"); }

    @Test
    void htmlBecomesPlainTextAndDefinitionsAreCapped() {
        Map<String, Object> m = DefineController.parse(JSON, "en", "thing");
        assertEquals(2, senses(m).size());
        assertEquals("Noun", senses(m).get(0).get("pos"));
        assertEquals(List.of("A thing & more.", "Second.", "Third."), senses(m).get(0).get("defs"));
        assertEquals("Wiktionary", m.get("source"));
        assertEquals("https://en.wiktionary.org/wiki/thing#English", m.get("url"));
    }

    @Test
    void onlyTheAskedLanguageAndEmptyOnesAreSkipped() {
        Map<String, Object> m = DefineController.parse(JSON, "hu", "szerelem");
        List<Map<String, Object>> s = senses(m);
        assertEquals(3, s.size());                                  // capped, the empty adjective skipped
        assertEquals(List.of("love (strong affection)"), s.get(0).get("defs"));
        assertEquals("Verb", s.get(1).get("pos"));
        assertEquals("https://en.wiktionary.org/wiki/szerelem#Hungarian", m.get("url"));
    }

    @Test
    void noPageOrNoLanguageGivesNoSenses() {
        assertTrue(senses(DefineController.parse(null, "hu", "xyz")).isEmpty());
        assertTrue(senses(DefineController.parse("{\"en\":[]}", "hu", "xyz")).isEmpty());
        assertTrue(senses(DefineController.parse("{}", "en", "xyz")).isEmpty());
    }

    static final String FORM_OF = """
        {"hu":[{"partOfSpeech":"Noun","language":"Hungarian","definitions":[
          {"definition":"<span class=\\"form-of-definition use-with-mention\\"><a href=\\"/wiki/Appendix:Glossary#singular_number\\" title=\\"Appendix:Glossary\\">singular</a> of <span class=\\"form-of-definition-link\\"><i class=\\"Latn mention\\" lang=\\"hu\\"><a rel=\\"mw:WikiLink\\" href=\\"/wiki/ház#Hungarian\\" title=\\"ház\\">ház</a></i></span></span>"}]}]}
        """;

    @Test
    void anInflectedFormPointsAtItsRoot() {
        assertEquals("ház", DefineController.lemmaOf(FORM_OF, "hu"));
        assertNull(DefineController.lemmaOf(FORM_OF, "en"));
        assertNull(DefineController.lemmaOf(JSON, "en"));
        assertNull(DefineController.lemmaOf(null, "hu"));
    }

    static final String HU_WIKI = """
        {"parse":{"title":"szerelem","wikitext":"[[Fájl:Rodin.jpg|thumb|200px|Rodin: Csók]]\\n{{hunfn}}\\n# A szeretett [[személy]] [[iránt]]i [[vágy]]ban és [[vonzalom|vonzalmon]] alapuló '''érzelem'''.{{forrás}}\\n#: ''Őrült '''szerelmet''' érzek irántad!''\\n# Személyre is utalhat.\\n#* idézet\\n{{hunsyn}}\\n* [[szenvedély]]\\n{{hunige}}\\n# [[szeret]]ni\\n{{-ford-}}\\n# Not a meaning, a translation block.\\n{{hunfn}}\\n# nope"}}
        """;

    @Test
    void wikiszotarGivesMeaningsWithoutExamplesTranslationsOrMarkup() {
        List<Map<String, Object>> s = DefineController.parseHu(HU_WIKI);
        assertEquals(2, s.size());
        assertEquals("főnév", s.get(0).get("pos"));
        assertEquals(List.of("A szeretett személy iránti vágyban és vonzalmon alapuló érzelem.", "Személyre is utalhat."),
            s.get(0).get("defs"));
        assertEquals("ige", s.get(1).get("pos"));
        assertEquals(List.of("szeretni"), s.get(1).get("defs"));
        assertTrue(DefineController.parseHu("{\"error\":{\"code\":\"missingtitle\"}}").isEmpty());
        assertTrue(DefineController.parseHu(null).isEmpty());
    }

    @Test
    void datamuseGivesTheAskedWordOnly() {
        String json = "[{\"word\":\"lugubrious\",\"score\":1,\"defs\":[\"adj\\tGloomy, mournful.\",\"adj\\tSecond.\",\"n\\tA thing.\"]}]";
        List<Map<String, Object>> s = DefineController.parseDatamuse(json, "lugubrious");
        assertEquals(2, s.size());
        assertEquals("adjective", s.get(0).get("pos"));
        assertEquals(List.of("Gloomy, mournful.", "Second."), s.get(0).get("defs"));
        assertEquals("noun", s.get(1).get("pos"));
        assertTrue(DefineController.parseDatamuse(json, "lugubriously").isEmpty());   // it answers with a near spelling
        assertTrue(DefineController.parseDatamuse("[]", "x").isEmpty());
        assertTrue(DefineController.parseDatamuse(null, "x").isEmpty());
    }

    @Test
    void urbanDictionaryKeepsTheTwoBestLikedAsShortPlainText() {
        String json = "{\"list\":[{\"definition\":\"meh\",\"thumbs_up\":1},{\"definition\":\"very [swag] and [cool]\\r\\nyes\",\"thumbs_up\":50},"
            + "{\"definition\":\"" + "x".repeat(400) + "\",\"thumbs_up\":20}]}";
        List<Map<String, Object>> s = DefineController.parseUrban(json);
        assertEquals(1, s.size());
        assertEquals("slang", s.get(0).get("pos"));
        @SuppressWarnings("unchecked") List<String> defs = (List<String>) s.get(0).get("defs");
        assertEquals(2, defs.size());
        assertEquals("very swag and cool yes", defs.get(0));
        assertEquals(DefineController.SLANG_LENGTH + 1, defs.get(1).length());
        assertTrue(defs.get(1).endsWith("…"));
        assertTrue(DefineController.parseUrban("{\"list\":[]}").isEmpty());
    }

    @Test
    @SuppressWarnings("unchecked")
    void answerListsEverySourceAndFlattensTheSenses() {
        var a = new DefineController.Group("A", "http://a", DefineController.senses(JSON, "en"));
        var b = new DefineController.Group("B", "http://b", DefineController.parseHu(HU_WIKI));
        Map<String, Object> m = DefineController.answer(List.of(a, b), "en", "thing");
        List<Map<String, Object>> sources = (List<Map<String, Object>>) m.get("sources");
        assertEquals(List.of("A", "B"), sources.stream().map(s -> s.get("name")).toList());
        assertEquals(4, senses(m).size());                              // 2 + 2, in order
        assertEquals("Noun", senses(m).get(0).get("pos"));
        assertEquals("főnév", senses(m).get(2).get("pos"));
        assertEquals("A", m.get("source"));
        assertEquals("http://a", m.get("url"));
        Map<String, Object> none = DefineController.answer(List.of(), "hu", "xyz");
        assertEquals("Wiktionary", none.get("source"));
        assertTrue(((List<?>) none.get("sources")).isEmpty());
    }

    @Test
    void onlyWordsAreLookedUp() {
        assertEquals("szerelem", DefineController.check(" Szerelem ", "hu"));
        assertEquals("don't", DefineController.check("don't", "en"));
        for (String bad : new String[] {null, "", "../x", "a b", "x".repeat(41), "a/b", "a?b=c", "%2e"})
            assertEquals(400, assertThrows(ApiError.class, () -> DefineController.check(bad, "en")).status, String.valueOf(bad));
        assertEquals(400, assertThrows(ApiError.class, () -> DefineController.check("word", "de")).status);
        assertEquals(400, assertThrows(ApiError.class, () -> DefineController.check("word", null)).status);
    }
}
