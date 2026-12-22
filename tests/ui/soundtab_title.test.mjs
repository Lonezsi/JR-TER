import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("Sound tab: the truncated preset name carries a title with the full name", () => {
  const src = readFileSync(new URL("../../ui/src/views/song/SoundTab.svelte", import.meta.url), "utf8");
  assert.match(src, /<span class="name truncate" title=\{preset\.name\}>/);
});
