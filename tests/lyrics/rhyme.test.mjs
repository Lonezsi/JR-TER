// Run: node --experimental-strip-types --import ./tests/lyrics/ts-resolve.mjs --test tests/lyrics/*.test.mjs
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { sounds } from "../../ui/src/lib/lyrics/phon.ts";
import { analyse, exactRun, findRhymes, loadLexicon, score, vowelRun } from "../../ui/src/lib/lyrics/rhyme.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../ui/public/lexicon");
before(async () => {
  globalThis.fetch = async (url) => {
    const f = path.join(root, String(url).split("/").pop());
    return fs.existsSync(f) ? new Response(fs.readFileSync(f, "utf8")) : new Response("", { status: 404 });
  };
  await loadLexicon();
});
const hu = (w) => sounds(w, "hu");

test("only the vowels decide: different consonants still rhyme", () => {
  assert.equal(vowelRun(hu("anya"), hu("kalap")), 2);
  assert.equal(vowelRun(hu("lány"), hu("madár")), 1);
  assert.ok(score(hu("anya"), hu("kalap")) >= 7, "two matching vowels make a rhyme");
  assert.equal(score(hu("kutya"), hu("kerek")), 0);
});

test("matching consonants only rank a rhyme higher", () => {
  assert.ok(score(hu("alma"), hu("halma")) > score(hu("alma"), hu("kapa")));
  assert.ok(score(hu("kapa"), hu("alma")) >= 7);
});

test("how many vowels must match is adjustable", () => {
  const target = hu("szerelem");
  const two = findRhymes(target, { langs: ["hu"], n: 2 });
  const three = findRhymes(target, { langs: ["hu"], n: 3 });
  assert.ok(two.length > three.length && three.length > 0);
  assert.ok(three.every((c) => c.depth >= 3));
  assert.ok(two.every((c) => c.depth >= 2));
  for (let i = 1; i < two.length; i++) assert.ok(two[i - 1].depth >= two[i].depth, "deepest first");
});

test("everything that rhymes is listed, not a capped few", () => {
  assert.ok(findRhymes(hu("ház"), { langs: ["hu"], n: 1 }).length > 500);
});

test("a target can be several words", () => {
  const target = [...hu("a"), ...hu("ház")];
  const got = findRhymes(target, { langs: ["hu"], n: 2 });
  assert.ok(got.length && got.every((c) => c.depth >= 2));
  assert.ok(got.some((c) => c.word === "falás" || c.word === "varázs" || c.word === "halász"));
});

test("line ends rhyme on their vowels", () => {
  const a = analyse("ez itt az anya\nmeg ott a kalap");
  const [l1, l2] = a.lines;
  assert.ok(l1.group != null && l1.group === l2.group, "anya and kalap rhyme");
});

test("an exact rhyme needs the same vowels and the same closing consonants", () => {
  assert.equal(exactRun(hu("szeretet"), hu("keretet")), 3);
  assert.ok(exactRun(hu("anya"), hu("kalap")) < 2, "the same vowel families are not an exact rhyme");
});
