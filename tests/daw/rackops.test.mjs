import { test } from "node:test";
import assert from "node:assert/strict";
import { noteName, stepFill, toggleStep, dragStep, nudgeStep, rackStep, newTrack, addDrumKit } from "../../web/daw/rackops.js";
import { emptySteps } from "../../web/daw/pattern.js";

test("toggleStep lights at the key and turns off again", () => {
  const t = { key: 36, steps: emptySteps() };
  assert.deepEqual(toggleStep(t, 3), { velocity: 100, pitch: 36 });
  assert.equal(toggleStep(t, 3), null);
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
test("rackStep follows the beat round the bar", () => {
  assert.equal(rackStep(0), 0);
  assert.equal(rackStep(0.25), 1);
  assert.equal(rackStep(3.99), 15);
  assert.equal(rackStep(4), 0);
  assert.equal(rackStep(9.5), 6);
});
test("newTrack and addDrumKit add at the end and say where", () => {
  const song = { tracks: [{ name: "x" }] };
  assert.equal(newTrack(song), 1);
  assert.equal(song.tracks[1].name, "Track 2");
  assert.equal(addDrumKit(song), 2);
  assert.deepEqual(song.tracks.slice(2).map((t) => t.name), ["Kick", "Snare", "Hat"]);
  const hat = song.tracks[4].steps;
  assert.equal(hat.filter(Boolean).length, 8);
  assert.equal(hat[2].velocity, 70);
  assert.equal(hat[0].velocity, 100);
  assert.deepEqual(song.tracks[3].steps.map((s, i) => s ? i : -1).filter((i) => i >= 0), [4, 12]);
});
