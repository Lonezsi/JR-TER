import { test } from "node:test";
import assert from "node:assert/strict";
import { noteName, stepFill, cellCount, cellsOf, toggleCell, gridNotes, clearGrid, pasteGrid, rotateNotes, dragStep, laneVelocity, nudgeStep, rackStep, newTrack, addDrumKit, rollViewOf } from "../../web/daw/rackops.js";

const note = (start, extra = {}) => ({ pitch: 36, start, length: 0.25, velocity: 100, ...extra });
const lit = (t, n) => cellsOf(t, n).map((c, i) => (c ? i : -1)).filter((i) => i >= 0);

test("cellsOf: empty, one step-shaped note, and the jumbled cases", () => {
  const roll = note(1, { length: 0.5 }); // a longer note
  const t = { key: 36, notes: [note(0), note(0.5), note(0.5, { pitch: 38 }), note(1.3), roll, note(2), note(99)] };
  const c = cellsOf(t, 16);
  assert.equal(c.length, 16);
  assert.equal(c[0].note, t.notes[0], "the cell holds the note itself");
  assert.equal(c[1], null);
  assert.deepEqual(c[2], { jumbled: 2 }, "two notes in one cell");
  assert.deepEqual(c[5], { jumbled: 1 }, "starts off the grid (1.3 is in the sixth sixteenth)");
  assert.deepEqual(c[4], { jumbled: 1 }, "another length");
  assert.equal(c[8].note.start, 2);
  assert.equal(c.filter(Boolean).length, 5, "a note past the end is ignored");
});
test("cellsOf: a pattern of 2 bars has 32 cells; the second bar's notes land there", () => {
  assert.equal(cellCount({ bars: 2 }), 32);
  assert.equal(cellCount({}), 16);
  const t = { key: 36, notes: [note(4), note(7.75)] };
  assert.deepEqual(lit(t, 32), [16, 31]);
});
test("toggleCell lights at the key and turns off again; a jumbled cell is left alone", () => {
  const t = { key: 38, notes: [note(1, { length: 1 })] };
  const on = toggleCell(t, 3, 16);
  assert.deepEqual(on, { pitch: 38, start: 0.75, length: 0.25, velocity: 100 });
  assert.equal(t.notes.length, 2);
  assert.equal(toggleCell(t, 3, 16), null);
  assert.equal(t.notes.length, 1);
  assert.equal(toggleCell(t, 4, 16), "jumbled");
  assert.deepEqual(t.notes, [note(1, { length: 1 })]);
});
test("gridNotes, clearGrid and pasteGrid only touch step-shaped notes", () => {
  const odd = note(0.5, { length: 1 });
  const t = { key: 36, notes: [note(0), note(0.25), odd, note(5)] }; // 5 is past one bar
  const copied = gridNotes(t, 16);
  assert.deepEqual(copied.map((n) => n.start), [0, 0.25]);
  assert.notEqual(copied[0], t.notes[0], "copies");
  assert.equal(clearGrid(t, 16), 2);
  assert.deepEqual(t.notes, [odd, note(5)]);
  pasteGrid(t, [note(0.5), note(1)], 16); // 0.5 is under the jumbled cell
  assert.deepEqual(t.notes.map((n) => n.start), [0.5, 5, 1]);
});
test("rotateNotes shifts a sixteenth round the pattern", () => {
  const t = { notes: [note(0), note(3.75), note(0.5, { length: 1 })] };
  rotateNotes(t, 1, 16);
  assert.deepEqual(t.notes.map((n) => n.start), [0.25, 0, 0.75]);
  rotateNotes(t, -2, 16);
  assert.deepEqual(t.notes.map((n) => n.start), [3.75, 3.5, 0.25]);
});
test("dragStep clamps; velocity 0.8 per px, pitch 1 per 8 px", () => {
  assert.equal(dragStep("velocity", 100, 10), 108);
  assert.equal(dragStep("velocity", 100, 100), 127);
  assert.equal(dragStep("velocity", 10, -100), 1);
  assert.equal(dragStep("pitch", 60, 16), 62);
  assert.equal(dragStep("pitch", 2, -800), 0);
});
test("nudgeStep: velocity by 8, pitch by 1, clamped; off step ignored", () => {
  const s = { velocity: 125, pitch: 127 };
  nudgeStep(s, "velocity", 1); assert.equal(s.velocity, 127);
  nudgeStep(s, "pitch", 1); assert.equal(s.pitch, 127);
  nudgeStep(s, "pitch", -1); assert.equal(s.pitch, 126);
  nudgeStep(s, "velocity", -1); assert.equal(s.velocity, 119);
  nudgeStep(null, "velocity", 1);
});
test("stepFill and noteName", () => {
  assert.equal(stepFill(null, "velocity"), 0);
  assert.equal(stepFill({ velocity: 127, pitch: 60 }, "velocity"), 1);
  assert.equal(stepFill({ velocity: 1, pitch: 24 }, "pitch"), 0);
  assert.equal(stepFill({ velocity: 1, pitch: 200 }, "pitch"), 1);
  assert.equal(noteName(60), "C4");
  assert.equal(noteName(61), "C#4");
});
test("rackStep follows the beat round the bar, or round a longer pattern", () => {
  assert.equal(rackStep(0), 0);
  assert.equal(rackStep(0.25), 1);
  assert.equal(rackStep(3.99), 15);
  assert.equal(rackStep(4), 0);
  assert.equal(rackStep(9.5), 6);
  assert.equal(rackStep(4, 32), 16);
  assert.equal(rackStep(9.5, 32), 6);
});
test("newTrack and addDrumKit add at the end and say where; the beat fills every bar", () => {
  const song = { bars: 2, tracks: [{ name: "x" }] };
  assert.equal(newTrack(song), 1);
  assert.equal(song.tracks[1].name, "Track 2");
  assert.equal("steps" in song.tracks[1], false);
  assert.equal(addDrumKit(song), 2);
  assert.deepEqual(song.tracks.slice(2).map((t) => t.name), ["Kick", "Snare", "Hat"]);
  const hat = song.tracks[4];
  assert.equal(hat.notes.length, 16);
  assert.equal(hat.notes[1].velocity, 70);
  assert.equal(hat.notes[0].velocity, 100);
  assert.deepEqual(lit(song.tracks[3], 32), [4, 12, 20, 28]);
  assert.deepEqual(lit(song.tracks[2], 32), [0, 4, 8, 12, 16, 20, 24, 28]);
});

test("rollViewOf: the track's own choice wins, else drums and one-shots show the grid", () => {
  assert.equal(rollViewOf({ instrument: "drums" }), "drums");
  assert.equal(rollViewOf({ instrument: "sampler", sample: { oneshot: true } }), "drums");
  assert.equal(rollViewOf({ instrument: "sampler", sample: { oneshot: false } }), "piano");
  assert.equal(rollViewOf({ instrument: "piano" }), "piano");
  assert.equal(rollViewOf({ instrument: "drums", roll: "piano" }), "piano");
  assert.equal(rollViewOf({ instrument: "bass", roll: "drums" }), "drums");
  assert.equal(rollViewOf({ instrument: "drums", roll: "junk" }), "drums");
  assert.equal(rollViewOf(undefined), "piano");
});

test("laneVelocity: bottom is 1, top is 127, clamped", () => {
  assert.equal(laneVelocity(40, 40), 1);
  assert.equal(laneVelocity(0, 40), 127);
  assert.equal(laneVelocity(20, 40), 64);
  assert.equal(laneVelocity(-9, 40), 127);
  assert.equal(laneVelocity(99, 40), 1);
  assert.equal(laneVelocity(5, 0), 1);
});
