// Run: node --experimental-strip-types --test tests/audio/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ask, unreachable } from "../../ui/src/lib/upnext.ts";

test("a network failure or a 5xx is the server being unreachable", async () => {
  assert.equal(unreachable(Object.assign(new Error("x"), { status: 0 })), true);
  assert.equal(unreachable(Object.assign(new Error("x"), { status: 503 })), true);
  assert.equal(unreachable(new TypeError("Failed to fetch")), true);
  assert.equal(unreachable(Object.assign(new Error("x"), { status: 404 })), false);
  const r = await ask(() => Promise.reject(Object.assign(new Error("x"), { status: 502 })));
  assert.deepEqual(r, { data: null, down: true });
});

test("an empty answer stays quiet", async () => {
  assert.deepEqual(await ask(async () => ({})), { data: {}, down: false });
  const r = await ask(() => Promise.reject(Object.assign(new Error("nope"), { status: 404 })));
  assert.deepEqual(r, { data: null, down: false });
});

test("keepGoing toasts with a Retry that calls keepGoing again", () => {
  const src = readFileSync(new URL("../../ui/src/lib/player.svelte.ts", import.meta.url), "utf8");
  assert.match(src, /Keep playing could not reach JR!TER[\s\S]{0,120}label: "Retry", run: \(\) => \{ void keepGoing\(\)/);
  assert.match(src, /else if \(askedDown\)/);
});
