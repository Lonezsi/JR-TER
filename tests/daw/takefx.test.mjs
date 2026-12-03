// A vocal take's chain is rack.js units (takeChainOf), and old takes read as they sounded.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  UNITS, ADDABLE, VOCAL_ADDABLE, MAX_UNITS, newUnit, summary, buildUnit, takeChainOf, oldVocalEqBands,
} from "../../web/daw/rack.js";

const strip = (bands) => bands.map(({ id: _id, ...b }) => b);

test("an old take EQ becomes the bands that sound the same", () => {
  const [eq] = takeChainOf([{ type: "eq", on: true, lowcut: 80, low: 3, midFreq: 2500, mid: -2, midQ: 1, high: 0 }]);
  assert.equal(eq.id, "eq");
  assert.equal(eq.type, "eq");
  assert.deepEqual(strip(eq.bands), [
    { type: "highpass", freq: 80, gain: 0, q: 0.7, on: true },
    { type: "lowshelf", freq: 200, gain: 3, q: 0.7, on: true },
    { type: "peaking", freq: 2500, gain: -2, q: 1, on: true },
  ]);
  assert.equal(oldVocalEqBands({ lowcut: 20, low: 0, mid: 0, high: 0 }).length, 0, "a flat old EQ has no bands");
});

test("an old limiter keeps its numbers and gets the old 2 ms attack", () => {
  const [lim] = takeChainOf([{ type: "limiter", on: false, threshold: -10, ceiling: -2, release: 90 }]);
  assert.equal(lim.type, "limiter");
  assert.equal(lim.on, false);
  assert.ok(typeof lim.id === "string" && lim.id.length > 0);
  assert.deepEqual([lim.threshold, lim.ceiling, lim.release, lim.attack], [-10, -2, 90, 2]);
});

test("old autotune and sidechain get an id and keep their settings", () => {
  const [at, sc] = takeChainOf([
    { type: "autotune", on: true, key: 7, scale: "minor", speed: 40, amount: 80 },
    { type: "sidechain", on: true, dir: "voice", threshold: -20 }]);
  assert.ok(typeof at.id === "string" && at.id.length > 0);
  assert.deepEqual([at.key, at.scale, at.speed, at.amount], [7, "minor", 40, 80]);
  assert.equal(sc.dir, "voice");
  assert.equal(sc.threshold, -20);
  assert.equal(sc.low, 6, "missing knobs get their defaults");
});

test("two old EQs become one, unknown kinds go, at most 16 stay", () => {
  const two = takeChainOf([{ type: "eq", on: true, lowcut: 100 }, { type: "limiter", on: true },
    { type: "eq", on: true, lowcut: 20, high: 4 }, { type: "flanger", on: true }, null, "x"]);
  assert.deepEqual(two.map((u) => u.type), ["eq", "limiter"]);
  assert.deepEqual(two[0].bands.map((b) => b.type), ["highpass", "highshelf"]);
  const many = takeChainOf(Array.from({ length: 20 }, () => ({ type: "gain", on: true, db: 1 })));
  assert.equal(many.length, MAX_UNITS);
  assert.deepEqual(takeChainOf("nonsense"), []);
});

test("takeChainOf is idempotent and keeps new-shape chains as they are", () => {
  const once = takeChainOf([{ type: "eq", on: true, lowcut: 80, mid: 2, midFreq: 1000, midQ: 2 },
    { type: "autotune", on: true, key: "3", scale: "major" },
    { id: "r1", type: "reverb", on: true, size: 2.5, predelay: 10, tone: 6000, mix: 30 }]);
  assert.deepEqual(takeChainOf(once), once);
  assert.equal(once[1].key, 3, "a key that came as text is a number");
  assert.equal(once[2].id, "r1");
  assert.equal(once[2].size, 2.5);
});

test("the vocal-only kinds: picks, defaults, summary, offered only to takes", () => {
  for (const kind of ["autotune", "sidechain"]) {
    assert.equal(UNITS[kind].only, "vocals");
    assert.ok(!ADDABLE.includes(kind));
    assert.ok(VOCAL_ADDABLE.includes(kind));
    const u = newUnit(kind);
    for (const p of UNITS[kind].picks) assert.equal(u[p.key], p.value);
    for (const k of UNITS[kind].knobs) assert.equal(u[k.key], k.value);
    assert.ok(summary(u, {}).length > 0);
  }
  assert.equal(summary({ kind: "autotune", key: 9, scale: "minor" }, {}), "A minor");
  assert.equal(summary({ kind: "sidechain", dir: "voice" }, {}), "ducks the render");
  for (const kind of ADDABLE) assert.ok(VOCAL_ADDABLE.includes(kind));
});

test("autotune and sidechain build as a straight wire (rendered elsewhere)", () => {
  const ctx = { createGain: () => ({ gain: { value: 1 }, connect() {} }) };
  for (const kind of ["autotune", "sidechain"]) {
    const b = buildUnit(ctx, newUnit(kind), {});
    assert.equal(b.input, b.output);
    assert.equal(b.input.gain.value, 1);
  }
});

test("an old take converts to the same ids every time, so its render stays fresh", () => {
  const old = [{ type: "eq", on: true, lowcut: 80, high: 2 }, { type: "limiter", on: true }, { type: "eq", on: true, low: 3 }];
  const a = takeChainOf(old), b = takeChainOf(old);
  assert.deepEqual(a, b);
  const ids = a[0].bands.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length, "merged bands keep distinct ids");
});
