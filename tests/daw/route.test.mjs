// The DAW is moving into the app as #/daw (task: DAW in Svelte). These hold the wiring:
// the route, the screen, Space, and that it plays through the one engine daw.html uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = join(fileURLToPath(import.meta.url), "..", "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("router: #/daw and #/daw/ID, ids only", () => {
  const r = read("ui/src/lib/router.svelte.ts");
  assert.match(r, /"daw"/);
  assert.match(r, /head === "daw"/);
  assert.match(r, /id\(a\) && !b \? route\("daw", \{ id: a \}\)/);
  assert.match(r, /daw: \(id\?: number \| string\) =>/);
});

test("shell: the screen is mapped and Space plays the DAW there", () => {
  const s = read("ui/src/shell/Shell.svelte");
  assert.match(s, /import Daw from "..\/views\/daw\/Daw.svelte"/);
  assert.match(s, /daw: Daw/);
  assert.match(s, /route\.view === "daw"\) emit\("daw:toggle"\)/);
});

test("one engine: #/daw and daw.html both play through transport.js and keep the project with project.js", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/transport.js"/);
  assert.match(p, /from "..\/..\/..\/..\/web\/daw\/project.js"/);
  const d = read("web/daw/daw.js");
  assert.match(d, /from "\.\/transport\.js"/);
  assert.match(d, /from "\.\/project\.js"/);
  assert.ok(!/function tick\(\)/.test(d), "the clock lives only in transport.js");
});

test("the views keep daw.html's order and names", () => {
  const p = read("ui/src/views/daw/project.svelte.ts");
  const ours = [...p.matchAll(/value: "(\w+)", label: "([^"]+)"/g)].map((m) => m[1] + ":" + m[2]);
  const d = read("web/daw/daw.js");
  const order = /const VIEWS = \[([^\]]+)\]/.exec(d)[1].match(/\w+/g);
  const labels = Object.fromEntries([...d.matchAll(/(\w+): \["[\w-]+", "([^"]+)"\]/g)].map((m) => [m[1], m[2]]));
  assert.deepEqual(ours, order.map((v) => v + ":" + labels[v]));
});
