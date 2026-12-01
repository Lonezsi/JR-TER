import { test } from "node:test";
import assert from "node:assert/strict";
import { desktopPair, isPc, pcSrc, relOf, keepPcSound } from "../../web/daw/thispc.js";

const store = (v) => ({ getItem: () => v });

test("desktopPair reads the window's port and key, and nothing else", () => {
  assert.deepEqual(desktopPair(store(JSON.stringify({ port: 5123, key: "abc" }))), { port: 5123, key: "abc" });
  assert.equal(desktopPair(store(null)), null);
  assert.equal(desktopPair(store("{bad")), null);
  assert.equal(desktopPair(store(JSON.stringify({ port: 5123 }))), null);
  assert.equal(desktopPair(store(JSON.stringify({ port: "5123", key: "k" }))), null);
  assert.equal(desktopPair({ getItem() { throw new Error("blocked"); } }), null);
});

test("a This PC source round-trips, spaces and slashes included", () => {
  const rel = "Drums/Hard Kicks/Kick 01.wav";
  assert.equal(pcSrc(rel), "pc:" + rel);
  assert.ok(isPc(pcSrc(rel)));
  assert.equal(relOf(pcSrc(rel)), rel);
  assert.ok(!isPc("/api/samples/3/audio"));
  assert.ok(!isPc(undefined));
});

test("a sound already in My one-shots is reused, nothing is fetched", async () => {
  const had = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("must not fetch"); };
  try {
    const mine = { id: 7, name: "Kick", folder: "packs / Drums", src: "/api/samples/7/audio" };
    const got = await keepPcSound({ name: "Kick", file: "Kick.wav", folder: "packs / Drums", src: pcSrc("Drums/Kick.wav") }, [{ id: 1, name: "Snare", folder: "x" }, mine]);
    assert.equal(got, mine);
  } finally { globalThis.fetch = had; }
});
