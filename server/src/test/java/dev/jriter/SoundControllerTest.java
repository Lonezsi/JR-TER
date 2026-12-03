package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** A preset keeps its effects chain: a compressor added on the Effects tab is there after a reload. */
class SoundControllerTest {
    @SuppressWarnings("unchecked")
    @Test
    void theRackIsKeptInShape() {
        Map<String, Object> comp = new LinkedHashMap<>(Map.of("id", "u1", "kind", "comp", "on", true, "threshold", -20, "ratio", 4.5));
        comp.put("note", "dropped: not a number");
        comp.put("big", 1e9);
        Map<String, Object> raw = new LinkedHashMap<>();
        raw.put("rack", List.of(comp, Map.of("kind", "Bad Kind!"), "junk", Map.of("kind", "eq")));
        raw.put("rack_v", 2);
        Map<String, Object> out = SoundController.normalise(raw);
        List<Map<String, Object>> rack = (List<Map<String, Object>>) out.get("rack");
        assertEquals(2, rack.size(), "the bad kind and the string go");
        assertEquals("comp", rack.get(0).get("kind"));
        assertEquals(-20, rack.get(0).get("threshold"));
        assertEquals(4.5, rack.get(0).get("ratio"));
        assertFalse(rack.get(0).containsKey("note"));
        assertFalse(rack.get(0).containsKey("big"));
        assertEquals("eq", rack.get(1).get("id"), "a unit without an id takes its kind");
        assertEquals(2, out.get("rack_v"));
    }

    @Test
    void aPresetWithoutARackStaysWithout() {
        assertFalse(SoundController.normalise(Map.of("gain", 1)).containsKey("rack"));
    }
}
