package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** /api/auth/state tells the sign-in page whether the owner uploaded a display font. */
class AuthFontTest {
    AuthController ctl;
    AppearanceController look;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-test");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "");
        Accounts accounts = new Accounts(config);
        Auth auth = new Auth(config, accounts);
        accounts.create("owner", "pw", "", Accounts.OWNER);
        ctl = new AuthController(auth, accounts, config);
        look = new AppearanceController(config);
    }

    Object customFont() {
        MockHttpServletRequest r = new MockHttpServletRequest("GET", "/api/auth/state");
        r.setRemoteAddr("127.0.0.1");
        return ((Map<?, ?>) ctl.state(r)).get("custom_font");
    }

    MockHttpServletRequest asOwner(String method) {
        MockHttpServletRequest r = new MockHttpServletRequest(method, "/api/appearance/font");
        r.setAttribute(Door.WHO, Accounts.OWNER);
        return r;
    }

    @Test
    void theOwnersUploadedFontIsReportedSignedOut() throws Exception {
        assertEquals(false, customFont());
        MockHttpServletRequest up = asOwner("POST");
        up.addHeader("X-Filename", "mine.ttf");
        up.setContent(new byte[] {0, 1, 0, 0, 1, 2, 3, 4});
        look.upload(up);
        assertEquals(true, customFont());
        look.clear(asOwner("DELETE"));
        assertEquals(false, customFont());
    }
}
