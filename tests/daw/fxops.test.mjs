// The DAW's side of the effects chain: a strip's effects in and out of FxChain's shape.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chainData, chainOps } from "../../web/daw/fxops.js";
import { cleanFx } from "../../web/daw/mixer.js";

function strip(list) {
  const s = { fx: cleanFx(list), toasts: [], shapes: 0 };
  s.ops = chainOps({ list: () => s.fx, change: (fn, how) => { fn(); if (how === "shape") s.shapes++; }, toast: (t) => s.toasts.push(t) });
  return s;
}

test("the chain sees units by kind, without plugins, with the EQ's bands beside", () => {
  const d = chainData(cleanFx([{ type: "wam", url: "/p" }, { type: "eq", bands: [{ freq: 200 }] }, { type: "comp", id: "c" }]));
  assert.deepEqual(d.rack.map((u) => [u.id, u.kind]), [["eq", "eq"], ["c", "comp"]]);
  assert.equal(d.bands.length, 1);
  assert.equal(d.rack[0].type, undefined);
});

test("adding, one EQ, moving round the plugins, removing", () => {
  const s = strip([{ type: "wam", url: "/p" }, { type: "comp", id: "c" }]);
  const e = s.ops.addUnit("eq");
  assert.equal(e, "eq");
  assert.equal(s.ops.addUnit("eq"), null);
  assert.match(s.toasts[0], /already/);
  s.ops.moveUnitTo("eq", 0);
  assert.deepEqual(s.fx.map((f) => f.type), ["wam", "eq", "comp"], "the plugin stays first");
  s.ops.moveUnit("eq", 1);
  assert.deepEqual(s.fx.map((f) => f.type), ["wam", "comp", "eq"]);
  s.ops.removeUnit("c");
  assert.deepEqual(s.fx.map((f) => f.type), ["wam", "eq"]);
});

test("knobs, presets and the EQ's bands write back to the strip", () => {
  const s = strip([{ type: "eq", bands: [] }, { type: "delay", id: "d", on: false }]);
  s.ops.setUnit("d", "time", 300);
  assert.equal(s.fx[1].time, 300);
  assert.equal(s.fx[1].on, true);
  s.ops.setUnit("d", "nonsense", 1);
  assert.equal(s.fx[1].nonsense, undefined);
  s.ops.applyToUnit("d", { mix: 40 });
  assert.equal(s.fx[1].mix, 40);
  s.ops.edit((d) => { d.bands.push({ id: "x", type: "peaking", freq: 500, gain: 3, q: 1, on: true }); });
  assert.equal(s.fx[0].bands.length, 1);
  s.ops.applyToUnit("eq", { bands: [{ type: "lowshelf", freq: 80, gain: 2, q: 0.7, on: true }] });
  assert.equal(s.fx[0].bands[0].freq, 80);
  s.ops.editUnit("d", (u) => { u.feedback = 20; });
  assert.equal(s.fx[1].feedback, 20);
});

test("sound scripts stay out of the effects chain, and keep their place first when it reorders", async () => {
  const { chainData: cd, chainOps: co } = await import("../../web/daw/fxops.js");
  const { newFx: nf } = await import("../../web/daw/mixer.js");
  const s = { ...nf("dsp"), id: "s1" }, a = { ...nf("comp"), id: "a" }, b = { ...nf("drive"), id: "b" };
  const list = [s, a, b];
  assert.deepEqual(cd(list).rack.map((u) => u.id), ["a", "b"]);
  const ops = co({ list: () => list, change: (fn) => fn(), toast: () => {} });
  ops.moveUnit("b", -1);
  assert.deepEqual(list.map((f) => f.id), ["s1", "b", "a"]);
  assert.equal(ops.addUnit("dsp"), null, "the chain can't add a script");
});

test("a pick (the ring modulator's sync) is set when allowed and ignored when not", () => {
  const s = strip([{ type: "ringmod", id: "r" }]);
  s.ops.setUnit("r", "sync", "1/16");
  assert.equal(s.fx[0].sync, "1/16");
  s.ops.setUnit("r", "sync", "bogus");
  assert.equal(s.fx[0].sync, "1/16");
  assert.ok(s.ops.addUnit("softclip"));
});

test("addFxTo: plugins and scripts go first, effects last, one EQ, a cap", async () => {
  const { addFxTo } = await import("../../web/daw/fxops.js");
  const { MAX_FX } = await import("../../web/daw/mixer.js");
  const l = cleanFx([{ type: "comp", id: "c" }]);
  assert.equal(addFxTo(l, { type: "wam" }), "");
  assert.equal(addFxTo(l, { type: "dsp", name: "Half", code: "# out = in * 0.5\n" }), "");
  assert.deepEqual(l.map((f) => f.type), ["wam", "dsp", "comp"]);
  assert.equal(addFxTo(l, { type: "eq" }), "");
  assert.match(addFxTo(l, { type: "eq" }), /already/);
  assert.match(addFxTo(l, { type: "nope" }), /not an effect/);
  while (l.length < MAX_FX) l.push({ type: "gain", id: "g" + l.length });
  assert.match(addFxTo(l, { type: "wam" }), /max/);
});
