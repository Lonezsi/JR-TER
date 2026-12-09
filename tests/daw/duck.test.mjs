import test from "node:test";
import assert from "node:assert/strict";
import { duckGain, createDucker, DUCK_RANGE } from "../../web/daw/duck-worklet.js";

test("duckGain: nothing under the threshold, depth at DUCK_RANGE dB over, in between a slide", () => {
  assert.equal(duckGain(-10, 70), 1);
  assert.equal(duckGain(0, 70), 1);
  assert.ok(Math.abs(duckGain(DUCK_RANGE, 70) - 0.3) < 1e-9);
  assert.ok(Math.abs(duckGain(DUCK_RANGE * 5, 100)) < 1e-9);
  assert.ok(duckGain(DUCK_RANGE / 2, 100) > 0.45 && duckGain(DUCK_RANGE / 2, 100) < 0.55);
});

const SR = 48000;
const block = (f) => Float32Array.from({ length: 4800 }, (_, i) => f(i));
const rms = (a, from = 0) => Math.sqrt(a.slice(from).reduce((s, x) => s + x * x, 0) / (a.length - from));

test("ducker: the sound drops while the key is loud, and comes back after", () => {
  const d = createDucker(SR, 1);
  const tone = block((i) => 0.5 * Math.sin(i * 0.2));
  const p = { threshold: -24, depth: 90, attack: 1, release: 40, multiband: false, low: 0, mid: 0, high: 0 };
  const loud = block((i) => 0.9 * Math.sin(i * 0.05)), quiet = block(() => 0);
  const out = [new Float32Array(4800)];
  d.process([tone], [loud], out, 4800, p);
  assert.ok(rms(out[0], 2400) < rms(tone) * 0.3, "ducked while the key plays");
  d.process([tone], [quiet], out, 4800, p);
  d.process([tone], [quiet], out, 4800, p);
  assert.ok(rms(out[0], 2400) > rms(tone) * 0.95, "back to full once the key stops");
});

test("ducker: no key means no ducking; multiband bands add back to the same loudness with no key level", () => {
  const tone = block((i) => 0.5 * Math.sin(i * 0.2));
  const out = [new Float32Array(4800)];
  createDucker(SR, 1).process([tone], null, out, 4800, { threshold: -24, depth: 100, attack: 5, release: 100 });
  assert.deepEqual(Array.from(out[0].slice(0, 8)), Array.from(tone.slice(0, 8)));
  const mb = { threshold: -24, depth: 100, attack: 5, release: 100, multiband: true, low: 100, mid: 100, high: 100 };
    const hz = (f) => block((i) => 0.5 * Math.sin(2 * Math.PI * f * i / SR));
  for (const f of [100, 1000, 8000]) {
    const o = [new Float32Array(4800)], t = hz(f);
    createDucker(SR, 1).process([t], [block(() => 0)], o, 4800, mb);
    assert.ok(Math.abs(rms(o[0], 2400) / rms(t, 2400) - 1) < 0.08, "flat sum at " + f + " Hz");
  }
});

test("multiband ducker: only the bands the key sits in go down", () => {
  const sr = SR, mk = (hz) => block((i) => 0.5 * Math.sin(2 * Math.PI * hz * i / sr));
  const low = mk(80), high = mk(8000);
  const p = { threshold: -24, depth: 0, attack: 1, release: 40, multiband: true, low: 100, mid: 0, high: 0 };
  const run = (sound, key) => { const o = [new Float32Array(4800)]; createDucker(sr, 1).process([sound], [key], o, 4800, p); return rms(o[0], 2400) / rms(sound, 2400); };
  assert.ok(run(low, mk(80)) < 0.2, "a low key ducks the lows");
  assert.ok(run(high, mk(80)) > 0.9, "and leaves the highs");
});
