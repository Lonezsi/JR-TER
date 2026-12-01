// Run: node --experimental-strip-types --test tests/desktop/*.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { takeDesktop } from "../../ui/src/lib/desktopHash.ts";

const KEY = "Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmc";

test("the window address gives the port and key, and leaves the route", () => {
  const got = takeDesktop(`#/?desktop=5123-${KEY}`);
  assert.equal(got.port, 5123);
  assert.equal(got.key, KEY);
  assert.equal(got.hash, "#/");
});

test("other parts of the address stay", () => {
  assert.equal(takeDesktop(`#/inbox?tab=waiting&desktop=7-${KEY}`).hash, "#/inbox?tab=waiting");
  assert.equal(takeDesktop(`#/song/3?desktop=40000-${KEY}`).hash, "#/song/3");
});

test("an ordinary address is not desktop mode", () => {
  assert.equal(takeDesktop("#/"), null);
  assert.equal(takeDesktop(""), null);
  assert.equal(takeDesktop("#/inbox?tab=x"), null);
});

test("nonsense is refused", () => {
  assert.equal(takeDesktop("#/?desktop=abc-" + KEY), null);
  assert.equal(takeDesktop("#/?desktop=70000-" + KEY), null);
  assert.equal(takeDesktop("#/?desktop=0-" + KEY), null);
  assert.equal(takeDesktop("#/?desktop=5000-short"), null);
  assert.equal(takeDesktop("#/?desktop=5000-" + KEY + "<script>"), null);
});
