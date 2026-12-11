// Undo and redo for the app's #/daw (web/daw/history.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory } from "../../web/daw/history.js";

test("each edit is one step back, and redo goes forward again", () => {
  const h = createHistory();
  h.reset("a");
  h.record("b", 1000); h.record("c", 2000);
  assert.equal(h.undo("c"), "b");
  assert.equal(h.undo("b"), "a");
  assert.equal(h.undo("a"), null);
  assert.equal(h.redo("a"), "b");
  assert.equal(h.redo("b"), "c");
  assert.equal(h.redo("c"), null);
});

test("edits close together (a drag, typing) are one step", () => {
  const h = createHistory({ mergeMs: 500 });
  h.reset("a");
  h.record("b", 1000); h.record("c", 1100); h.record("d", 1300);
  assert.equal(h.undo("d"), "a");
  assert.equal(h.canUndo, false);
});

test("a new edit after an undo drops the redo", () => {
  const h = createHistory();
  h.reset("a");
  h.record("b", 1000);
  assert.equal(h.undo("b"), "a");
  assert.ok(h.canRedo);
  h.record("x", 5000);
  assert.equal(h.canRedo, false);
  assert.equal(h.undo("x"), "a");
});

test("the same text is no edit, and the stack keeps only the last steps", () => {
  const h = createHistory({ limit: 3, mergeMs: 0 });
  h.reset("0");
  assert.equal(h.record("0", 1), false);
  for (let i = 1; i <= 5; i++) h.record(String(i), i * 10);
  assert.equal(h.undo("5"), "4");
  assert.equal(h.undo("4"), "3");
  assert.equal(h.undo("3"), "2");
  assert.equal(h.undo("2"), null);
});

test("reset forgets both ways", () => {
  const h = createHistory();
  h.reset("a"); h.record("b", 1000); h.undo("b");
  h.reset("z");
  assert.equal(h.canUndo, false);
  assert.equal(h.canRedo, false);
});

test("the History list: steps with times, a jump of several, and what each step changed", async () => {
  const { createHistory, describeChange } = await import("../../web/daw/history.js");
  const song = (bpm, notes) => JSON.stringify({ bpm, tracks: [{ notes: Array.from({ length: notes }, (_, i) => ({ pitch: 60, start: i })) }] });
  const h = createHistory({ mergeMs: 0 });
  h.reset(song(120, 0));
  h.record(song(120, 2), 1000); h.record(song(128, 2), 2000); h.record(song(128, 1), 3000);
  const { past, future } = h.steps();
  assert.equal(past.length, 3); assert.equal(future.length, 0);
  assert.deepEqual(past.map((e) => e.at), [1000, 2000, 3000]);
  assert.equal(describeChange(past[0].text, past[1].text), "2 notes added");
  assert.equal(describeChange(past[1].text, past[2].text), "Tempo 120 → 128");
  assert.equal(describeChange(past[2].text, song(128, 1)), "1 note deleted");
  assert.equal(h.go(song(128, 1), -2), song(120, 2));
  assert.equal(h.steps().future.length, 2);
  assert.equal(h.go(song(120, 2), 2), song(128, 1));
});

test("hold: a held edit is one step however long it takes, and none if it ends where it began", () => {
  const h = createHistory({ mergeMs: 500 });
  h.reset("a");
  h.hold(true);
  h.record("b", 0); h.record("c", 5000); h.record("d", 9000);
  h.hold(false);
  assert.equal(h.undo("d"), "a");
  assert.equal(h.canUndo, false);
  h.reset("a");
  h.hold(true);
  h.record("b", 0); h.record("a", 3000); // a cancelled chop
  h.hold(false);
  assert.equal(h.canUndo, false);
});
