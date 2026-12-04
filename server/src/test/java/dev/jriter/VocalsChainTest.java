package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** A take's chain: rack.js units and the two vocal-only kinds, old takes too; the shape only. */
class VocalsChainTest {
    @Test
    void theNewShapePasses() {
        Map<String, Object> eq = Map.of("id", "eq", "type", "eq", "on", true,
                "bands", List.of(Map.of("id", "b1", "type", "highpass", "freq", 80)));
        assertDoesNotThrow(() -> VocalsController.checkChain(List.of(eq,
                Map.of("id", "u1", "type", "reverb", "on", true, "size", 2.5),
                Map.of("id", "u2", "type", "autotune", "on", true, "key", 3, "scale", "major"),
                Map.of("id", "u3", "type", "sidechain", "on", true, "dir", "voice"))));
    }

    @Test
    void anOldTakePasses() {
        assertDoesNotThrow(() -> VocalsController.checkChain(List.of(
                Map.of("type", "eq", "on", true, "lowcut", 80, "low", 0),
                Map.of("type", "limiter", "on", true, "threshold", -12))));
    }

    @Test
    void badShapesAreRefused() {
        assertThrows(ApiError.class, () -> VocalsController.checkChain("nope"));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of(Map.of("type", "flanger"))));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of("junk")));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(Collections.nCopies(17, Map.of("type", "gain"))));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of(Map.of("type", "eq", "bands", "x"))));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of(
                Map.of("type", "eq", "bands", Collections.nCopies(25, Map.of("type", "peaking"))))));
        assertThrows(ApiError.class, () -> VocalsController.checkChain(List.of(Map.of("type", "eq", "bands", List.of(1)))));
    }
}
