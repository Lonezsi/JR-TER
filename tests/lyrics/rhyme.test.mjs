// Run: node --experimental-strip-types --test tests/lyrics/*.test.mjs
import { test, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { sounds } from "../../ui/src/lib/lyrics/phon.ts";
import { analyse, exactRun, findRhymes, lexicon, loadLexicon, score, vowelRun } from "../../ui/src/lib/lyrics/rhyme.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../ui/public/lexicon");
before(async () => {
  globalThis.fetch = async (url) => {
    const f = path.join(root, String(url).split("/").pop());
    return fs.existsSync(f) ? new Response(fs.readFileSync(f, "utf8")) : new Response("", { status: 404 });
  };
  await loadLexicon();
});
const hu = (w) => sounds(w, "hu");
const en = (w) => sounds(w, "en");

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

test("e and é don't rhyme; English day/great go with é, bed with e", () => {
  assert.equal(vowelRun(hu("kert"), hu("kért")), 0);
  assert.equal(vowelRun(hu("kert"), hu("mert")), 1);
  assert.equal(vowelRun(hu("kép"), hu("szép")), 1);
  assert.equal(vowelRun(hu("szép"), en("great")), 1);
  assert.equal(vowelRun(hu("szem"), en("bed")), 1);
  assert.equal(vowelRun(hu("szép"), en("bed")), 0);
  assert.equal(score(hu("kert"), hu("kért")), 0);
});

test("vowelRun is symmetric and never pairs e with é (300 seeded pairs)", () => {
  let seed = 42;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const pick = () => { const lang = rnd(2) ? "hu" : "en"; const list = lexicon.words[lang]; const w = list[rnd(list.length)]; return sounds(w, lang); };
  const isE = (v) => v === "ɛ", isEacute = (v) => v === "eː" || v === "eɪ";
  for (let i = 0; i < 300; i++) {
    const a = pick(), b = pick();
    const run = vowelRun(a, b);
    assert.equal(run, vowelRun(b, a));
    for (let k = 0; k < run; k++) {
      const x = a[a.length - 1 - k], y = b[b.length - 1 - k];
      if (x.coda[0] === "j" || y.coda[0] === "j") continue; // e+j is read as eɪ
      assert.ok(!(isE(x.v) && isEacute(y.v)) && !(isEacute(x.v) && isE(y.v)));
    }
  }
});

test("findRhymes keeps e and é apart", () => {
  const kert = findRhymes(hu("kert"), { langs: ["hu"], n: 1 });
  assert.ok(kert.length > 0);
  assert.ok(kert.every((c) => sounds(c.word, c.lang).at(-1).v !== "eː"));
  const kep = findRhymes(hu("kép"), { langs: ["hu", "en"], n: 1 });
  assert.ok(kep.length > 0);
  assert.ok(kep.every((c) => vowelRun(hu("kép"), sounds(c.word, c.lang)) >= 1));
});
