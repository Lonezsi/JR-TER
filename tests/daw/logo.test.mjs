// The two marks (JR!TER's and the DAW's) live three times: as files for the tab icon
// (ui/public/img/*-mark.svg), inline in ui/src/ui/Mark.svelte (themed by the app), and the
// rest alone in the sidebar wordmark. These checks keep them one drawing.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const REST = ['d="M8.5 2 L3.5 9.5 L8.5 15 L3.5 21"', 'd="M3.5 21c3.2.6 4.9 2.4 4.9 4.6 0 1.6-1 2.6-2.4 2.6"'];
const BANG = '<rect x="18.5" y="5" width="5" height="15" rx="2.5"/><circle cx="21" cy="25.5" r="2.8"/>';
const NOTES = '<rect x="16.5" y="6.5" width="10" height="4.5" rx="2.25"/><rect x="20" y="13.75" width="8" height="4.5" rx="2.25"/><rect x="16.5" y="21" width="7" height="4.5" rx="2.25"/>';

test("both mark files are 32 by 32 SVGs with a light and a dark look", () => {
  for (const f of ["ui/public/img/jriter-mark.svg", "ui/public/img/daw-mark.svg"]) {
    const s = read(f);
    assert.match(s, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 32 32"/, f);
    assert.match(s, /@media \(prefers-color-scheme: dark\)/, f);
  }
});

test("the rest is the same drawing in both marks, Mark.svelte and the sidebar", () => {
  for (const f of ["ui/public/img/jriter-mark.svg", "ui/public/img/daw-mark.svg", "ui/src/ui/Mark.svelte", "ui/src/shell/Sidebar.svelte"])
    for (const d of REST) assert.ok(read(f).includes(d), `${f} has ${d}`);
});

test("the bang and the notes match between the files and Mark.svelte", () => {
  const mark = read("ui/src/ui/Mark.svelte");
  assert.ok(read("ui/public/img/jriter-mark.svg").includes(BANG));
  assert.ok(read("ui/public/img/daw-mark.svg").includes(NOTES));
  assert.ok(mark.includes(BANG) && mark.includes(NOTES));
});

test("the app's tab icon is JR!TER's mark, and the DAW swaps in its own", () => {
  assert.match(read("ui/index.html"), /<link rel="icon" href="\/img\/jriter-mark.svg" type="image\/svg\+xml">/);
  const d = read("ui/src/views/daw/Daw.svelte");
  assert.match(d, /import Mark from "\$ui\/Mark.svelte"/);
  assert.match(d, /<Mark kind="daw"/);
  assert.ok(d.includes('"/img/daw-mark.svg"') && d.includes('"/img/jriter-mark.svg"'));
});
