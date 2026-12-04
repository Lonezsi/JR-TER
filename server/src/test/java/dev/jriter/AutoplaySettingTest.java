package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Keep playing belongs to the account: on until it is turned off, and a switch, not a string. */
class AutoplaySettingTest {
    @TempDir Path tmp;

    @Test
    void itIsOnUntilTheAccountTurnsItOff() {
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        Settings settings = new Settings(config);
        assertEquals(true, Settings.defaults().get("autoplay"));
        assertEquals(true, settings.get(1).get("autoplay"));
        assertEquals(false, settings.save(1, new java.util.LinkedHashMap<>(Map.of("autoplay", false))).get("autoplay"));
        assertEquals(false, settings.get(1).get("autoplay"));
        assertEquals(true, settings.get(2).get("autoplay"), "another account is not touched");
    }

    @Test
    void onlyTrueOrFalseIsAnAnswer() {
        CoreController.checkAutoplay(Map.of("autoplay", true));
        CoreController.checkAutoplay(Map.of("accent", "#fff"));
        for (Object bad : new Object[] {"x", 1, "false"})
            assertEquals(400, assertThrows(ApiError.class, () -> CoreController.checkAutoplay(Map.of("autoplay", bad))).status);
    }
}