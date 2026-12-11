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
// Multiband: both the sound and the key are split into `bands` bands (the Detail knob, 3 to 8; 3 by default),
// at crossovers spread evenly in octaves from LOW_X to HIGH_X Hz (3 bands: exactly LOW_X and HIGH_X). Each band
// follows its own key band and ducks by its own depth, blended from low, mid and high across the bands
// (bandDepths), and the bands are added back.
// The split is Linkwitz-Riley (4th order), so with no ducking the three bands add back to the same loudness.

export const DUCK_RANGE = 6;
export const LOW_X = 250, HIGH_X = 4000;
export const MIN_BANDS = 3, MAX_BANDS = 8;
const bandCount = (n) => Math.max(MIN_BANDS, Math.min(MAX_BANDS, Math.round(Number.isFinite(n) ? n : MIN_BANDS)));

/** The crossover frequencies for `n` bands: n - 1 of them, evenly spaced in octaves from LOW_X to HIGH_X. */
export function crossovers(n) {
  const b = bandCount(n);
  return Array.from({ length: b - 1 }, (_, i) => LOW_X * (HIGH_X / LOW_X) ** (i / (b - 2)));
}
/** Each band's depth (%) for `n` bands: low at the bottom band, mid in the middle, high at the top, in between blended. */
export function bandDepths(n, low, mid, high) {
  const b = bandCount(n);
  return Array.from({ length: b }, (_, i) => {
    const t = i / (b - 1);
    return t <= 0.5 ? low + (mid - low) * (t * 2) : mid + (high - mid) * ((t - 0.5) * 2);
  });
}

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
/** One channel split into bands at the crossovers `xs` (low to high): each crossover takes its band off the bottom
 *  of what is left (3 bands: [low, mid, high] at LOW_X and HIGH_X, as before). */
function splitter(sr, xs = [LOW_X, HIGH_X]) {
  const lp = xs.map((f) => lr4("lp", f, sr)), hp = xs.map((f) => lr4("hp", f, sr));
  // A band taken off early has not been through the later crossovers, which turn the phase of what is left:
  // it goes through each later crossover's all-pass (its low and high halves added), so all bands turn alike
  // and add back to the same loudness however close the crossovers sit.
  const ap = xs.map((_, k) => xs.slice(k + 1).map((f) => { const l = lr4("lp", f, sr), h = lr4("hp", f, sr); return (x) => l(x) + h(x); }));
  return (x) => {
    const out = new Array(xs.length + 1);
    let rest = x;
    for (let k = 0; k < xs.length; k++) {
      let band = lp[k](rest);
      for (const a of ap[k]) band = a(band);
      out[k] = band; rest = hp[k](rest);
    }
    out[xs.length] = rest;
    return out;
  };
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
 *  multiband, low, mid, high (%), bands (3..8, the Detail knob) }. Returns the biggest reduction in dB this block, for a meter. */
export function createDucker(sr, ch = 2) {
  // the band split is made again when the Detail knob changes the number of bands
  let nb = 0, soundSplit = [], keySplit = [], follow = [];
  const bands = (n) => {
    if (n === nb) return;
    nb = n;
    const xs = crossovers(n);
    soundSplit = Array.from({ length: ch }, () => splitter(sr, xs));
    keySplit = Array.from({ length: 2 }, () => splitter(sr, xs));
    follow = Array.from({ length: n }, () => follower());
  };
  const singleFollow = follower();
  let worst = 0;

  return {
    process(ins, keys, outs, n, p) {
      const aC = coef(p.attack, sr), rC = coef(p.release, sr);
      const keyCh = keys && keys.length ? Math.min(2, keys.length) : 0;
      worst = 0;
      if (p.multiband) bands(bandCount(p.bands));
      const depths = p.multiband ? bandDepths(nb, p.low, p.mid, p.high) : null;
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
        const kb = new Array(nb).fill(0);
        for (let c = 0; c < keyCh; c++) { const b = keySplit[c](keys[c][i]); for (let k = 0; k < nb; k++) kb[k] = Math.max(kb[k], Math.abs(b[k])); }
        let low = 1;
        const gs = kb.map((v, b) => { const g = duckGain(follow[b](v, aC, rC) - p.threshold, depths[b]); if (g < low) low = g; return g; });
        worst = Math.max(worst, -toDb(low));
        for (let c = 0; c < ch; c++) {
          const b = soundSplit[c](ins[c] ? ins[c][i] : 0);
          let s = 0;
          for (let k = 0; k < nb; k++) s += b[k] * gs[k];
          outs[c][i] = s;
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
