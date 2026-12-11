// duck-worklet.js: the sidechain ducker of the DAW mixer's Sidechain and Multiband sidechain effects.
//
// Two files in one, like dsp.js: a plain ES module (the maths, tested in Node: tests/daw/duck.test.mjs) and the
// AudioWorklet module (registerProcessor at the bottom; mixgraph.js loads it once per audio context, the bounce too).
//
// The processor has one input, the sound to duck, and a `key` AudioParam: the strip that triggers the ducking is
// connected to it (an AudioParam hears its input as mono). With one input and one output the output follows the
// input's channels, so a mono track stays mono and its pan law is unchanged.
// The key's level is followed in dB with an attack and a release; every dB it is over the threshold takes
// the sound down, up to `depth` % less volume once the key is DUCK_RANGE dB over. Single band: one follower, one gain.
// Multiband: both the sound and the key are split at LOW_X and HIGH_X Hz into three bands, each band
// follows its own key band and has its own depth (low, mid, high), and the bands are added back.
// The split is Linkwitz-Riley (4th order), so with no ducking the three bands add back to the same loudness.

export const DUCK_RANGE = 6;
export const LOW_X = 250, HIGH_X = 4000;

/** The gain (1 = untouched) for a key `over` dB over the threshold, with a depth of `depth` percent. */
export function duckGain(over, depth) {
  const d = Math.min(100, Math.max(0, depth)) / 100;
  return 1 - d * Math.min(1, Math.max(0, over) / DUCK_RANGE);
}

const coef = (ms, sr) => (ms <= 0 ? 0 : Math.exp(-1 / (sr * ms / 1000)));
const toDb = (v) => 20 * Math.log10(Math.max(v, 1e-6));

// A 2nd-order Butterworth low or high pass (RBJ), two of them in a row make a Linkwitz-Riley 4th order
// crossover: the two sides add back to the same loudness (only the phase turns a little).
function biquad(type, hz, sr) {
  const w = 2 * Math.PI * hz / sr, c = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2), a0 = 1 + al;
  const lo = type === "lp";
  const b0 = ((lo ? 1 - c : 1 + c) / 2) / a0, b1 = (lo ? 1 - c : -(1 + c)) / a0, a1 = -2 * c / a0, a2 = (1 - al) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}
const lr4 = (type, hz, sr) => { const a = biquad(type, hz, sr), b = biquad(type, hz, sr); return (x) => b(a(x)); };
/** One channel split into [low, mid, high] at LOW_X and HIGH_X. */
function splitter(sr) {
  const lo = lr4("lp", LOW_X, sr), rest = lr4("hp", LOW_X, sr), mid = lr4("lp", HIGH_X, sr), hi = lr4("hp", HIGH_X, sr);
  return (x) => { const r = rest(x); return [lo(x), mid(r), hi(r)]; };
}

/** One follower: key level in dB, smoothed (fast up by the attack, slow down by the release). */
function follower() {
  let env = -120;
  return (peak, aC, rC) => {
    const db = toDb(peak);
    const c = db > env ? aC : rC;
    env = c * env + (1 - c) * db;
    return env;
  };
}

/** A ducker for `ch` channels. process(ins, keys, outs, n, p) fills outs from ins and keys (arrays of Float32Array,
 *  one per channel; a missing key leaves the sound as it is). p: { threshold dB, depth %, attack ms, release ms,
 *  multiband, low, mid, high (%) }. Returns the biggest reduction in dB this block, for a meter. */
export function createDucker(sr, ch = 2) {
  const soundSplit = Array.from({ length: ch }, () => splitter(sr));
  const keySplit = Array.from({ length: 2 }, () => splitter(sr));
  const follow = [follower(), follower(), follower()];
  const singleFollow = follower();
  let worst = 0;

  return {
    process(ins, keys, outs, n, p) {
      const aC = coef(p.attack, sr), rC = coef(p.release, sr);
      const keyCh = keys && keys.length ? Math.min(2, keys.length) : 0;
      worst = 0;
      for (let i = 0; i < n; i++) {
        if (!keyCh) { for (let c = 0; c < ch; c++) outs[c][i] = ins[c] ? ins[c][i] : 0; continue; }
        if (!p.multiband) {
          let pk = 0;
          for (let c = 0; c < keyCh; c++) pk = Math.max(pk, Math.abs(keys[c][i]));
          const env = singleFollow(pk, aC, rC);
          const g = duckGain(env - p.threshold, p.depth);
          worst = Math.max(worst, -toDb(g));
          for (let c = 0; c < ch; c++) outs[c][i] = (ins[c] ? ins[c][i] : 0) * g;
          continue;
        }
        const kb = [0, 0, 0];
        for (let c = 0; c < keyCh; c++) { const b = keySplit[c](keys[c][i]); for (let k = 0; k < 3; k++) kb[k] = Math.max(kb[k], Math.abs(b[k])); }
        const gs = [0, 1, 2].map((b) => duckGain(follow[b](kb[b], aC, rC) - p.threshold, [p.low, p.mid, p.high][b]));
        worst = Math.max(worst, -toDb(Math.min(...gs)));
        for (let c = 0; c < ch; c++) {
          const b = soundSplit[c](ins[c] ? ins[c][i] : 0);
          outs[c][i] = b[0] * gs[0] + b[1] * gs[1] + b[2] * gs[2];
        }
      }
      return worst;
    },
  };
}

if (typeof registerProcessor === "function" && typeof AudioWorkletProcessor === "function") {
  registerProcessor("jriter-duck", class extends AudioWorkletProcessor {
    static get parameterDescriptors() { return [{ name: "key", defaultValue: 0, automationRate: "a-rate" }]; }
    constructor(opts) {
      super();
      this.p = { threshold: -24, depth: 70, attack: 5, release: 150, multiband: false, low: 70, mid: 70, high: 70, ...((opts && opts.processorOptions) || {}) };
      this.d = null; this.ch = 0; this.k = new Float32Array(128);
      this.port.onmessage = (e) => { if (e.data && typeof e.data === "object") this.p = { ...this.p, ...e.data }; };
    }
    process(inputs, outputs, params) {
      const out = outputs[0], src = inputs[0] || [];
      const n = out[0] ? out[0].length : 0;
      if (!n) return true;
      if (!src.length) { for (const c of out) c.fill(0); return true; }
      if (out.length !== this.ch) { this.ch = out.length; this.d = createDucker(sampleRate, this.ch); }
      if (this.k.length < n) this.k = new Float32Array(n);
      const kp = params.key, key = this.k.subarray(0, n);
      if (kp.length === 1) key.fill(kp[0]); else key.set(kp.subarray(0, n));
      this.d.process(src, [key], out, n, this.p);
      return true;
    }
  });
}
