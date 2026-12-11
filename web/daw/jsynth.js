// jsynth.js: the JR!TER synth, an instrument whose every setting is plain JSON in the track.
//
// A track plays it when track.instrument is "jsynth"; its settings sit in track.synth. The song
// file keeps them as text (midi.js), so you can read and edit them with any tool and open the song
// again in the DAW. The editor is ui/src/views/daw/Jsynth.svelte, beside the sampler in the Browser.
//
//   track.synth = {
//     name:   "Velvet pad",                 the label the sound picker shows
//     osc:    [ { wave, oct, detune, level }, x3 ]   oscillators 1 to 3 (always three; level 0 = silent)
//               wave   "sine" | "triangle" | "square" | "saw"
//               oct    -3..3 octaves from the note       detune  -100..100 cents      level  0..1
//     unison: { voices 1..7, spread 0..100 }  every oscillator becomes this many copies, spread
//               across +-spread cents (the sound gets wider and louder-sounding, not louder)
//     noise:  0..1                            white noise mixed in
//     filter: { type, cutoff, res, env }
//               type   "lowpass" | "highpass" | "bandpass"
//               cutoff 20..20000 Hz              res 0.1..20 (Q)
//               env    -1..1  how far the filter envelope moves the cutoff (1 = 6 octaves up at its peak)
//     amp:    { a, d, s, r }   the volume envelope: attack, decay, release in seconds
//                              (a 0..5, d 0..5, r 0..10), sustain 0..1
//     fenv:   { a, d, s, r }   the filter envelope, same ranges
//     lfo:    { wave, rate, depth, to }
//               wave   "sine" | "triangle" | "square" | "saw"      rate 0.05..20 Hz      depth 0..1
//               to     "off" | "pitch" (depth 1 = +-200 cents) | "cutoff" (depth 1 = +-2 octaves)
//                      | "amp" (depth 1 = full tremolo)
//     glide:  0..2 seconds a note slides from the previous note on the track (0 = no slide)
//     mono:   true = one voice at a time (a new note cuts the old one), false = chords (poly)
//   }
//
// Anything missing or out of range is filled in or clamped by cleanJsynth, so a hand-edited file
// never breaks the song. Six starting sounds are in PRESETS.
//
//   cleanJsynth(x)          a complete, clamped settings object (a fresh copy)
//   PRESETS, presetSynth(n) the six starting sounds; presetSynth gives a deep copy by name
//   PARAMS                  every setting as the editor shows it: { group, path, label, kind, min, max, step, unit }
//   getAt(s, path), setAt(s, path, v)   read or write a dotted path such as "osc.1.level" (setAt returns s)
//   createJsynth(ctx)       { playNote(settings, { pitch, time, length, velocity }, dest, key): end time }
//                           key (the track object) is what mono and glide remember the last note by

import { bendParam } from "./glide.js";
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d, lo, hi) => clamp(Number.isFinite(+v) && v !== null && v !== "" && v !== true && v !== false ? +v : d, lo, hi);
const pick = (v, list, d) => (list.includes(v) ? v : d);

export const WAVES = ["sine", "triangle", "square", "saw"];
export const FILTERS = ["lowpass", "highpass", "bandpass"];
export const LFO_TO = ["off", "pitch", "cutoff", "amp"];

const OSC_DEFAULT = [
  { wave: "saw", oct: 0, detune: 0, level: 0.8 },
  { wave: "saw", oct: 0, detune: 0, level: 0 },
  { wave: "square", oct: -1, detune: 0, level: 0 },
];

export const JSYNTH_DEFAULT = {
  name: "JR!TER synth",
  osc: OSC_DEFAULT,
  unison: { voices: 1, spread: 15 },
  noise: 0,
  filter: { type: "lowpass", cutoff: 4000, res: 1, env: 0 },
  amp: { a: 0.01, d: 0.2, s: 0.7, r: 0.3 },
  fenv: { a: 0.01, d: 0.3, s: 0.3, r: 0.3 },
  lfo: { wave: "sine", rate: 5, depth: 0, to: "off" },
  glide: 0,
  mono: false,
};

function cleanEnv(e, d) {
  e = e && typeof e === "object" ? e : {};
  return { a: num(e.a, d.a, 0, 5), d: num(e.d, d.d, 0, 5), s: num(e.s, d.s, 0, 1), r: num(e.r, d.r, 0, 10) };
}

export function cleanJsynth(x) {
  const D = JSYNTH_DEFAULT;
  x = x && typeof x === "object" ? x : {};
  const osc = Array.isArray(x.osc) ? x.osc : [];
  const u = x.unison && typeof x.unison === "object" ? x.unison : {};
  const f = x.filter && typeof x.filter === "object" ? x.filter : {};
  const l = x.lfo && typeof x.lfo === "object" ? x.lfo : {};
  return {
    name: typeof x.name === "string" && x.name.trim() ? x.name.trim().slice(0, 40) : D.name,
    osc: D.osc.map((d, i) => {
      const o = osc[i] && typeof osc[i] === "object" ? osc[i] : {};
      return { wave: pick(o.wave, WAVES, d.wave), oct: Math.round(num(o.oct, d.oct, -3, 3)), detune: num(o.detune, d.detune, -100, 100), level: num(o.level, d.level, 0, 1) };
    }),
    unison: { voices: Math.round(num(u.voices, D.unison.voices, 1, 7)), spread: num(u.spread, D.unison.spread, 0, 100) },
    noise: num(x.noise, D.noise, 0, 1),
    filter: { type: pick(f.type, FILTERS, D.filter.type), cutoff: num(f.cutoff, D.filter.cutoff, 20, 20000), res: num(f.res, D.filter.res, 0.1, 20), env: num(f.env, D.filter.env, -1, 1) },
    amp: cleanEnv(x.amp, D.amp),
    fenv: cleanEnv(x.fenv, D.fenv),
    lfo: { wave: pick(l.wave, WAVES, D.lfo.wave), rate: num(l.rate, D.lfo.rate, 0.05, 20), depth: num(l.depth, D.lfo.depth, 0, 1), to: pick(l.to, LFO_TO, D.lfo.to) },
    glide: num(x.glide, D.glide, 0, 2),
    mono: x.mono === true,
  };
}

const O = (wave, oct, detune, level) => ({ wave, oct, detune, level });
const raw = [
  { name: "Velvet pad", osc: [O("saw", 0, -7, 0.6), O("saw", 0, 7, 0.6), O("triangle", -1, 0, 0.5)], unison: { voices: 3, spread: 18 }, noise: 0,
    filter: { type: "lowpass", cutoff: 1500, res: 1.2, env: 0.25 }, amp: { a: 0.6, d: 0.8, s: 0.8, r: 1.4 }, fenv: { a: 0.9, d: 1, s: 0.5, r: 1.2 },
    lfo: { wave: "sine", rate: 0.3, depth: 0.2, to: "cutoff" }, glide: 0, mono: false },
  { name: "Glass pluck", osc: [O("triangle", 0, 0, 0.8), O("sine", 1, 5, 0.5), O("sine", 0, 0, 0)], unison: { voices: 1, spread: 10 }, noise: 0,
    filter: { type: "lowpass", cutoff: 1200, res: 2, env: 0.7 }, amp: { a: 0.002, d: 0.5, s: 0, r: 0.4 }, fenv: { a: 0.002, d: 0.3, s: 0, r: 0.3 },
    lfo: { wave: "sine", rate: 5, depth: 0, to: "off" }, glide: 0, mono: false },
  { name: "Rubber bass", osc: [O("square", 0, 0, 0.6), O("sine", -1, 0, 0.9), O("saw", 0, 4, 0.2)], unison: { voices: 1, spread: 10 }, noise: 0,
    filter: { type: "lowpass", cutoff: 300, res: 3, env: 0.5 }, amp: { a: 0.004, d: 0.25, s: 0.7, r: 0.12 }, fenv: { a: 0.004, d: 0.2, s: 0.2, r: 0.15 },
    lfo: { wave: "sine", rate: 5, depth: 0, to: "off" }, glide: 0.06, mono: true },
  { name: "Neon lead", osc: [O("saw", 0, 0, 0.6), O("saw", 0, 0, 0.4), O("square", 1, 0, 0.12)], unison: { voices: 3, spread: 14 }, noise: 0,
    filter: { type: "lowpass", cutoff: 3500, res: 2, env: 0.3 }, amp: { a: 0.02, d: 0.3, s: 0.8, r: 0.35 }, fenv: { a: 0.02, d: 0.4, s: 0.6, r: 0.3 },
    lfo: { wave: "sine", rate: 5.5, depth: 0.25, to: "pitch" }, glide: 0.08, mono: true },
  { name: "Wobble", osc: [O("saw", 0, 0, 0.7), O("square", -1, 0, 0.5), O("saw", 0, 6, 0)], unison: { voices: 2, spread: 12 }, noise: 0,
    filter: { type: "lowpass", cutoff: 700, res: 8, env: 0 }, amp: { a: 0.01, d: 0.2, s: 0.9, r: 0.2 }, fenv: { a: 0.01, d: 0.3, s: 0.5, r: 0.3 },
    lfo: { wave: "triangle", rate: 2, depth: 0.8, to: "cutoff" }, glide: 0, mono: true },
  { name: "Air", osc: [O("sine", 1, 0, 0.7), O("triangle", 0, 0, 0.5), O("sine", 0, 0, 0)], unison: { voices: 1, spread: 10 }, noise: 1,
    filter: { type: "bandpass", cutoff: 1800, res: 1.5, env: 0.5 }, amp: { a: 0.8, d: 1, s: 0.7, r: 1.8 }, fenv: { a: 1.2, d: 1.5, s: 0.4, r: 1.5 },
    lfo: { wave: "sine", rate: 0.2, depth: 0.3, to: "amp" }, glide: 0, mono: false },
];
export const PRESETS = raw.map(cleanJsynth);

const copy = (x) => JSON.parse(JSON.stringify(x));
export function presetSynth(name) {
  const p = PRESETS.find((x) => x.name === name);
  return p ? copy(p) : null;
}

// ---- the editor's list of settings ---------------------------------------------------------
const num_ = (group, path, label, min, max, step, unit, extra = {}) => ({ group, kind: "num", path, label, min, max, step, unit, ...extra });
const pick_ = (group, path, label, options) => ({ group, kind: "pick", path, label, options });
export const PARAMS = [
  ...[0, 1, 2].flatMap((i) => [
    pick_("Oscillators", `osc.${i}.wave`, `Osc ${i + 1} wave`, WAVES),
    num_("Oscillators", `osc.${i}.oct`, `Osc ${i + 1} octave`, -3, 3, 1, ""),
    num_("Oscillators", `osc.${i}.detune`, `Osc ${i + 1} detune`, -100, 100, 1, "cents"),
    num_("Oscillators", `osc.${i}.level`, `Osc ${i + 1} level`, 0, 1, 0.01, "%", { scale: 100 }),
  ]),
  num_("Unison and noise", "unison.voices", "Voices", 1, 7, 1, ""),
  num_("Unison and noise", "unison.spread", "Spread", 0, 100, 1, "cents"),
  num_("Unison and noise", "noise", "Noise", 0, 1, 0.01, "%", { scale: 100 }),
  pick_("Filter", "filter.type", "Filter type", FILTERS),
  num_("Filter", "filter.cutoff", "Cutoff", 20, 20000, 1, "Hz", { log: true }),
  num_("Filter", "filter.res", "Resonance", 0.1, 20, 0.1, "Q"),
  num_("Filter", "filter.env", "Env amount", -1, 1, 0.01, "%", { scale: 100 }),
  ...["amp", "fenv"].flatMap((k) => {
    const g = k === "amp" ? "Amp envelope" : "Filter envelope";
    return [num_(g, `${k}.a`, "Attack", 0, 5, 0.001, "s"), num_(g, `${k}.d`, "Decay", 0, 5, 0.001, "s"),
      num_(g, `${k}.s`, "Sustain", 0, 1, 0.01, "%", { scale: 100 }), num_(g, `${k}.r`, "Release", 0, 10, 0.001, "s")];
  }),
  pick_("LFO", "lfo.to", "LFO goes to", LFO_TO),
  pick_("LFO", "lfo.wave", "LFO wave", WAVES),
  num_("LFO", "lfo.rate", "LFO rate", 0.05, 20, 0.01, "Hz", { log: true }),
  num_("LFO", "lfo.depth", "LFO depth", 0, 1, 0.01, "%", { scale: 100 }),
  num_("Voice", "glide", "Glide", 0, 2, 0.01, "s"),
  { group: "Voice", kind: "switch", path: "mono", label: "Mono" },
];

export function getAt(s, path) {
  return path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), s);
}
export function setAt(s, path, v) {
  const keys = path.split(".");
  const last = keys.pop();
  const o = keys.reduce((a, k) => (a == null ? a : a[k]), s);
  if (o != null) o[last] = v;
  return s;
}

// ---- playing it ------------------------------------------------------------------------------
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const WEB = { sine: "sine", triangle: "triangle", square: "square", saw: "sawtooth" };
const PEAK = 0.3; // one voice at full velocity and full level, before unison scaling

// The envelope as [seconds after the start, level 0..1] points: attack, decay to sustain, then
// release from wherever the note's end finds it.
function envPoints(e, hold) {
  const pts = [[0, e.a > 0 ? 0 : 1]];
  if (e.a > 0 && e.a < hold) pts.push([e.a, 1]);
  if (e.a + e.d < hold && e.d > 0 && e.a <= hold) pts.push([e.a + e.d, e.s]);
  let at;
  if (hold <= e.a) at = e.a > 0 ? hold / e.a : 1;
  else if (hold < e.a + e.d) at = 1 + ((e.s - 1) * (hold - e.a)) / e.d;
  else at = e.s;
  pts.push([hold, at], [hold + Math.max(0.005, e.r), 0]);
  return pts.filter((p, i, a) => i === 0 || p[0] > a[i - 1][0]);
}
function shape(param, t0, e, hold, base, span) {
  const pts = envPoints(e, hold);
  pts.forEach(([dt, lv], i) => {
    const v = base + span * lv;
    if (i === 0) param.setValueAtTime(v, t0 + dt); else param.linearRampToValueAtTime(v, t0 + dt);
  });
  return t0 + pts[pts.length - 1][0];
}

export function createJsynth(ctx) {
  let noise = null;
  const noiseBuffer = () => {
    if (noise) return noise;
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noise;
  };
  const last = new WeakMap(); // key -> { g, pitch, time, end } of its latest voice

  function playNote(settings, note, dest, key) {
    const s = cleanJsynth(settings);
    const t0 = note.time, hold = Math.max(0.02, note.length);
    const vel = clamp((note.velocity || 90) / 127, 0.02, 1);
    const prev = key && typeof key === "object" ? last.get(key) : null;

    const g = ctx.createGain();
    const end = shape(g.gain, t0, s.amp, hold, 0, vel);
    g.connect(dest);
    const stopAt = end + 0.05;
    const filter = ctx.createBiquadFilter();
    filter.type = s.filter.type;
    filter.frequency.value = s.filter.cutoff;
    filter.Q.value = s.filter.res;
    if (s.filter.env !== 0) shape(filter.detune, t0, s.fenv, hold, 0, s.filter.env * 7200);
    filter.connect(g);

    const gliding = prev && s.glide > 0 && prev.time < t0;
    const oscs = [];
    const n = s.unison.voices;
    for (const o of s.osc) {
      if (o.level <= 0) continue;
      const og = ctx.createGain();
      og.gain.value = (o.level * PEAK) / Math.sqrt(n);
      og.connect(filter);
      for (let u = 0; u < n; u++) {
        const osc = ctx.createOscillator();
        osc.type = WEB[o.wave];
        const f = hz(note.pitch + 12 * o.oct);
        if (gliding) {
          osc.frequency.setValueAtTime(hz(prev.pitch + 12 * o.oct), t0);
          osc.frequency.exponentialRampToValueAtTime(f, t0 + s.glide);
        } else osc.frequency.value = f;
        osc.detune.value = o.detune + (n > 1 ? (u / (n - 1) - 0.5) * 2 * s.unison.spread : 0);
        bendParam(osc.detune, "detune", osc.detune.value, note, t0, hold); // a glidy note (glide.js)
        osc.connect(og);
        osc.start(t0); osc.stop(stopAt);
        oscs.push(osc);
      }
    }
    if (s.noise > 0) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(); src.loop = true;
      const ng = ctx.createGain();
      ng.gain.value = s.noise * PEAK;
      src.connect(ng); ng.connect(filter);
      src.start(t0); src.stop(stopAt);
    }
    if (s.lfo.to !== "off" && s.lfo.depth > 0) {
      const lfo = ctx.createOscillator();
      lfo.type = WEB[s.lfo.wave]; lfo.frequency.value = s.lfo.rate;
      const lg = ctx.createGain();
      lfo.connect(lg);
      if (s.lfo.to === "pitch") { lg.gain.value = s.lfo.depth * 200; for (const o of oscs) lg.connect(o.detune); }
      else if (s.lfo.to === "cutoff") { lg.gain.value = s.lfo.depth * 2400; lg.connect(filter.detune); }
      else { lg.gain.value = s.lfo.depth * 0.5 * vel; lg.connect(g.gain); }
      lfo.start(t0); lfo.stop(stopAt);
    }

    // Mono: the voice before this one fades out as this one starts.
    if (s.mono && prev && prev.end > t0) {
      prev.g.gain.cancelScheduledValues(t0);
      prev.g.gain.setTargetAtTime(0, t0, 0.003);
    }
    if (key && typeof key === "object") last.set(key, { g, pitch: note.pitch, time: t0, end });
    return end;
  }
  return { playNote };
}
