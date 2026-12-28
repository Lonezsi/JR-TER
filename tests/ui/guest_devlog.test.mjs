// The guest service worker answers GET /api/devlog from entries baked into the build
// (__JRITER_DEVLOG__), with the server's ?since rule (DevlogController.parse/compare).
// Run with: node --experimental-strip-types --test tests/ui/guest_devlog.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FIXTURE = ["4.10.0", "4.9.0", "4.2.1", "4.2", "3.99.0"].map((version) => ({ version, title: "t " + version, notes: [] }));
globalThis.__JRITER_DEVLOG__ = FIXTURE;
const { routes } = await import("../../ui/src/guest/routes/devlog.ts");

const ask = (since) => {
  const params = new URLSearchParams(since === undefined ? "" : { since });
  return routes["GET /api/devlog"]({ q: (n, f = "") => params.get(n) ?? f });
};
const versions = (r) => r.entries.map((e) => e.version);

test("no since: every entry, in order, and the count", () => {
  const r = ask();
  assert.deepEqual(versions(r), FIXTURE.map((e) => e.version));
  assert.equal(r.releases, FIXTURE.length);
});

test("since the top version: nothing", () => {
  assert.deepEqual(ask("4.10.0").entries, []);
});

test("since an older version: exactly the newer entries, order kept", () => {
  assert.deepEqual(versions(ask("4.2.1")), ["4.10.0", "4.9.0"]);
  assert.deepEqual(versions(ask("4.2")), ["4.10.0", "4.9.0", "4.2.1"]);
});

test("0.10.0 is newer than 0.9.0: numbers, not text", () => {
  assert.deepEqual(versions(ask("4.9.0")), ["4.10.0"]);
});

test("a since that cannot be read answers nothing", () => {
  assert.deepEqual(ask("x").entries, []);
  assert.deepEqual(ask("1.2.3.4.5").entries, []);
  assert.deepEqual(ask("1..2").entries, []);
});

test("random versions: the filter equals a plain numeric comparison", () => {
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const make = () => Array.from({ length: 1 + rnd(4) }, () => rnd(13));
  const gt = (a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] > b[i];
    return a.length > b.length;
  };
  for (let i = 0; i < 300; i++) {
    const all = Array.from({ length: 8 }, make).map((p) => ({ version: p.join("."), p }));
    globalThis.__JRITER_DEVLOG__ = all;
    const mark = make();
    const got = routes["GET /api/devlog"]({ q: () => mark.join(".") });
    assert.deepEqual(got.entries.map((e) => e.version), all.filter((e) => gt(e.p, mark)).map((e) => e.version));
  }
  globalThis.__JRITER_DEVLOG__ = FIXTURE;
});

test("wiring: module listed, route compiled, version and entries defined by the build", () => {
  const read = (p) => readFileSync(new URL("../../" + p, import.meta.url), "utf8");
  const backend = read("ui/src/guest/backend.ts");
  assert.match(backend, /MODULES = \[[^\]]*"devlog"/);
  assert.match(backend, /compile\(\[[^\]]*devlog\.routes/);
  assert.match(read("ui/vite.config.ts"), /__JRITER_DEVLOG__/);
});
