// keyplay.js: the computer keyboard as a piano in #/daw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pitchOf, octaveName, nextOctave, nextVelocity, stepOf, recordedNote, ROWS, LABELS } from "../../web/daw/keyplay.js";

test("two rows of physical keys, the upper an octave above the lower", () => {
  assert.equal(pitchOf("KeyZ"), 48);
  assert.equal(pitchOf("KeyS"), 49);
  assert.equal(pitchOf("KeyM"), 59);
  assert.equal(pitchOf("KeyQ"), 60);
  assert.equal(pitchOf("Digit2"), 61);
  assert.equal(pitchOf("KeyP"), 76);
  assert.equal(pitchOf("KeyA"), null);
  assert.equal(pitchOf("KeyZ", 1), 60);
  assert.equal(pitchOf("KeyZ", -1), 36);
  assert.equal(ROWS[0].filter((k) => k.black).length, 5);
  assert.equal(LABELS.KeyZ, "Z"); assert.equal(LABELS.Digit2, "2"); assert.equal(LABELS.Period, ".");
});

test("octave and velocity stay in range", () => {
  assert.equal(octaveName(0), "C3");
  assert.equal(octaveName(1), "C4");
  assert.equal(nextOctave(3, 1), 3);
  assert.equal(nextOctave(-3, -1), -3);
  assert.equal(nextOctave(0, 1), 1);
  assert.equal(nextVelocity(100, 1), 110);
  assert.equal(nextVelocity(120, 1), 127);
  assert.equal(nextVelocity(127, 1), 127);
  assert.equal(nextVelocity(127, -1), 120);
  assert.equal(nextVelocity(10, -1), 10);
});

test("recorded notes snap to the grid and stay in the pattern", () => {
  assert.equal(stepOf("1/2"), 0.5);
  assert.equal(stepOf("auto"), 0.25);
  assert.equal(stepOf("none"), 0.25);
  assert.deepEqual(recordedNote(1.1, 1.9, 0.25, 8, 60, 100), { pitch: 60, start: 1, length: 0.75, velocity: 100 });
  // a tap is one step long
  assert.equal(recordedNote(2, 2.01, 0.25, 8, 60, 100).length, 0.25);
  // held over the loop's end: start near the end, the length clipped to the pattern
  const w = recordedNote(7.6, 0.4, 0.25, 8, 60, 100);
  assert.equal(w.start, 7.5); assert.equal(w.length, 0.5);
  // a start that rounds up to the pattern's end wraps to its beginning
  assert.equal(recordedNote(7.95, 8.2, 0.25, 8, 60, 100).start, 0);
});
