package dev.jriter;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

/** A JSON body over Body.JSON_MOST is refused with a 413, declared length or not. */
class JsonCapTest {
    /** A request whose declared length we control (-1 = not declared). */
    static MockHttpServletRequest req(byte[] body, long declared) {
        MockHttpServletRequest r = new MockHttpServletRequest("POST", "/x") {
            @Override
            public long getContentLengthLong() { return declared; }
        };
        r.setContent(body);
        return r;
    }

    /** {"a":"aaa..."} exactly this many bytes long. */
    static byte[] object(int total) {
        byte[] head = "{\"a\":\"".getBytes(StandardCharsets.UTF_8);
        byte[] tail = "\"}".getBytes(StandardCharsets.UTF_8);
        byte[] out = new byte[total];
        Arrays.fill(out, (byte) 'a');
        System.arraycopy(head, 0, out, 0, head.length);
        System.arraycopy(tail, 0, out, total - tail.length, tail.length);
        return out;
    }

    @Test
    void declaredOverTheCapIsRefused() {
        ApiError e = assertThrows(ApiError.class, () -> Body.json(req("{}".getBytes(), Body.JSON_MOST + 1L)));
        assertEquals(413, e.status);
    }

    @Test
    void undeclaredOverTheCapIsRefused() {
        ApiError e = assertThrows(ApiError.class, () -> Body.json(req(object(Body.JSON_MOST + 1), -1)));
        assertEquals(413, e.status);
    }

    @Test
    void atTheCapIsRead() {
        byte[] body = object(Body.JSON_MOST);
        Map<String, Object> m = Body.json(req(body, body.length));
        assertEquals(Body.JSON_MOST - 8, ((String) m.get("a")).length());
    }

    @Test
    void smallBodiesBehaveAsBefore() {
        assertTrue(Body.json(req(new byte[0], 0)).isEmpty());
        assertEquals(1, Body.json(req("{\"k\":1}".getBytes(), 7)).get("k"));
        assertEquals(400, assertThrows(ApiError.class, () -> Body.json(req("[1]".getBytes(), 3))).status);
        assertEquals(400, assertThrows(ApiError.class, () -> Body.json(req("nope".getBytes(), 4))).status);
    }
}
