import { test } from "node:test";
import assert from "node:assert/strict";
import { spanOf, transpose, nudge, duplicateOffset, duplicate, placeAt, quantize, inBox, stretchEnds, stretchStarts, noteName } from "../../web/daw/rollops.js";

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

test("slice cuts the notes a time runs across, and leaves the rest", async () => {
  const { sliceAt } = await import("../../web/daw/rollops.js");
  const a = [n(60, 0, 2), n(62, 1, 0.5), n(64, 1.5, 1)];
  const made = sliceAt(a, 1.5);
  assert.deepEqual(a.map((x) => [x.start, x.length]), [[0, 1.5], [1, 0.5], [1.5, 1]]);
  assert.deepEqual(made.map((x) => [x.pitch, x.start, x.length]), [[60, 1.5, 0.5]]);
});

test("chop: patterns, gaps, levels, speed and absolute against relative", async () => {
  const { parseChop, chopNotes, CHOP_PATTERNS } = await import("../../web/daw/rollops.js");
  for (const p of CHOP_PATTERNS) assert.ok(parseChop(p.text).steps, p.id);
  assert.ok(parseChop("1/16 hello").error);
  assert.ok(parseChop("-1/8").error);
  const sixteenth = parseChop("1/16").steps;
  assert.equal(chopNotes([n(60, 0, 1)], sixteenth).length, 4);                     // a beat in sixteenths
  assert.equal(chopNotes([n(60, 0, 1)], sixteenth, { speed: 2 }).length, 2);        // slowed down: eighths
  const dotted = parseChop("1/8.").steps[0].len, trip = parseChop("1/8t").steps[0].len;
  assert.equal(dotted, 0.75); assert.ok(Math.abs(trip - 1 / 3) < 1e-9);
  const gate = chopNotes([n(60, 0, 1)], parseChop("1/16 -1/16").steps);
  assert.deepEqual(gate.map((x) => x.start), [0, 0.5]);
  const lv = parseChop("1/16:50^12").steps;
  const none = chopNotes([{ ...n(60, 0, 0.25), velocity: 100 }], lv, { level: 0 })[0];
  const full = chopNotes([{ ...n(60, 0, 0.25), velocity: 100 }], lv, { level: 1 })[0];
  assert.deepEqual([none.velocity, none.pitch, full.velocity, full.pitch], [100, 60, 50, 72]);
  // a note starting off the grid: relative starts its pattern there, absolute keeps to the grid
  const off = [n(60, 0.1, 0.5)], eighth = parseChop("1/8").steps;
  assert.deepEqual(chopNotes(off, eighth).map((x) => +x.start.toFixed(3)), [0.1, 0.6].filter((b) => b < 0.6));
  assert.deepEqual(chopNotes(off, eighth, { absolute: true }).map((x) => +x.start.toFixed(3)), [0.1, 0.5]);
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

import { rowKind, inRange } from "../../web/daw/rollops.js";
test("rows light by the piano keys, or by a scale with its root", () => {
  assert.equal(rowKind(61, { type: "keys" }), "black");
  assert.equal(rowKind(60, null), "white");
  const a = { type: "minor", root: 9 }; // A minor
  assert.equal(rowKind(69, a), "root");
  assert.equal(rowKind(60, a), "in");   // C
  assert.equal(rowKind(61, a), "out");  // C#
});
test("a ruler range picks every note it touches, at any pitch", () => {
  const ns = [{ pitch: 40, start: 0, length: 1 }, { pitch: 90, start: 3, length: 1 }, { pitch: 60, start: 5, length: 1 }];
  assert.deepEqual(inRange(ns, 4, 0.5).map((n) => n.pitch), [40, 90]);
});
