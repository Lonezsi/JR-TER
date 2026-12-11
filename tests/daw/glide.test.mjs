// Glidy notes (web/daw/glide.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanGlide, glideAt, glideFrom, withSlides, bendCents, GLIDE_DEFAULT } from "../../web/daw/glide.js";
import { textToSong, songToText } from "../../web/daw/midi.js";

const n = (pitch, start, length = 1, glide) => ({ pitch, start, length, velocity: 90, ...(glide ? { glide } : {}) });

test("the curve starts at the old pitch, ends at the new one, and a straight one is straight", () => {
  assert.ok(Math.abs(glideAt(GLIDE_DEFAULT, 0)) < 1e-6);
  assert.ok(Math.abs(glideAt(GLIDE_DEFAULT, 1) - 1) < 1e-6);
  assert.ok(Math.abs(glideAt([1 / 3, 1 / 3, 2 / 3, 2 / 3], 0.4) - 0.4) < 1e-4);
  assert.ok(glideAt(GLIDE_DEFAULT, 0.3) > 0.7, "the default gets most of the way early");
  assert.deepEqual(cleanGlide([2, 5, -1, 0.5]), [1, 2, 0, 0.5]);
  assert.equal(cleanGlide("x"), null);
});

test("a glidy note slides from the latest note before it, nearest in pitch", () => {
  const chord = [n(60, 0), n(64, 0), n(67, 0)], g = n(65, 1, 1, GLIDE_DEFAULT);
  assert.equal(glideFrom([...chord, g], g), 64);
  assert.equal(glideFrom([g], g), null, "nothing before it: no slide");
  const played = withSlides([n(60, 0), g]);
  assert.equal(played[1].slide, -5);
  assert.equal(played[0].slide, undefined);
  const c = bendCents(-5, GLIDE_DEFAULT, 5);
  assert.equal(Math.round(c[0]), -500); assert.ok(Math.abs(c[4]) < 1e-6);
});

test("a song keeps its glidy notes, and a normal note stays normal", () => {
  const j = JSON.parse(songToText({ bpm: 120, bars: 1, tracks: [] }));
  j.tracks = [{ name: "Lead", instrument: "pluck" }];
  j.patterns = [{ name: "Pattern 1", tracks: [{ notes: [n(60, 0), n(67, 1, 1, [0.2, 0.5, 0.4, 1])] }] }];
  const back = textToSong(songToText(textToSong(JSON.stringify(j)))).tracks[0].notes;
  assert.deepEqual(back[1].glide, [0.2, 0.5, 0.4, 1]);
  assert.equal(back[0].glide, undefined);
});
