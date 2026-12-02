// mergeDevlog in tools/ship_ui.mjs: main's new devlog entries go on top of live's, as raw text.
import test from "node:test";
import assert from "node:assert/strict";
import { mergeDevlog } from "../../tools/ship_ui.mjs";

const entry = (v, title) => ` {\r\n  "version": "${v}",\r\n  "title": "${title}",\r\n  "notes": [\r\n   "a"\r\n  ]\r\n }`;
// Build the house style by hand: "[\r\n {...\r\n }, {\r\n  ...\r\n }\r\n]\r\n"
const house = (...entries) => "[\r\n" + entries.map((e, i) => (i ? e.replace(/^ \{/, "") : e)).join(", {") + "\r\n]\r\n";

test("main ahead by two: both spliced in byte for byte, escapes kept", () => {
  const e3 = entry("4.3.0", "Caf\\u00e9 and café");
  const main = house(e3, entry("4.2.0", "two"), entry("4.1.0", "one"));
  const live = house(entry("4.1.0", "one"), entry("4.0.0", "zero"));
  const out = mergeDevlog(live, main);
  assert.deepEqual(JSON.parse(out).map((e) => e.version), ["4.3.0", "4.2.0", "4.1.0", "4.0.0"]);
  assert.ok(out.includes("Caf\\u00e9 and café"));
  const cut = main.lastIndexOf("{", main.indexOf('"version": "4.1.0"'));
  assert.equal(out, main.slice(0, cut) + live.slice(live.indexOf("{")));
  assert.ok(!/[^\r]\n/.test(out), "CRLF everywhere");
});

test("same top: live unchanged", () => {
  const live = house(entry("4.1.0", "one"), entry("4.0.0", "zero"));
  const main = house(entry("4.1.0", "one"), entry("4.0.0", "zero"));
  assert.equal(mergeDevlog(live, main), live);
});

test("live top missing from main: refuses", () => {
  const live = house(entry("9.9.9", "x"));
  const main = house(entry("4.1.0", "one"));
  assert.throws(() => mergeDevlog(live, main), /not in main/);
});

test("the real devlog merges with itself", async () => {
  const fs = await import("node:fs");
  const text = fs.readFileSync(new URL("../../jriter/devlog.json", import.meta.url), "utf8");
  assert.equal(mergeDevlog(text, text), text);
});
