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
