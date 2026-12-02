import { test } from "node:test";
import assert from "node:assert/strict";
import { spanOf, transpose, nudge, duplicateOffset, duplicate, placeAt, quantize, inBox, paintStarts, stretchEnds, stretchStarts, noteName } from "../../web/daw/rollops.js";

const n = (pitch, start, length = 1, velocity = 90) => ({ pitch, start, length, velocity });

test("span covers every note", () => {
  assert.deepEqual(spanOf([n(60, 1, 2), n(62, 0.5, 0.5)]), { from: 0.5, to: 3 });
  assert.equal(spanOf([]), null);
});

test("transpose moves the group and keeps it inside 0..127", () => {
  const a = [n(60, 0), n(125, 0)];
  assert.equal(transpose(a, 12), 2);
  assert.deepEqual(a.map((x) => x.pitch), [62, 127]);
  assert.equal(transpose(a, -100), -62);
  assert.equal(a[0].pitch, 0);
});

test("nudge never moves a note before the start", () => {
  const a = [n(60, 0.5), n(60, 2)];
  assert.equal(nudge(a, -1), -0.5);
  assert.deepEqual(a.map((x) => x.start), [0, 1.5]);
});

test("duplicate goes the selection's length, rounded up FL style", () => {
  assert.equal(duplicateOffset([n(60, 0, 0.5)]), 1);              // a short note: the next beat
  assert.equal(duplicateOffset([n(60, 0, 1), n(60, 1, 1)]), 2);   // two beats
  assert.equal(duplicateOffset([n(60, 0, 3), n(60, 3, 2)]), 8);   // more than a bar: whole bars
  assert.equal(duplicateOffset([n(60, 4.5, 0.5)]), 1);            // measured from its own beat
  const c = duplicate([n(60, 1, 1)]);
  assert.deepEqual(c, [n(60, 2, 1)]);
});

test("placeAt moves copies so the first starts there", () => {
  assert.deepEqual(placeAt([n(60, 3), n(62, 4)], 8).map((x) => x.start), [8, 9]);
});

test("quantize snaps starts, keeps lengths", () => {
  const a = [n(60, 0.12, 0.3), n(60, 1)];
  assert.equal(quantize(a, 0.25), 1);
  assert.deepEqual(a, [n(60, 0, 0.3), n(60, 1)]);
  assert.equal(quantize(a, 0), 0);
});

test("a box catches what it touches, in any direction", () => {
  const a = [n(60, 0, 1), n(64, 2, 1), n(70, 0, 4)];
  assert.deepEqual(inBox(a, { b0: 2.5, b1: 0.5, p0: 65, p1: 59 }), [a[0], a[1]]);
});

test("paint lays notes along the drag", () => {
  assert.deepEqual(paintStarts(0, 1, 0.25), [0, 0.25, 0.5, 0.75, 1]);
  assert.deepEqual(paintStarts(2, 1, 0.25), [2]);
});

test("stretching a group keeps every note long enough", () => {
  const a = [n(60, 0, 1), n(60, 2, 0.25)];
  assert.equal(stretchEnds(a, -1, 0.125), -0.125);
  assert.deepEqual(a.map((x) => x.length), [0.875, 0.125]);
  const b = [n(60, 1, 1), n(60, 2, 2)];
  assert.equal(stretchStarts(b, -2, 0.25), -1);
  assert.deepEqual(b.map((x) => [x.start, x.length]), [[0, 2], [1, 3]]);
});

test("note names put middle C at C4", () => {
  assert.equal(noteName(60), "C4");
  assert.equal(noteName(61), "C#4");
  assert.equal(noteName(0), "C-1");
});
