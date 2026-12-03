import { test } from "node:test";
import assert from "node:assert/strict";
import { splitSymbol, joinSymbol, chordsToTrack, moveChord, addChordAfter, flatName } from "../../web/daw/chordops.js";

test("a symbol splits into parts and joins back", () => {
  for (const s of ["C7#9b13/E", "F#m7b5", "Bbmaj9/D", "Cmaj9", "Gsus4", "Am9"]) {
    assert.equal(joinSymbol(splitSymbol(s)), s, s);
  }
  assert.deepEqual(splitSymbol("C7#9b13/E"), { root: "C", base: "7", alts: ["#9", "b13"], bass: "E" });
  assert.equal(flatName("A#"), "Bb");
});

test("chordsToTrack: a new Chords track, or the selected one, and the song grows to fit", () => {
  const song = { bars: 1, tracks: [{ name: "Lead", notes: [], steps: [] }] };
  const notes = [{ pitch: 60, start: 0, length: 4, velocity: 90 }, { pitch: 64, start: 8, length: 4, velocity: 90 }];
  assert.equal(chordsToTrack(song, 0, notes, "new"), 1);
  assert.equal(song.tracks[1].name, "Chords");
  assert.equal(song.tracks[1].notes.length, 2);
  assert.equal(song.bars, 3);
  assert.equal(chordsToTrack(song, 0, notes, "selected"), 0);
  assert.equal(song.tracks[0].notes.length, 2);
  assert.equal(song.tracks.length, 2);
  const far = { bars: 1, tracks: [] };
  chordsToTrack(far, 0, [{ pitch: 60, start: 400, length: 4, velocity: 90 }], "new");
  assert.equal(far.bars, 64, "clamped to 64 bars");
});

test("moveChord stays inside the progression; addChordAfter copies deep", () => {
  const p = { chords: [{ symbol: "C" }, { symbol: "F" }, { symbol: "G" }] };
  assert.equal(moveChord(p, 0, -1), 0);
  assert.equal(moveChord(p, 2, 1), 2);
  assert.equal(moveChord(p, 0, 1), 1);
  assert.deepEqual(p.chords.map((c) => c.symbol), ["F", "C", "G"]);
  const at = addChordAfter(p, 1);
  assert.equal(at, 2);
  assert.equal(p.chords[2].symbol, "C");
  assert.notEqual(p.chords[2], p.chords[1]);
});
