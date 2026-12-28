import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../../ui/src/views/settings/Account.svelte", import.meta.url), "utf8");

test("Account: the handle / owner / since line wraps instead of being truncated", () => {
  assert.match(src, /<div class="s(?![^"]*truncate)[^"]*">\s*\{person\.handle\}/);
});

test("Account: a long handle with no spaces still breaks", () => {
  assert.match(src, /\.who \.wrap\s*\{[^}]*overflow-wrap:\s*anywhere/);
});
