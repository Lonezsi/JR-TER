// Run: node --experimental-strip-types --test tests/lyrics/*.test.mjs   (Node 22+ reads the .ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { guessLang, sounds } from "../../ui/src/lib/lyrics/phon.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../ui/public/lexicon");
const read = (n) => fs.readFileSync(path.join(root, n + ".txt"), "utf8").split(/\r?\n/).filter(Boolean);
const lex = { hu: new Set(read("hu")), en: new Set(read("en")) };
const marks = (w, lang) => sounds(w, lang).map((s) => w.slice(s.at[0], s.at[1]));

test("English words ending in -gy/-ty/-ny are not read as Hungarian", () => {
  for (const w of ["party", "energy", "pretty", "empty", "twenty", "biology", "anyone", "canyon", "beauty"])
    assert.equal(guessLang(w, lex), "en", w);
});

test("Hungarian words with gy/ny/ty/ly stay Hungarian", () => {
  for (const w of ["nagy", "hegy", "vagy", "hogy", "hegyen", "anya", "lyuk", "gyöngy", "fény"])
    assert.equal(guessLang(w, lex), "hu", w);
});

test("without the lists, the common Hungarian words are still found", () => {
  for (const w of ["nagy", "hogy", "egy", "vagy"]) assert.equal(guessLang(w, null), "hu", w);
  assert.equal(guessLang("hegyen", null), "hu");
});

test("marks sit under the right letters around apostrophes", () => {
  assert.deepEqual(marks("y'know", "en"), ["ow"]);
  assert.deepEqual(marks("c'mon", "en"), ["o"]);
  assert.deepEqual(marks("rock'n'roll", "en"), ["o", "o"]);
  assert.deepEqual(marks("don't", "en"), ["o"]);
});

test("final y is a vowel in English and part of gy/ny in Hungarian", () => {
  assert.equal(marks("energy", "en").length, 3);
  assert.equal(marks("energy", "en").at(-1), "y");
  assert.deepEqual(marks("hegy", "hu"), ["e"]);
  assert.deepEqual(marks("fény", "hu"), ["é"]);
});
