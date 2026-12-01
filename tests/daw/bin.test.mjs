// The Grave is called the Bin everywhere a person sees it, and it is a small icon by the version.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = join(fileURLToPath(import.meta.url), "..", "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("sidebar: the bin is an icon-only link in .meta, after the version", () => {
  const s = read("ui/src/shell/Sidebar.svelte");
  assert.ok(!/key: "grave"/.test(s), "grave is not in the places list");
  const m = s.match(/<a class="binlink"[^>]*>([\s\S]*?)<\/a>/);
  assert.ok(m, "binlink exists");
  assert.match(m[0], /href=\{href\.grave\(\)\}/);
  assert.match(m[0], /title="Bin"/);
  assert.match(m[1].trim(), /^<Icon [^>]*\/>$/, "no visible text");
  const meta = s.indexOf('<div class="meta">');
  assert.ok(meta > 0 && s.indexOf('class="version"', meta) > 0 && s.indexOf('class="binlink"') > s.indexOf('class="version"', meta));
});

test("router: #/bin, and #/grave still opens it", () => {
  const r = read("ui/src/lib/router.svelte.ts");
  assert.match(r, /grave: \(\) => "#\/bin"/);
  assert.match(r, /head === "bin"/);
  assert.match(r, /head === "grave"/);
});

test("the words say Bin", () => {
  assert.match(read("ui/src/views/Grave.svelte"), /<h1>Bin<\/h1>/);
  assert.match(read("ui/src/views/Grave.svelte"), /Empty the bin\?/);
  assert.match(read("ui/src/shell/Shell.svelte"), /title: "Bin"/);
  assert.ok(!/title: "Grave"/.test(read("ui/src/shell/Shell.svelte")));
  for (const f of ["server/src/main/java/dev/jriter/GraveController.java", "jriter/modules/grave.py", "ui/src/guest/routes/grave.ts"])
    assert.match(read(f), /not in the bin any more/, f);
  assert.match(read("server/src/main/java/dev/jriter/Blobs.java"), /empty the bin/);
});

test("the DAW never mentions the grave", () => {
  const files = readdirSync(join(root, "web/daw")).filter((f) => f.endsWith(".js")).map((f) => "web/daw/" + f).concat("web/daw.html");
  for (const f of files) assert.ok(!/\bgrave\b/i.test(read(f)), f);
});
