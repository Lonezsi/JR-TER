// No browser test picks a port with Math.random: two workers running at once collide on it
// (4.66.1 fixed one copy and 8 others kept it). Start the jar and the browser with startJar and
// startBrowser from tests/daw/profile.mjs instead (or freePort for anything else).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startJar } from "./profile.mjs";

const HERE = fileURLToPath(import.meta.url);
const TESTS = path.resolve(path.dirname(HERE), "..");

function scripts(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "node_modules") out.push(...scripts(p)); }
    else if (e.name.endsWith(".mjs") && p !== HERE) out.push(p);
  }
  return out;
}

test("no tests/**/*.mjs picks a port with Math.random", () => {
  const found = [];
  for (const f of scripts(TESTS)) {
    fs.readFileSync(f, "utf8").split(/\r?\n/).forEach((line, i) => {
      if (/Math\.random/.test(line) && /port|dbg|debug/i.test(line)) found.push(path.relative(TESTS, f) + ":" + (i + 1));
    });
  }
  assert.deepEqual(found, [], "use startJar/startBrowser/freePort from tests/daw/profile.mjs");
});

test("startJar fails fast when the jar process exits", async () => {
  const t0 = Date.now();
  // node as "java": it rejects -jar and exits at once.
  await assert.rejects(startJar({ java: process.execPath, jar: "nope.jar", web: ".", root: ".", data: path.join(os.tmpdir(), "ports-test-none") }),
    /exited before it answered/);
  assert.ok(Date.now() - t0 < 5000, "took " + (Date.now() - t0) + " ms");
});
