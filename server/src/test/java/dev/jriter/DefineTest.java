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
