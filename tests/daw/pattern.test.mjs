import test from "node:test";
import assert from "node:assert/strict";
import { stepsToNotes, cleanSteps, swingNotes, allNotes, usePattern, addPattern, removePattern, removeTrackEverywhere, withPatterns } from "../../web/daw/pattern.js";

const note = (start, pitch = 36) => ({ pitch, start, length: 0.25, velocity: 100 });
const mk = () => ({
  bars: 2, swing: 0, pattern: 0, patterns: [{ name: "Pattern 1", tracks: [] }],
  tracks: [{ name: "K", instrument: "drums", key: 36, notes: [{ pitch: 60, start: 0, length: 1, velocity: 90 }, note(0.25), note(0.5)] }],
});

test("old steps become notes (for files before format 12): repeated over bars, no swing in them", () => {
  const s = cleanSteps([{ velocity: 100, pitch: 36 }, { velocity: 80, pitch: 38 }]);
  const n = stepsToNotes(s, 0, 2);
  assert.deepEqual(n.map((x) => x.start), [0, 0.25, 4, 4.25]);
  assert.deepEqual(n.map((x) => x.length), [0.25, 0.25, 0.25, 0.25]);
  assert.equal(n[1].velocity, 80);
});

test("swing delays only notes that start exactly on an odd sixteenth, by swing * 1/8 beat", () => {
  const notes = [note(0), note(0.25), note(0.5), note(0.75), note(0.3), note(4.25), note(1, 60)];
  const out = swingNotes(notes, 1);
  assert.deepEqual(out.map((n) => n.start), [0, 0.375, 0.5, 0.875, 0.3, 4.375, 1]);
  assert.deepEqual(swingNotes(notes, 0.4).map((n) => n.start)[1], 0.25 + 0.05);
  assert.deepEqual(swingNotes(notes, 0).map((n) => n.start), notes.map((n) => n.start));
  assert.equal(notes[1].start, 0.25, "the notes themselves are not changed");
});

test("allNotes plays the notes swung", () => {
  const song = mk();
  assert.deepEqual(allNotes(song.tracks[0], song).map((n) => n.start), [0, 0.25, 0.5]);
  song.swing = 0.5;
  assert.deepEqual(allNotes(song.tracks[0], song).map((n) => n.start), [0, 0.3125, 0.5]);
});

test("each pattern keeps its own notes", () => {
  const song = mk();
  addPattern(song, false);
  assert.equal(song.pattern, 1);
  assert.equal(song.tracks[0].notes.length, 0);
  song.tracks[0].notes.push(note(1.25));
  usePattern(song, 0);
  assert.equal(song.tracks[0].notes.length, 3);
  usePattern(song, 1);
  assert.equal(song.tracks[0].notes[0].start, 1.25);
});

test("duplicate copies, delete keeps at least one", () => {
  const song = mk();
  addPattern(song, true);
  assert.equal(song.patterns.length, 2);
  assert.equal(song.tracks[0].notes.length, 3);
  assert.equal(removePattern(song, 1), true);
  assert.equal(song.patterns.length, 1);
  assert.equal(removePattern(song, 0), false);
});

test("a track added later is empty in older patterns; removing a track clears it everywhere", () => {
  const song = mk();
  addPattern(song, false);
  song.tracks.push({ name: "H", instrument: "drums", key: 42, notes: [] });
  song.tracks[1].notes.push(note(0.5, 42));
  usePattern(song, 0);
  assert.equal(song.tracks[1].notes.length, 0);
  removeTrackEverywhere(song, 0);
  assert.equal(song.tracks.length, 1);
  assert.ok(withPatterns(song).every((p) => p.tracks.length <= 1));
});
