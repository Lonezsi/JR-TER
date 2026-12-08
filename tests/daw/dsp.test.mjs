// Sound scripts (web/daw/dsp.js): the language and its runner, without an audio context.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compileDsp, parseDsp, makeRunner, DSP_PRESETS, DSP_MAX_CHARS } from "../../web/daw/dsp.js";

// Run a script over a mono input (copied to both channels); returns [left, right].
function render(code, input, { sr = 44100, values = {}, block = 128 } = {}) {
  const r = makeRunner(compileDsp(code), sr);
  const L = new Float32Array(input.length), R = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += block) {
    const n = Math.min(block, input.length - i);
    const inp = Float32Array.from(input.slice(i, i + n));
    const ol = new Float32Array(n), or = new Float32Array(n);
    r.run([inp, inp], [ol, or], values, n);
    L.set(ol, i); R.set(or, i);
  }
  return [L, R];
}
const sine = (hz, n, sr = 44100) => Array.from({ length: n }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / sr));
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

test("params become sliders with their ranges, clamped defaults", () => {
  const { params, errors } = parseDsp("param drive = 50 [0..100]\nparam tone = -3 [-12..12]\nparam big = 500 [0..10]\nout = in");
  assert.deepEqual(errors, []);
  assert.deepEqual(params, [{ name: "drive", min: 0, max: 100, value: 50 }, { name: "tone", min: -12, max: 12, value: -3 }, { name: "big", min: 0, max: 10, value: 10 }]);
});

test("an error names its line, and keeps the params read so far", () => {
  const { params, errors } = parseDsp("param a = 1 [0..2]\n\nout = (in");
  assert.equal(errors.length, 1);
  assert.equal(errors[0].line, 3);
  assert.match(errors[0].message, /^line 3: /);
  assert.equal(params.length, 1);
  assert.equal(parseDsp("out = wobble(in)").errors[0].line, 1);
  assert.match(parseDsp("y = nothing * 2").errors[0].message, /don't know "nothing"/);
  assert.match(parseDsp("in = 1").errors[0].message, /can't set in/);
  assert.match(parseDsp("x".repeat(DSP_MAX_CHARS + 1)).errors[0].message, /at most/);
});

test("an empty script passes sound through, a gain halves it", () => {
  const x = sine(440, 300);
  const [l] = render("# nothing\n", x);
  x.forEach((v, i) => assert.ok(near(l[i], v)));
  const [h] = render("out = in * 0.5", x);
  x.forEach((v, i) => assert.ok(near(h[i], v * 0.5)));
  const [g] = render("param g = 1 [0..1]\nout *= g", x, { values: { g: 0.25 } });
  x.forEach((v, i) => assert.ok(near(g[i], v * 0.25)));
});

test("left and right run separately, ch says which", () => {
  const [l, r] = render("out = ch", [0, 0, 0]);
  assert.deepEqual([...l], [0, 0, 0]);
  assert.deepEqual([...r], [1, 1, 1]);
});

test("Bitcrusher quantises to its bits", () => {
  const code = DSP_PRESETS.find((p) => p.name === "Bitcrusher").code;
  const [l] = render(code, sine(440, 2000), { values: { bits: 3, rate: 1 } });
  const levels = new Set([...l].map((v) => Math.round(v * 1000)));
  assert.ok(levels.size <= 9, "few levels: " + levels.size);
  for (const v of l) assert.ok(near(v * 4, Math.round(v * 4), 1e-5));
});

test("osc makes a tone with no input at the asked pitch", () => {
  const sr = 44100;
  const [l] = render("out = osc(441)", new Array(sr).fill(0), { sr });
  let crossings = 0;
  for (let i = 1; i < l.length; i++) if ((l[i - 1] < 0) !== (l[i] < 0)) crossings++;
  assert.ok(Math.abs(crossings - 882) <= 2, "crossings " + crossings);
  assert.ok(Math.max(...l) > 0.99);
});

test("delay shifts by the samples asked, and keep remembers between blocks", () => {
  const x = [1, 0, 0, 0, 0, 0];
  const [l] = render("out = delay(in, 2)", x, { sr: 1000, block: 1 });
  assert.deepEqual([...l], [0, 0, 1, 0, 0, 0]);
  const [c] = render("keep n = 0\nn += 1\nout = n", [0, 0, 0, 0], { block: 1 });
  assert.deepEqual([...c], [1, 2, 3, 4]);
  const [s] = render("if t > 0: out = 1", [0, 0, 0], { sr: 1000 });
  assert.deepEqual([...s], [0, 1, 1]);
});

test("output that isn't a number is 0, loud output is held to 4", () => {
  assert.deepEqual([...render("out = 0 / 0", [1, 1])[0]], [0, 0]);
  assert.deepEqual([...render("out = 100", [1])[0]], [4]);
  assert.deepEqual([...render("out = -1 / 0", [1])[0]], [-4]);
});

test("every preset compiles and makes sound from a sine", () => {
  for (const p of DSP_PRESETS) {
    assert.deepEqual(parseDsp(p.code).errors, [], p.name);
    const [l] = render(p.code, sine(220, 4410));
    const rms = Math.sqrt(l.reduce((a, v) => a + v * v, 0) / l.length);
    assert.ok(rms > 0.05 && rms < 2, p.name + " rms " + rms);
  }
});

test("Drone makes sound with no input", () => {
  const code = DSP_PRESETS.find((p) => p.name === "Drone").code;
  const [l] = render(code, new Array(4410).fill(0));
  assert.ok(Math.max(...l.map(Math.abs)) > 0.05);
});
