package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** A session renews itself while it's used (Door, Auth.renewFor): an account made from a share link
 *  with only a name has no password to sign back in with, so a used session must not run out. */
class SessionRenewTest {
    Accounts accounts;
    Auth auth;
    long anna;

    @BeforeEach
    void fresh() throws Exception {
        Path tmp = Files.createTempDirectory("jriter-renew");
        Config config = new Config(tmp.resolve("data"), tmp.resolve("web"), tmp.resolve("glass.css"), "http://127.0.0.1:1");
        accounts = new Accounts(config);
        auth = new Auth(config, accounts);
        accounts.create("owner", "pw", "", Accounts.OWNER);
        anna = Accounts.num(accounts.create("anna", "her password", "", null).get("id"));
    }

    String issuedDaysAgo(long id, int days) {
        String body = (System.currentTimeMillis() / 1000 - days * 86400L) + "." + id + ".00ff00ff00ff00ff";
        return body + "." + auth.sign(body, id);
    }

    @Test
    void aFreshSessionIsLeftAlone() {
        assertNull(auth.renewFor(Auth.COOKIE + "=" + auth.issue(anna)));
    }

    @Test
    void aWeekOldSessionIsRenewedForItsOwner() {
        String header = "other=1; " + Auth.COOKIE + "=" + issuedDaysAgo(anna, 8);
        assertEquals(anna, auth.accountFor(header));
        assertEquals(anna, auth.renewFor(header));
    }

    @Test
    void anExpiredOrForgedSessionIsNotRenewed() {
        assertNull(auth.renewFor(Auth.COOKIE + "=" + issuedDaysAgo(anna, Auth.SESSION_DAYS + 1)));
        String good = issuedDaysAgo(anna, 8);
        String forged = good.substring(0, good.length() - 1) + (good.endsWith("0") ? "1" : "0");
        assertNull(auth.renewFor(Auth.COOKIE + "=" + forged));
        assertNull(auth.renewFor(null));
    }
}
