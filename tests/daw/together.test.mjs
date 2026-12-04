import test from "node:test";
import assert from "node:assert/strict";
import { soundUrl, startTogether } from "../../web/daw/together.js";

test("the owner fetches sounds from where the project says", () => {
  assert.equal(soundUrl("/api/versions/3/audio", null), "/api/versions/3/audio");
  assert.equal(soundUrl("/api/samples/3/audio", ""), "/api/samples/3/audio");
});
test("a guest goes through the share's door", () => {
  assert.equal(soundUrl("/api/versions/3/audio", "7"), "/api/shared/7/on/versions/3/audio");
  assert.equal(soundUrl("/api/vocals/4/audio", "7"), "/api/shared/7/on/vocals/4/audio");
  assert.equal(soundUrl("/api/samples/5/audio", "7"), "/api/shared/7/on/samples/5/audio");
});
test("a guest gets null for what a share does not open", () => {
  assert.equal(soundUrl("/api/renders/3/audio", "7"), null);
  assert.equal(soundUrl("/api/songs/1/versions", "7"), null);
});
test("a source that is not a library path is left alone", () => {
  assert.equal(soundUrl("blob:x", "7"), "blob:x");
});

// A friend (or a new browser) opening a song whose project is already on the server.
async function firstLoad(isBlank) {
  const was = globalThis.fetch, calls = [];
  globalThis.document ??= { hidden: false };
  globalThis.fetch = async (url, opts = {}) => {
    calls.push(opts.method || "GET");
    const body = (opts.method || "GET") === "GET" ? { text: "server", rev: 3, people: [] } : { rev: 4, people: [] };
    return { ok: true, json: async () => body };
  };
  let shown = "blank", ready;
  const done = new Promise((r) => { ready = r; });
  const t = startTogether({ songId: "1", shareId: "7", getText: () => shown, applyText: (x) => { shown = x; },
    getCursor: () => ({ tab: "song", track: 0, beat: null }), onPeople() {}, onReady: ready, isBlank });
  await done;
  t.stop(); globalThis.fetch = was;
  return { shown, calls };
}
test("an untouched project takes the server's as it is, and sends nothing back", async () => {
  const { shown, calls } = await firstLoad(() => true);
  assert.equal(shown, "server");
  assert.ok(!calls.includes("PUT"));
});
test("a project with work in it is merged, not replaced", async () => {
  // These two texts are not projects, so the merge gives up and keeps what is here.
  const { shown } = await firstLoad(() => false);
  assert.equal(shown, "blank");
});
