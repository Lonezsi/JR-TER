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

test("the Mixer is in #/daw: the app's own FxChain on fxops.js, on the one project", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Mixer from "\.\/Mixer\.svelte"/);
  assert.match(d, /view === "mixer"\}\s*<Mixer \{project\} \/>/);
  const m = read("ui/src/views/daw/Mixer.svelte");
  assert.match(m, /import FxChain from "\$lib\/fx\/FxChain\.svelte"/);
  assert.match(m, /import \{ chainData, chainOps \} from "..\/..\/..\/..\/web\/daw\/fxops\.js"/);
  assert.match(m, /from "..\/..\/..\/..\/web\/daw\/mixer\.js"/);
  assert.match(m, /project\.levels/, "meters come from the project's levels");
  assert.match(m, /project\.change\(/, "edits go through the project (saved, synced to the sound)");
  assert.ok(!/innerHTML/.test(m), "no string-built DOM");
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /this\.levels = this\.tp\.mix \? this\.tp\.mix\.levels\(\) : null/);
});

test("the Mixer keeps mixerview.js's routing rule: never itself, never a track, never a loop", () => {
  const m = read("ui/src/views/daw/Mixer.svelte");
  const v = read("web/daw/mixerview.js");
  const rule = (s) => /function canFeed\([^)]*\)[^{]*\{([\s\S]*?)\n  \}/.exec(s)[1].replace(/\s+/g, " ").trim();
  assert.equal(rule(m), rule(v));
});

test("the Layout lives in #/daw: Layout.svelte on playlist.js, shown for the song view", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Layout from "\.\/Layout\.svelte"/);
  assert.match(d, /view === "song"[\s\S]*<Layout \{project\}/);
  const l = read("ui/src/views/daw/Layout.svelte");
  for (const f of ["addClip", "moveClip", "resizeClip", "trimClipStart", "removeClip", "setLoop", "moveLoop", "cleanLoop"]) assert.ok(l.includes(f + "("), f);
  assert.match(l, /project\.head/, "the playhead follows the project");
  assert.match(l, /project\.removing\("Clip deleted\."/, "a deleted clip comes back with Undo");
  const p = read("ui/src/views/daw/project.svelte.ts");
  assert.match(p, /this\.head = this\.tp\.songBeat\(\)/);
});

test("every name the Layout takes from web/daw is exported by the .js and typed in its .d.ts", () => {
  const l = read("ui/src/views/daw/Layout.svelte");
  const imports = [...l.matchAll(/import \{([^}]+)\} from "\.\.\/\.\.\/\.\.\/\.\.\/web\/daw\/(\w+)\.js"/g)];
  assert.ok(imports.length >= 4);
  for (const [, names, mod] of imports) {
    const js = read(`web/daw/${mod}.js`), dts = read(`web/daw/${mod}.d.ts`);
    for (const raw of names.split(",").map((s) => s.trim()).filter(Boolean)) {
      if (raw.startsWith("type ")) { assert.ok(dts.includes(`interface ${raw.slice(5)} `), `${mod}.d.ts has ${raw}`); continue; }
      const n = raw.split(" as ")[0].trim();
      const exported = (text) => text.includes(`export const ${n} `) || text.includes(`export const ${n}:`) || text.includes(`export function ${n}(`);
      assert.ok(exported(js), `${mod}.js exports ${n}`);
      assert.ok(exported(dts), `${mod}.d.ts types ${n}`);
    }
  }
});

test("the Roll is in #/daw: the app's own controls on rolledit.js, edits through the project", () => {
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Roll from "\.\/Roll\.svelte"/);
  assert.match(d, /view === "roll"\}\s*<Roll \{project\} \/>/);
  const r = read("ui/src/views/daw/Roll.svelte");
  for (const m of ["rolledit.js", "rollops.js", "snap.js", "gestures.js"]) assert.ok(r.includes(`web/daw/${m}`), "uses " + m);
  assert.match(r, /project\.change\(/, "edits go through the project (saved, synced to the sound)");
  assert.match(r, /project\.undoToast\(/);
  assert.ok(!/innerHTML/.test(r), "no string-built DOM");
  assert.ok(!/<select/.test(r), "the app's Dropdown, not a native select");
  const e = read("web/daw/rolledit.js");
  assert.ok(!/document\.|getElementById|innerHTML/.test(e), "rolledit.js has no screen in it");
});

test("the Roll keeps daw.html's highlight and snap storage keys", () => {
  const r = read("ui/src/views/daw/Roll.svelte");
  assert.ok(r.includes('"jriter-daw-highlight"'));
  assert.ok(read("web/daw/daw.js").includes('"jriter-daw-highlight"'));
  assert.match(r, /saveSnap\(localStorage, \{ roll:/);
});
