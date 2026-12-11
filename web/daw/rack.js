// rack.js: the effects engine. A unit rack, the equaliser's maths and the limiter's maths.
// No DOM, no drawing.
//
// Copied from ui/src/lib/audio/rack.ts and eq.ts on the rebuild branch (plus responseOf from
// engine.ts), types stripped. This is the one effects engine: once ui/ source is committed,
// ui/ should import this file instead of keeping its own copy. Change effects here.
//
// The rack is the effects a preset runs, in order:  deck - unit - unit - ... - out
// A unit is { id, kind, on, ...its numbers }. Everything is a unit, the equaliser and the limiter
// included. The equaliser's bands stay in data.bands. A preset from before the rack (no `rack`),
// or from the first rack (limiter kept outside it, rack_v < 2), reads as what it was: its
// equaliser, then its limiter (data.limiter), then its output gain if it had one (rackOf).
// Each kind knows its own numbers (UNITS) and builds itself in any audio context, live or
// offline (buildUnit). A built unit takes new numbers with set() without being rebuilt; only
// adding, removing, reordering or switching units rewires the chain (shapeOf says when).
//
// PUBLIC API
//  Rack
//   UNITS ADDABLE MAX_UNITS      the kinds, their knobs (and picks), the menu order, the cap
//   VOCAL_ADDABLE                ADDABLE plus autotune and sidechain (only: "vocals")
//   rackOf(data)                 the preset's rack; an old preset's read as [eq, limiter, gain]
//   newUnit(kind)                a unit with its defaults
//   valueOf(unit, key)           a knob's number, the default if missing
//   summary(unit, data)          one line for the folded row
//   shapeOf(data)                what, if it changed, means rewiring
//   buildUnit(ctx, unit, data)   -> { input, output, nodes, set(unit, data), reduction? }
//   rackImpulse(ctx, seconds)    the reverb's tail (fixed seed, so bounce = live)
//   driveCurve(amount) dbToGain(db)
//   softclip(x, drive, ceiling, knee) softclipCurve(drive, ceiling, knee) ringHz(unit, bpm)   the Softclipper's and Ring modulator's maths
//   DAW_ADDABLE                  ADDABLE plus the DAW mixer's own softclip and ringmod
//  A vocal take's chain
//   takeChainOf(chain)           old or new take chain -> [{ id, type, on, ...knobs }], EQ bands on the EQ
//   oldVocalEqBands(effect)      an old fixed take EQ as bands
//  Equaliser
//   F_MIN F_MAX GRID_F LABEL_F RANGES DEFAULT_RANGE TYPE_LABEL BAND_TYPES GAINLESS isGainless
//   freqToX xToFreq gainToY yToGain      log frequency axis; centre line is 0 dB, 12px padding
//   bandAt(bands, x, y, size, range, radius?)   nearest band within 14px
//   newId() newBand(type?) bandAtPoint(x,y,size,range) addBand(bands, band) dragBand(band,x,y,size,range)
//   qFromWheel(q, deltaY) qReach(q) reachSpan(freq, q)
//   spectrumY spectrumPoints curveY gridSteps fmtHz
//   responseOf(ctx, bands, frequencies, bypass?)   dB of a set of bands; never connects a filter
//  Limiter
//   DB_MIN DB_MAX DEFAULT_LIMITER LIMITER_KNOBS GAIN_TRIM REDUCTION_MAX_DB HISTORY
//   dbToX xToDb limiterLineAt limiterValues setLimiterLine ReductionHistory
//
// Sizes are CSS pixels. A band is { id, type, freq, gain, q, on }.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
import { SCALES } from "./rollops.js";
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// ── rack ────────────────────────────────────────────────────────────────────

// Effect families: what an effect does to the sound, the one colour each effect wears (very
// faintly) wherever it is listed. Tone shapes frequencies, dynamics shape loudness over time,
// colour adds harmonics, space places the sound, motion moves it, pitch retunes it.
export const FAMILIES = {
  tone: { label: "Tone", hue: 200 },
  dynamics: { label: "Dynamics", hue: 40 },
  colour: { label: "Colour", hue: 10 },
  space: { label: "Space", hue: 265 },
  motion: { label: "Motion", hue: 150 },
  pitch: { label: "Pitch", hue: 320 },
};
const FAMILY_OF = {
  eq: "tone", comp: "dynamics", limiter: "dynamics", gain: "dynamics", sc: "dynamics", scmb: "dynamics", sidechain: "dynamics",
  drive: "colour", softclip: "colour", ringmod: "colour", keyfilter: "tone", delay: "space", reverb: "space", width: "space", lfo: "motion", autotune: "pitch",
};
export const familyOf = (kind) => FAMILY_OF[kind] || "tone";

export const UNITS = {
  eq: { name: "Equaliser", blurb: "Shape the frequencies", knobs: [] },
  comp: {
    name: "Compressor", blurb: "Tames peaks, adds punch",
    knobs: [
      { key: "threshold", label: "Threshold", min: -60, max: 0, step: 0.5, unit: "dB", value: -18 },
      { key: "ratio", label: "Ratio", min: 1, max: 20, step: 0.1, unit: ":1", value: 3 },
      { key: "attack", label: "Attack", min: 0, max: 200, step: 1, unit: "ms", value: 10 },
      { key: "release", label: "Release", min: 10, max: 1000, step: 5, unit: "ms", value: 150 },
      { key: "knee", label: "Knee", min: 0, max: 40, step: 1, unit: "dB", value: 6 },
      { key: "makeup", label: "Makeup", min: 0, max: 24, step: 0.1, unit: "dB", value: 3 },
    ],
  },
  drive: {
    name: "Saturation", blurb: "Warmth, or grit if you push it",
    knobs: [
      { key: "amount", label: "Drive", min: 0, max: 100, step: 1, unit: "%", value: 25 },
      { key: "mix", label: "Mix", min: 0, max: 100, step: 1, unit: "%", value: 100 },
      { key: "output", label: "Output", min: -18, max: 6, step: 0.1, unit: "dB", value: 0 },
    ],
  },
  softclip: {
    name: "Softclipper", blurb: "Rounds peaks off under a ceiling",
    knobs: [
      { key: "drive", label: "Drive", min: 0, max: 24, step: 0.1, unit: "dB", value: 6 },
      { key: "ceiling", label: "Ceiling", min: -24, max: 0, step: 0.1, unit: "dB", value: -1 },
      { key: "knee", label: "Knee", min: 0, max: 100, step: 1, unit: "%", value: 50 },
      { key: "mix", label: "Mix", min: 0, max: 100, step: 1, unit: "%", value: 100 },
    ],
  },
  ringmod: {
    name: "Ring modulator", blurb: "Metallic, bell-like tones",
    picks: [
      { key: "sync", label: "Sync", value: "off", options: [["off", "Free (Hz)"], ["1/4", "1/4 note"], ["1/8", "1/8 note"], ["1/16", "1/16 note"], ["1/32", "1/32 note"], ["1/64", "1/64 note"]] },
    ],
    knobs: [
      { key: "freq", label: "Carrier", min: 1, max: 5000, step: 1, unit: "Hz", value: 440 },
      { key: "depth", label: "LFO depth", min: 0, max: 100, step: 1, unit: "%", value: 0 },
      { key: "rate", label: "LFO rate", min: 0.05, max: 20, step: 0.05, unit: "Hz", value: 0.5 },
      { key: "mix", label: "Mix", min: 0, max: 100, step: 1, unit: "%", value: 50 },
    ],
  },
  delay: {
    name: "Delay", blurb: "Echoes",
    knobs: [
      { key: "time", label: "Time", min: 10, max: 2000, step: 1, unit: "ms", value: 350 },
      { key: "feedback", label: "Feedback", min: 0, max: 90, step: 1, unit: "%", value: 35 },
      { key: "tone", label: "Tone", min: 500, max: 16000, step: 50, unit: "Hz", value: 5000 },
      { key: "mix", label: "Mix", min: 0, max: 100, step: 1, unit: "%", value: 20 },
    ],
  },
  reverb: {
    name: "Reverb", blurb: "Space",
    knobs: [
      { key: "size", label: "Decay", min: 0.2, max: 8, step: 0.1, unit: "s", value: 1.8 },
      { key: "predelay", label: "Pre-delay", min: 0, max: 200, step: 1, unit: "ms", value: 15 },
      { key: "tone", label: "Tone", min: 1000, max: 18000, step: 100, unit: "Hz", value: 8000 },
      { key: "mix", label: "Mix", min: 0, max: 100, step: 1, unit: "%", value: 18 },
    ],
  },
  width: {
    name: "Stereo width", blurb: "Narrow it or open it up",
    knobs: [{ key: "width", label: "Width", min: 0, max: 200, step: 1, unit: "%", value: 100 }],
  },
  gain: {
    name: "Gain", blurb: "Volume",
    knobs: [{ key: "db", label: "Gain", min: -24, max: 24, step: 0.1, unit: "dB", value: 0 }],
  },
  limiter: {
    name: "Limiter", blurb: "Nothing gets past the ceiling",
    knobs: [
      { key: "threshold", label: "Threshold", min: -60, max: 0, step: 0.1, unit: "dB", value: -6 },
      { key: "ceiling", label: "Ceiling", min: -30, max: 0, step: 0.1, unit: "dB", value: -0.3 },
      { key: "attack", label: "Attack", min: 0, max: 100, step: 1, unit: "ms", value: 5 },
      { key: "release", label: "Release", min: 10, max: 1000, step: 5, unit: "ms", value: 120 },
    ],
  },
  // Vocal takes only (only: "vocals"). They have no live unit: ui/src/lib/audio/vocals.svelte.ts
  // renders them in the background, and buildUnit passes the sound straight through. A pick is a
  // choice from a list: { key, label, value, options: [[value, text], ...] }.
  autotune: {
    name: "Autotune", blurb: "Pulls the voice onto the notes", only: "vocals",
    picks: [
      { key: "key", label: "Key", value: 0, options: NOTE_NAMES.map((n, i) => [i, n]) },
      { key: "scale", label: "Scale", value: "chromatic", options: [["chromatic", "Every note"], ["major", "Major"], ["minor", "Minor"]] },
    ],
    knobs: [
      { key: "speed", label: "Retune speed", min: 0, max: 200, step: 1, unit: "ms", value: 20 },
      { key: "amount", label: "Amount", min: 0, max: 100, step: 1, unit: "%", value: 100 },
    ],
  },
  sidechain: {
    name: "Multiband sidechain", blurb: "Voice and render make room for each other", only: "vocals",
    picks: [
      { key: "dir", label: "Which way", value: "render", options: [["render", "The render ducks this voice"], ["voice", "This voice ducks the render"]] },
    ],
    knobs: [
      { key: "threshold", label: "Threshold", min: -60, max: 0, step: 0.5, unit: "dB", value: -30 },
      { key: "low", label: "Low, under 250 Hz", min: 0, max: 24, step: 0.5, unit: "dB", value: 6 },
      { key: "mid", label: "Middle", min: 0, max: 24, step: 0.5, unit: "dB", value: 6 },
      { key: "high", label: "High, over 4 kHz", min: 0, max: 24, step: 0.5, unit: "dB", value: 3 },
      { key: "attack", label: "Attack", min: 1, max: 100, step: 1, unit: "ms", value: 10 },
      { key: "release", label: "Release", min: 10, max: 1000, step: 1, unit: "ms", value: 150 },
    ],
  },
  // Key filter: a cut at every note outside the key and scale, in every octave up to `top` (keyFilterNotes),
  // each `width` cents wide and `amount` dB deep. What is left is the notes of the scale. Like a "scale EQ".
  keyfilter: {
    name: "Key filter", blurb: "Takes out the notes that are not in the scale", only: "daw",
    picks: [
      { key: "key", label: "Key", value: 0, options: NOTE_NAMES.map((n, i) => [i, n]) },
      { key: "scale", label: "Scale", value: "major", options: Object.keys(SCALES).map((k) => [k, k[0].toUpperCase() + k.slice(1)]) },
    ],
    knobs: [
      { key: "amount", label: "Amount", min: 0, max: 48, step: 0.5, unit: "dB", value: 24 },
      // a bell's foot is wide: at 20 cents and 24 dB a note in the key next to a cut loses about 1.5 dB
      { key: "width", label: "Width", min: 5, max: 60, step: 1, unit: "cents", value: 20 },
      { key: "top", label: "Up to", min: 500, max: 16000, step: 10, unit: "Hz", value: 8000 },
    ],
  },
  // The DAW mixer's own three (DAW_ADDABLE). mixgraph.js builds the two ducking ones (they need a key input and a worklet).
  lfo: {
    name: "LFO", blurb: "Moves volume, pan or a filter in time",
    picks: [
      { key: "target", label: "Moves", value: "volume", options: [["volume", "Volume"], ["pan", "Pan"], ["filter", "A low-pass filter"]] },
      { key: "shape", label: "Shape", value: "sine", options: [["sine", "Sine"], ["triangle", "Triangle"], ["square", "Square"], ["sawtooth", "Saw"]] },
      { key: "sync", label: "Sync", value: "off", options: [["off", "Free (Hz)"], ["1/1", "1 bar"], ["1/2", "1/2 note"], ["1/4", "1/4 note"], ["1/8", "1/8 note"], ["1/16", "1/16 note"]] },
    ],
    knobs: [
      { key: "rate", label: "Rate", min: 0.05, max: 20, step: 0.05, unit: "Hz", value: 2 },
      { key: "depth", label: "Depth", min: 0, max: 100, step: 1, unit: "%", value: 50 },
      { key: "cutoff", label: "Filter centre", min: 100, max: 12000, step: 10, unit: "Hz", value: 1500 },
    ],
  },
  sc: {
    name: "Sidechain", blurb: "Ducks this strip while another one plays", only: "daw",
    knobs: [
      { key: "threshold", label: "Threshold", min: -60, max: 0, step: 0.5, unit: "dB", value: -24 },
      { key: "depth", label: "Depth", min: 0, max: 100, step: 1, unit: "%", value: 70 },
      { key: "attack", label: "Attack", min: 0, max: 100, step: 1, unit: "ms", value: 5 },
      { key: "release", label: "Release", min: 10, max: 1000, step: 5, unit: "ms", value: 150 },
    ],
  },
  scmb: {
    name: "Multiband sidechain", blurb: "Ducks the lows, mids and highs by their own amounts", only: "daw",
    knobs: [
      { key: "threshold", label: "Threshold", min: -60, max: 0, step: 0.5, unit: "dB", value: -24 },
      { key: "low", label: "Low, under 250 Hz", min: 0, max: 100, step: 1, unit: "%", value: 80 },
      { key: "mid", label: "Middle", min: 0, max: 100, step: 1, unit: "%", value: 40 },
      { key: "high", label: "High, over 4 kHz", min: 0, max: 100, step: 1, unit: "%", value: 10 },
      { key: "attack", label: "Attack", min: 0, max: 100, step: 1, unit: "ms", value: 5 },
      { key: "release", label: "Release", min: 10, max: 1000, step: 5, unit: "ms", value: 150 },
      // how many bands (duck-worklet.js): more splits the sound finer, each band blended between low, mid and high
      { key: "detail", label: "Detail", min: 3, max: 8, step: 1, unit: "bands", value: 3 },
    ],
  },
};
export const ADDABLE = ["eq", "comp", "drive", "delay", "reverb", "width", "gain", "limiter"];
/** What a vocal take's chain offers: everything, and the two that only a voice has. */
export const VOCAL_ADDABLE = [...ADDABLE, "autotune", "sidechain"];
/** What the DAW mixer offers: everything a song's chain has, plus the effects only the mixer has (softclip, ring mod, LFO, sidechain, multiband sidechain). */
export const DAW_ADDABLE = [...ADDABLE, "softclip", "ringmod", "keyfilter", "lfo", "sc", "scmb"];

// ── key filter ──────────────────────────────────────────────────────────────
const KF_LOW = 24, KF_MOST = 64; // the lowest note cut (C1, 32.7 Hz), and how many cuts at most (7 notes out x 9 octaves)
const hzOf = (midi) => 440 * 2 ** ((midi - 69) / 12);
/** The frequencies a key filter cuts: every note from C1 up to `top` Hz whose pitch class is not in the scale. */
export function keyFilterNotes(key, scale, top = 8000) {
  const steps = SCALES[scale] || SCALES.major, root = ((Math.round(Number(key) || 0) % 12) + 12) % 12;
  const out = [];
  for (let m = KF_LOW; out.length < KF_MOST; m++) {
    const f = hzOf(m);
    if (f > top) break;
    if (!steps.includes((m - root + 120) % 12)) out.push(f);
  }
  return out;
}
/** The Q of a bell `cents` wide (the RBJ bandwidth form). */
export const centsQ = (cents) => { const bw = Math.max(1, cents) / 1200; return 1 / (2 * Math.sinh((Math.LN2 / 2) * bw)); };
/** The key filter's response in dB at each frequency in `freqs` (worked out here, no audio context needed). */
export function keyFilterDb(unit, freqs, sr = 48000) {
  const cuts = keyFilterNotes(unit.key, unit.scale, valueOf(unit, "top")), g = -valueOf(unit, "amount"), q = centsQ(valueOf(unit, "width"));
  const A = 10 ** (g / 40);
  const coefs = cuts.map((f) => {
    const w = 2 * Math.PI * f / sr, al = Math.sin(w) / (2 * q), c = -2 * Math.cos(w);
    return [1 + al * A, c, 1 - al * A, 1 + al / A, c, 1 - al / A];
  });
  return freqs.map((f) => {
    const w = 2 * Math.PI * f / sr, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
    let total = 0;
    for (const [b0, b1, b2, a0, a1, a2] of coefs) {
      const nr = b0 + b1 * c1 + b2 * c2, ni = -(b1 * s1 + b2 * s2), dr = a0 + a1 * c1 + a2 * c2, di = -(a1 * s1 + a2 * s2);
      total += 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
    }
    return total;
  });
}
export const MAX_UNITS = 16;

let unitCounter = 0;
const newUnitId = () => `u${Date.now().toString(36)}${unitCounter++}`;

export function newUnit(kind) {
  const unit = { id: kind === "eq" ? "eq" : newUnitId(), kind, on: true };
  for (const k of UNITS[kind].knobs) unit[k.key] = k.value;
  for (const p of UNITS[kind].picks || []) unit[p.key] = p.value;
  return unit;
}

/** The rack. A preset written before the limiter became an effect gets its limiter (and its
 *  output gain, if it had any) appended from the old fields, as it sounded. */
export function rackOf(data) {
  if (!data) return [];
  const base = data.rack ? data.rack : data.bands?.length ? [{ id: "eq", kind: "eq", on: true }] : [];
  if ((data.rack_v ?? 0) >= 2) return base;
  const lim = data.limiter || { on: false };
  const out = !lim.on ? [...base] : [...base, {
    id: "limiter", kind: "limiter", on: true,
    threshold: lim.threshold ?? -6, ceiling: lim.ceiling ?? -0.3, attack: lim.attack ?? 5, release: lim.release ?? 120,
  }];
  if (data.gain) out.push({ id: "gain", kind: "gain", on: true, db: data.gain });
  return out;
}

/** A knob's value, always inside its range: the servers keep a chain's numbers as they come
 *  (they check its shape only), so this is the one place a range is enforced. */
export const valueOf = (unit, key) => {
  const knob = UNITS[unit.kind]?.knobs.find((k) => k.key === key);
  const v = unit[key];
  if (typeof v !== "number" || !Number.isFinite(v)) return knob?.value ?? 0;
  return knob ? Math.min(knob.max, Math.max(knob.min, v)) : v;
};

const fmt = (n, unit) =>
  `${Math.abs(n) >= 100 || Number.isInteger(n) ? Math.round(n) : n.toFixed(1)}${unit === ":1" ? ":1" : unit === "%" ? "%" : " " + unit}`;

export function summary(unit, data) {
  const v = (k) => valueOf(unit, k);
  switch (unit.kind) {
    case "eq": { const n = (data.bands || []).length; return n ? `${n} band${n === 1 ? "" : "s"}` : "flat"; }
    case "comp": return `${fmt(v("threshold"), "dB")} · ${fmt(v("ratio"), ":1")}`;
    case "drive": return `${fmt(v("amount"), "%")} drive`;
    case "softclip": return `${fmt(v("ceiling"), "dB")} ceiling`;
    case "keyfilter": return `${NOTE_NAMES[clamp(Math.round(Number(unit.key) || 0), 0, 11)]} ${unit.scale || "major"} · −${fmt(v("amount"), "dB")}`;
    case "ringmod": return unit.sync && unit.sync !== "off" ? `${unit.sync} sync` : fmt(v("freq"), "Hz");
    case "delay": return `${fmt(v("time"), "ms")} · ${fmt(v("mix"), "%")} wet`;
    case "reverb": return `${fmt(v("size"), "s")} · ${fmt(v("mix"), "%")} wet`;
    case "width": return fmt(v("width"), "%");
    case "gain": return `${v("db") > 0 ? "+" : ""}${fmt(v("db"), "dB")}`;
    case "limiter": return `${fmt(v("ceiling"), "dB")} ceiling`;
    case "autotune": {
      const scale = unit.scale === "major" || unit.scale === "minor" ? unit.scale : "chromatic";
      return scale === "chromatic" ? "every note" : `${NOTE_NAMES[clamp(Math.round(Number(unit.key) || 0), 0, 11)]} ${scale}`;
    }
    case "lfo": return `${unit.target === "pan" ? "pan" : unit.target === "filter" ? "filter" : "volume"} · ${unit.sync && unit.sync !== "off" ? unit.sync : fmt(v("rate"), "Hz")}`;
    case "sc": return `${fmt(v("depth"), "%")} · ${fmt(v("threshold"), "dB")}`;
    case "scmb": return `${fmt(v("low"), "%")} / ${fmt(v("mid"), "%")} / ${fmt(v("high"), "%")}${v("detail") > 3 ? ` · ${v("detail")} bands` : ""}`;
    case "sidechain": return unit.dir === "voice" ? "ducks the render" : "ducked by the render";
    default: return "";
  }
}

/** What has to be rewired for: which units, in what order, which are on, and the equaliser's
 *  band list. Anything else is numbers, set on the running nodes. */
export function shapeOf(data) {
  const units = data.bypass ? [] : rackOf(data).filter((u) => u.on);
  return JSON.stringify([units.map((u) => [u.id, u.kind]),
    (data.bands || []).map((b) => [b.id, b.type, b.on])]);
}

// ── building ────────────────────────────────────────────────────────────────

export const dbToGain = (db) => Math.pow(10, db / 20);

/** A wet/dry pair around some processing: input splits, the two come back together. */
function blend(ctx) {
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  input.connect(dry); dry.connect(output); wet.connect(output);
  return {
    input, output, dry, wet, nodes: [input, output, dry, wet],
    mix(pct) { const m = clamp(pct, 0, 100) / 100; dry.gain.value = Math.cos(m * Math.PI / 2); wet.gain.value = Math.sin(m * Math.PI / 2); },
  };
}

/** The same tail every time for the same decay: a fixed seed, so an offline bounce and the
 *  live deck convolve with an identical impulse. */
export function rackImpulse(ctx, seconds) {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * clamp(seconds, 0.1, 10)));
  const buffer = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);
    let seed = 0x9e3779b9 ^ (ch * 0x85ebca6b);
    for (let i = 0; i < length; i++) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      const noise = ((seed >>> 0) / 4294967296) * 2 - 1;
      // An exponential decay to -60 dB at the given time, with a 4 ms fade in.
      const env = Math.exp(-6.9 * i / length) * Math.min(1, i / (rate * 0.004));
      out[i] = noise * env;
    }
  }
  return buffer;
}

export function driveCurve(amount) {
  const k = 1 + clamp(amount, 0, 100) * 0.4;
  const n = 2048, curve = new Float32Array(n);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(k * x) / norm; }
  return curve;
}

/** The Softclipper's transfer function. Linear up to the knee's start, then a tanh that settles on the ceiling
 *  and never passes it. knee 0 is a hard clip, 100 starts bending at once. */
export function softclip(x, driveDb, ceilingDb, knee) {
  const c = dbToGain(ceilingDb), t = c * (1 - clamp(knee, 0, 100) / 100);
  const v = Math.abs(x) * dbToGain(driveDb);
  let y;
  if (v <= t) y = v;
  else if (c - t < 1e-6) y = c;
  else y = t + (c - t) * Math.tanh((v - t) / (c - t));
  return x < 0 ? -y : y;
}

export function softclipCurve(driveDb, ceilingDb, knee) {
  const n = 2048, curve = new Float32Array(n);
  for (let i = 0; i < n; i++) curve[i] = softclip((i / (n - 1)) * 2 - 1, driveDb, ceilingDb, knee);
  return curve;
}

/** The LFO's rate in Hz: its own number, or one note value (or a bar) of the tempo when synced. */
export function lfoHz(unit, bpm) {
  const m = /^1\/(1|2|4|8|16)$/.exec(String(unit.sync || ""));
  if (!m) return valueOf(unit, "rate");
  const b = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  return clamp((b / 60) * (Number(m[1]) / 4), 0.01, 100);
}

/** The ring modulator's carrier in Hz: its own number, or one note value of the tempo when synced. */
export function ringHz(unit, bpm) {
  const m = /^1\/(4|8|16|32|64)$/.exec(String(unit.sync || ""));
  const den = m ? Number(m[1]) : 0;
  if (!den) return valueOf(unit, "freq");
  const b = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  return clamp((b / 60) * (den / 4), 0.01, 20000);
}

export function buildUnit(ctx, unit, data) {
  switch (unit.kind) {
    case "eq": {
      const input = ctx.createGain();
      const filters = [];
      for (const band of data.bands || []) {
        if (!band.on) continue;
        const f = ctx.createBiquadFilter();
        f.type = band.type; f._id = band.id;
        filters.push(f);
      }
      let node = input;
      for (const f of filters) { node.connect(f); node = f; }
      const set = (_u, d) => {
        for (const band of d.bands || []) {
          const f = filters.find((x) => x._id === band.id);
          if (!f) continue;
          f.frequency.value = clamp(band.freq, 10, ctx.sampleRate / 2 - 100);
          f.Q.value = band.q;
          f.gain.value = band.gain;
        }
      };
      set(unit, data);
      return { input, output: node, nodes: [input, ...filters], set };
    }
    case "comp": {
      const comp = ctx.createDynamicsCompressor(), makeup = ctx.createGain();
      comp.connect(makeup);
      const set = (u) => {
        comp.threshold.value = clamp(valueOf(u, "threshold"), -100, 0);
        comp.ratio.value = clamp(valueOf(u, "ratio"), 1, 20);
        comp.attack.value = clamp(valueOf(u, "attack") / 1000, 0, 1);
        comp.release.value = clamp(valueOf(u, "release") / 1000, 0, 1);
        comp.knee.value = clamp(valueOf(u, "knee"), 0, 40);
        makeup.gain.value = dbToGain(valueOf(u, "makeup"));
      };
      set(unit);
      return { input: comp, output: makeup, nodes: [comp, makeup], set, reduction: () => Math.abs(comp.reduction || 0) };
    }
    case "limiter": {
      // Hard knee, steep ratio; the makeup brings what it holds at the threshold back up to
      // the ceiling, so the ceiling line is where the loudest part ends up.
      const comp = ctx.createDynamicsCompressor(), makeup = ctx.createGain();
      comp.connect(makeup);
      const set = (u) => {
        const threshold = clamp(valueOf(u, "threshold"), -60, 0);
        const ceiling = clamp(valueOf(u, "ceiling"), -30, 0);
        comp.knee.value = 0; comp.ratio.value = 20;
        comp.threshold.value = threshold;
        comp.attack.value = clamp(valueOf(u, "attack") / 1000, 0, 0.1);
        comp.release.value = clamp(valueOf(u, "release") / 1000, 0.001, 1);
        makeup.gain.value = dbToGain(ceiling - threshold);
      };
      set(unit);
      return { input: comp, output: makeup, nodes: [comp, makeup], set, reduction: () => Math.abs(comp.reduction || 0) };
    }
    case "drive": {
      const b = blend(ctx), shaper = ctx.createWaveShaper(), out = ctx.createGain();
      shaper.oversample = "4x";
      b.input.connect(shaper); shaper.connect(b.wet); b.output.connect(out);
      let last = -1;
      const set = (u) => {
        const amount = valueOf(u, "amount");
        if (amount !== last) { shaper.curve = driveCurve(amount); last = amount; }
        b.mix(valueOf(u, "mix"));
        out.gain.value = dbToGain(valueOf(u, "output"));
      };
      set(unit);
      return { input: b.input, output: out, nodes: [...b.nodes, shaper, out], set };
    }
    case "softclip": {
      const b = blend(ctx), shaper = ctx.createWaveShaper();
      shaper.oversample = "4x";
      b.input.connect(shaper); shaper.connect(b.wet);
      let last = "";
      const set = (u) => {
        const d = valueOf(u, "drive"), c = valueOf(u, "ceiling"), k = valueOf(u, "knee");
        const key = d + "/" + c + "/" + k;
        if (key !== last) { shaper.curve = softclipCurve(d, c, k); last = key; }
        b.mix(valueOf(u, "mix"));
      };
      set(unit);
      return { input: b.input, output: b.output, nodes: [...b.nodes, shaper], set };
    }
    case "ringmod": {
      const b = blend(ctx), ring = ctx.createGain(), carrier = ctx.createOscillator(), lfo = ctx.createOscillator(), lfoGain = ctx.createGain();
      ring.gain.value = 0;
      carrier.type = "sine"; lfo.type = "sine";
      carrier.connect(ring.gain); lfo.connect(lfoGain); lfoGain.connect(carrier.frequency);
      b.input.connect(ring); ring.connect(b.wet);
      carrier.start(); lfo.start();
      const set = (u, d) => {
        const hz = ringHz(u, d && d.bpm);
        carrier.frequency.value = hz;
        lfo.frequency.value = valueOf(u, "rate");
        lfoGain.gain.value = hz * valueOf(u, "depth") / 100;
        b.mix(valueOf(u, "mix"));
      };
      set(unit, data);
      const stop = () => { for (const o of [carrier, lfo]) { try { o.stop(); } catch { /* already stopped */ } } };
      return { input: b.input, output: b.output, nodes: [...b.nodes, ring, carrier, lfo, lfoGain], set, stop };
    }
    case "keyfilter": {
      // KF_MOST bells in a row, made once; a change of key or scale moves them, and the spare ones sit at 0 dB
      const input = ctx.createGain(), bells = Array.from({ length: KF_MOST }, () => ctx.createBiquadFilter());
      let prev = input;
      for (const b of bells) { b.type = "peaking"; b.gain.value = 0; prev.connect(b); prev = b; }
      const set = (u) => {
        const cuts = keyFilterNotes(u.key, u.scale, valueOf(u, "top")), q = centsQ(valueOf(u, "width")), g = -clamp(valueOf(u, "amount"), 0, 48);
        bells.forEach((b, i) => {
          if (i < cuts.length) { b.frequency.value = Math.min(cuts[i], ctx.sampleRate / 2 - 100); b.Q.value = q; b.gain.value = g; }
          else b.gain.value = 0;
        });
      };
      set(unit);
      return { input, output: prev, nodes: [input, ...bells], set };
    }
    case "delay": {
      const b = blend(ctx), delay = ctx.createDelay(2.5), feedback = ctx.createGain(), tone = ctx.createBiquadFilter();
      tone.type = "lowpass";
      b.input.connect(delay); delay.connect(tone); tone.connect(feedback); feedback.connect(delay); tone.connect(b.wet);
      const set = (u) => {
        delay.delayTime.value = clamp(valueOf(u, "time") / 1000, 0.001, 2.4);
        feedback.gain.value = clamp(valueOf(u, "feedback"), 0, 90) / 100;
        tone.frequency.value = clamp(valueOf(u, "tone"), 200, ctx.sampleRate / 2 - 100);
        b.mix(valueOf(u, "mix"));
      };
      set(unit);
      return { input: b.input, output: b.output, nodes: [...b.nodes, delay, feedback, tone], set };
    }
    case "reverb": {
      const b = blend(ctx), pre = ctx.createDelay(0.5), conv = ctx.createConvolver(), tone = ctx.createBiquadFilter();
      tone.type = "lowpass";
      b.input.connect(pre); pre.connect(conv); conv.connect(tone); tone.connect(b.wet);
      let size = -1;
      const set = (u) => {
        const s = Math.round(valueOf(u, "size") * 10) / 10;
        if (s !== size) { conv.buffer = rackImpulse(ctx, s); size = s; }
        pre.delayTime.value = clamp(valueOf(u, "predelay") / 1000, 0, 0.45);
        tone.frequency.value = clamp(valueOf(u, "tone"), 200, ctx.sampleRate / 2 - 100);
        b.mix(valueOf(u, "mix"));
      };
      set(unit);
      return { input: b.input, output: b.output, nodes: [...b.nodes, pre, conv, tone], set };
    }
    case "width": {
      // Mid and side: L = M + wS, R = M - wS, with M = (L+R)/2 and S = (L-R)/2.
      const input = ctx.createGain(), split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
      const lToL = ctx.createGain(), rToL = ctx.createGain(), lToR = ctx.createGain(), rToR = ctx.createGain();
      input.channelCount = 2; input.channelCountMode = "explicit"; input.channelInterpretation = "speakers";
      input.connect(split);
      split.connect(lToL, 0); split.connect(rToL, 1); split.connect(lToR, 0); split.connect(rToR, 1);
      lToL.connect(merge, 0, 0); rToL.connect(merge, 0, 0); lToR.connect(merge, 0, 1); rToR.connect(merge, 0, 1);
      const set = (u) => {
        const w = clamp(valueOf(u, "width"), 0, 200) / 100;
        lToL.gain.value = (1 + w) / 2; rToL.gain.value = (1 - w) / 2;
        lToR.gain.value = (1 - w) / 2; rToR.gain.value = (1 + w) / 2;
      };
      set(unit);
      return { input, output: merge, nodes: [input, split, merge, lToL, rToL, lToR, rToR], set };
    }
    case "lfo": {
      // input -> low pass -> panner -> amp -> output; one oscillator moves the chosen one's parameter.
      const input = ctx.createGain(), filt = ctx.createBiquadFilter(), pan = ctx.createStereoPanner(), amp = ctx.createGain();
      const osc = ctx.createOscillator(), depth = ctx.createGain();
      filt.type = "lowpass"; filt.frequency.value = ctx.sampleRate / 2 - 100;
      input.connect(filt); filt.connect(pan); pan.connect(amp);
      osc.connect(depth); osc.start();
      let on = null;
      const set = (u, d) => {
        const target = u.target === "pan" || u.target === "filter" ? u.target : "volume";
        const dp = valueOf(u, "depth") / 100;
        osc.type = ["sine", "triangle", "square", "sawtooth"].includes(u.shape) ? u.shape : "sine";
        osc.frequency.value = lfoHz(u, d && d.bpm);
        if (on !== target) {
          try { depth.disconnect(); } catch { /* not connected yet */ }
          filt.frequency.value = ctx.sampleRate / 2 - 100; pan.pan.value = 0; amp.gain.value = 1;
          depth.connect(target === "pan" ? pan.pan : target === "filter" ? filt.frequency : amp.gain);
          on = target;
        }
        if (target === "volume") { amp.gain.value = 1 - dp / 2; depth.gain.value = dp / 2; }
        else if (target === "pan") depth.gain.value = dp;
        else { const c = clamp(valueOf(u, "cutoff"), 100, ctx.sampleRate / 2 - 100); filt.frequency.value = c; depth.gain.value = c * 0.9 * dp; }
      };
      set(unit, data);
      const stop = () => { try { osc.stop(); } catch { /* already stopped */ } };
      return { input, output: amp, nodes: [input, filt, pan, amp, osc, depth], set, stop };
    }
    case "sc":
    case "scmb":
    case "autotune":
    case "sidechain": {
      // No live unit: vocals.svelte.ts renders these into the take. Live, the sound passes.
      const g = ctx.createGain();
      return { input: g, output: g, nodes: [g], set: () => {} };
    }
    case "gain":
    default: {
      const g = ctx.createGain();
      const set = (u) => { g.gain.value = dbToGain(clamp(valueOf(u, "db"), -48, 24)); };
      set(unit);
      return { input: g, output: g, nodes: [g], set };
    }
  }
}

// ── equaliser ───────────────────────────────────────────────────────────────

export const F_MIN = 20, F_MAX = 22000;
const DECADES = Math.log10(F_MAX / F_MIN);
export const GRID_F = [30, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000, 20000];
export const LABEL_F = { 100: "100", 1000: "1k", 10000: "10k" };

/** dB shown above and below the centre line, as the range pills offer them. */
export const RANGES = [12, 18, 24, 30];
export const DEFAULT_RANGE = 18;

export const TYPE_LABEL = {
  peaking: "Bell", lowshelf: "Low shelf", highshelf: "High shelf",
  // A high pass filter removes the lows, so it is the Low cut.
  lowpass: "High cut", highpass: "Low cut", notch: "Notch", bandpass: "Band",
  allpass: "All pass",
};
/** The types a band can be, in menu order. */
export const BAND_TYPES = ["peaking", "lowshelf", "highshelf", "lowpass", "highpass", "notch", "bandpass"];

/** These have no gain, so their node sits on the centre line and dragging moves only frequency. */
export const GAINLESS = new Set(["lowpass", "highpass", "notch", "bandpass"]);
export const isGainless = (type) => GAINLESS.has(type);

// The gain axis keeps this much of the height clear at top and bottom.
const PAD = 12;

export const freqToX = (f, width) => (Math.log10(clamp(f, F_MIN, F_MAX) / F_MIN) / DECADES) * width;
export const xToFreq = (x, width) => F_MIN * Math.pow(10, (clamp(x, 0, width) / width) * DECADES);
export const gainToY = (g, height, range) => height / 2 - (g / range) * (height / 2 - PAD);
export const yToGain = (y, height, range) => ((height / 2 - y) / (height / 2 - PAD)) * range;

/** The band whose node is nearest the point, within `radius` pixels. */
export function bandAt(bands, x, y, size, range, radius = 14) {
  let best = null, bestDist = radius;
  for (const band of bands) {
    const dx = freqToX(band.freq, size.width) - x;
    const dy = gainToY(isGainless(band.type) ? 0 : band.gain, size.height, range) - y;
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) { best = band; bestDist = dist; }
  }
  return best;
}

let bandCounter = 1;
/** An id no other band has, within this tab or across sessions. */
export const newId = () => `b${Date.now().toString(36)}${bandCounter++}`;

const tenth = (n) => Math.round(n * 10) / 10;

/** A band as the Add buttons make it: a sensible starting frequency for its type. */
export function newBand(type = "peaking") {
  return {
    id: newId(), type,
    freq: type === "highpass" ? 80 : type === "lowpass" ? 12000 : 1000,
    gain: 0, q: type === "peaking" ? 1.2 : 0.7, on: true,
  };
}

/** A bell placed where the pointer went down, so one gesture places it and the same motion can drag it. */
export function bandAtPoint(x, y, size, range) {
  return {
    id: newId(), type: "peaking",
    freq: tenth(clamp(xToFreq(x, size.width), F_MIN, F_MAX)),
    gain: tenth(clamp(yToGain(y, size.height, range), -range, range)),
    q: 1.2, on: true,
  };
}

/** Most bands an equaliser holds (as jriter/modules/sound.py). */
export const MAX_BANDS = 24;

/** Whatever a file holds, as bands Web Audio will accept. Matches jriter/modules/sound.py normalise(). */
export function cleanBands(list) {
  const num = (v, a, b, d) => { const n = typeof v === "number" ? v : parseFloat(v); return Number.isFinite(n) ? clamp(n, a, b) : d; };
  const out = [];
  for (const x of (Array.isArray(list) ? list : []).slice(0, MAX_BANDS)) {
    if (!x || typeof x !== "object" || Array.isArray(x)) continue;
    out.push({
      id: x.id ? String(x.id) : "b" + (out.length + 1),
      type: BAND_TYPES.includes(x.type) ? x.type : "peaking",
      freq: num(x.freq, 10, 22000, 1000), gain: num(x.gain, -30, 30, 0), q: num(x.q, 0.05, 30, 1),
      on: x.on !== false,
    });
  }
  return out;
}

// ── a vocal take's chain ────────────────────────────────────────────────────
//
// A take keeps its effects as a list of { id, type, on, ...knobs } (the DAW mixer's shape), the
// EQ as { id: "eq", type: "eq", on, bands }. type is a UNITS kind, autotune and sidechain
// included. Takes from before that (no id on an effect) had a fixed EQ (lowcut, low, mid, high),
// a limiter and the two vocal kinds; takeChainOf reads them as what they sounded like.

const finite = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

/** An old take EQ (low cut, 200 Hz shelf, one bell, 8 kHz shelf) as the bands that sound the same. */
export function oldVocalEqBands(e, prefix = "") {
  const bands = [];
  // Ids from the position, not the clock: an old take converts again on every load, and the same
  // ids keep its render from going stale each time.
  const band = (type, freq, gain, q) => bands.push({ id: `${prefix}b${bands.length + 1}`, type, freq, gain, q, on: true });
  if (finite(e.lowcut, 0) > 20) band("highpass", finite(e.lowcut, 80), 0, 0.7);
  if (finite(e.low, 0)) band("lowshelf", 200, finite(e.low, 0), 0.7);
  if (finite(e.mid, 0)) band("peaking", finite(e.midFreq, 2500), finite(e.mid, 0), finite(e.midQ, 1));
  if (finite(e.high, 0)) band("highshelf", 8000, finite(e.high, 0), 0.7);
  return bands;
}

/** Any take's chain, old or new, as the list described above. Running it twice changes nothing. */
export function takeChainOf(chain) {
  const out = [];
  let eq = null;
  const list = Array.isArray(chain) ? chain : [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || typeof e !== "object" || !UNITS[e.type]) continue;
    const old = typeof e.id !== "string" || !e.id;
    const on = e.on !== false;
    if (e.type === "eq") {
      const bands = old && !Array.isArray(e.bands) ? oldVocalEqBands(e, `v${i}`) : cleanBands(e.bands);
      if (eq) { eq.bands = cleanBands([...eq.bands, ...bands]); continue; }
      eq = { id: "eq", type: "eq", on, bands };
      out.push(eq);
      continue;
    }
    const { kind: _k, ...fields } = e;
    const u = { ...fields, id: old ? `v${i}${e.type}` : e.id, type: e.type, on };
    if (old && e.type === "limiter") {
      // The old take limiter: 2 ms attack, the same knee and ratio as this one.
      u.threshold = finite(e.threshold, -12); u.ceiling = finite(e.ceiling, -1);
      u.release = finite(e.release, 120); u.attack = finite(e.attack, 2);
    }
    for (const k of UNITS[e.type].knobs) if (typeof u[k.key] !== "number" || !Number.isFinite(u[k.key])) u[k.key] = k.value;
    for (const p of UNITS[e.type].picks || []) if (typeof p.value === "number" && typeof u[p.key] === "string") u[p.key] = Number(u[p.key]);
    for (const p of UNITS[e.type].picks || []) if (!p.options.some(([v]) => v === u[p.key])) u[p.key] = p.value;
    out.push(u);
  }
  return out.slice(0, MAX_UNITS);
}

/** Add and keep the list in frequency order. */
export function addBand(bands, band) {
  bands.push(band);
  bands.sort((a, b) => a.freq - b.freq);
  return bands;
}

/** Move a band to where a drag has got to. Gainless types keep their gain. */
export function dragBand(band, x, y, size, range) {
  band.freq = tenth(clamp(xToFreq(x, size.width), F_MIN, F_MAX));
  if (!isGainless(band.type)) band.gain = tenth(clamp(yToGain(y, size.height, range), -range, range));
}

/** Q after one wheel notch: tighter on scroll up, wider on scroll down. */
export const qFromWheel = (q, deltaY) => Math.round(clamp(q * Math.exp(-deltaY * 0.0016), 0.05, 30) * 100) / 100;

/** Half width of a band's reach, in octaves, for the shading behind the selected node. */
export const qReach = (q) => Math.max(0.08, 1 / Math.max(q, 0.1));
export const reachSpan = (freq, q) => {
  const half = qReach(q);
  return [freq / Math.pow(2, half), freq * Math.pow(2, half)];
};

/** An analyser byte is already a dB scale, so it only needs mapping into the panel. */
export const spectrumY = (byte, height) => height - (byte / 255) * height * 0.92;

/** The analyser bins as x,y pairs inside F_MIN..F_MAX, ready for lineTo. */
export function spectrumPoints(bins, sampleRate, width, height) {
  const out = [];
  const nyquist = sampleRate / 2;
  for (let i = 1; i < bins.length; i++) {
    const f = (i / bins.length) * nyquist;
    if (f < F_MIN) continue;
    if (f > F_MAX) break;
    out.push([freqToX(f, width), spectrumY(bins[i], height)]);
  }
  return out;
}

/** A response in dB to y, clamped so a wild band cannot draw off the panel. */
export const curveY = (db, height, range) => gainToY(clamp(db, -range * 1.4, range * 1.4), height, range);

/** Spacing of the dB gridlines. */
export const gridSteps = (range) => (range >= 24 ? 12 : 6);

export function fmtHz(f) {
  if (f >= 10000) return `${(f / 1000).toFixed(1)}k`;
  if (f >= 1000) return `${(f / 1000).toFixed(2)}k`;
  return `${Math.round(f)}`;
}

/** Magnitude in dB of a set of bands at the given frequencies (a Float32Array). The filters
 *  made here are never connected, so a curve can be drawn without disturbing playback.
 *  `ctx` is any audio context; with none, or with bypass, the curve is flat. */
export function responseOf(ctx, bands, frequencies, bypass = false) {
  const out = new Float32Array(frequencies.length);
  if (!ctx || bypass) return out;
  const total = new Float32Array(frequencies.length).fill(1);
  const mag = new Float32Array(frequencies.length);
  const phase = new Float32Array(frequencies.length);
  const nyquist = ctx.sampleRate / 2;
  for (const band of bands || []) {
    if (!band.on) continue;
    const filter = ctx.createBiquadFilter();
    filter.type = band.type;
    filter.frequency.value = clamp(band.freq, 10, nyquist - 100);
    filter.Q.value = clamp(band.q, 0.05, 30);
    filter.gain.value = clamp(band.gain, -30, 30);
    filter.getFrequencyResponse(frequencies, mag, phase);
    for (let i = 0; i < total.length; i++) total[i] *= mag[i];
  }
  for (let i = 0; i < total.length; i++) out[i] = 20 * Math.log10(total[i] || 1e-6);
  return out;
}

// ── limiter ─────────────────────────────────────────────────────────────────

export const DB_MIN = -36, DB_MAX = 0;
/** How many frames of gain reduction the trace holds. */
export const HISTORY = 240;
/** The gain reduction trace's full scale, in dB. */
export const REDUCTION_MAX_DB = 12;

/** What a new preset's limiter holds. Matches the server's default. */
export const DEFAULT_LIMITER = { on: false, threshold: -6, ceiling: -0.3, release: 120, attack: 5 };

/** The two numbers that are not drawn as lines: [key, label, min, max, step, unit]. */
export const LIMITER_KNOBS = [
  ["attack", "Attack", 0, 100, 1, "ms"],
  ["release", "Release", 1, 1000, 1, "ms"],
];

/** The preset's output trim, in dB. */
export const GAIN_TRIM = { min: -12, max: 12, step: 0.1 };

export const dbToX = (db, width) => ((clamp(db, DB_MIN, DB_MAX) - DB_MIN) / (DB_MAX - DB_MIN)) * width;
export const xToDb = (x, width) => DB_MIN + (clamp(x, 0, width) / width) * (DB_MAX - DB_MIN);

/** Threshold and ceiling with the defaults filled in where the preset has none. */
export const limiterValues = (limiter) => ({
  threshold: limiter?.threshold === undefined ? DEFAULT_LIMITER.threshold : limiter.threshold,
  ceiling: limiter?.ceiling === undefined ? DEFAULT_LIMITER.ceiling : limiter.ceiling,
});

/** Which of the two lines a press at x landed on, within `radius` pixels, or null. */
export function limiterLineAt(limiter, x, width, radius = 16) {
  const v = limiterValues(limiter);
  let best = null, bestDist = radius;
  for (const name of ["threshold", "ceiling"]) {
    const distance = Math.abs(dbToX(v[name], width) - x);
    if (distance < bestDist) { best = name; bestDist = distance; }
  }
  return best;
}

/** Write a dragged line's value, rounded to a tenth and held inside the engine's ranges
 *  (threshold -60..0, ceiling -30..0). */
export function setLimiterLine(limiter, which, db) {
  const value = tenth(db);
  if (which === "threshold") limiter.threshold = clamp(value, -60, 0);
  else limiter.ceiling = clamp(value, -30, 0);
}

/** A scrolling record of how hard the limiter has been working. Push one value a frame;
 *  read oldest to newest with at(i). */
export class ReductionHistory {
  constructor() { this.values = new Float32Array(HISTORY); this.head = 0; }
  push(db) { this.values[this.head] = db; this.head = (this.head + 1) % HISTORY; }
  /** i = 0 is the oldest of HISTORY frames. */
  at(i) { return this.values[(this.head + i) % HISTORY]; }
  get length() { return HISTORY; }
}
