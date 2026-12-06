import { test } from "node:test";
import assert from "node:assert/strict";
import { JSYNTH_DEFAULT, PRESETS, PARAMS, cleanJsynth, presetSynth, getAt, setAt, createJsynth } from "../../web/daw/jsynth.js";
import { SYNTHS, JSYNTHS, soundOf, setSound, jsynthTrack } from "../../web/daw/soundops.js";
import { songToText, textToSong } from "../../web/daw/midi.js";
import { createSynth } from "../../web/daw/synth.js";
import { previewOf, due } from "../../web/daw/preview.js";
import { emptySteps } from "../../web/daw/pattern.js";

// A context that only remembers what was made and connected.
function fakeCtx() {
  const made = [];
  const param = (v = 0) => ({ value: v, calls: [], setValueAtTime(x, t) { this.calls.push(["set", x, t]); }, linearRampToValueAtTime(x, t) { this.calls.push(["lin", x, t]); },
    exponentialRampToValueAtTime(x, t) { this.calls.push(["exp", x, t]); }, cancelScheduledValues(t) { this.calls.push(["cancel", t]); }, setTargetAtTime(x, t, k) { this.calls.push(["target", x, t, k]); } });
  const node = (kind, extra = {}) => {
    const n = { kind, to: [], connect(d) { this.to.push(d); return d; }, start() { this.started = true; }, stop(t) { this.stoppedAt = t; }, ...extra };
    made.push(n);
    return n;
  };
  return {
    made, sampleRate: 100,
    createGain: () => node("gain", { gain: param(1) }),
    createOscillator: () => node("osc", { frequency: param(440), detune: param(0), type: "sine" }),
    createBiquadFilter: () => node("filter", { frequency: param(350), detune: param(0), Q: param(1), type: "lowpass" }),
    createBufferSource: () => node("noise"),
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }),
  };
}
const of = (ctx, kind) => ctx.made.filter((n) => n.kind === kind);
const note = (o = {}) => ({ pitch: 60, time: 1, length: 0.5, velocity: 100, ...o });

test("cleanJsynth: junk is clamped and filled in, and cleaning twice changes nothing", () => {
  const c = cleanJsynth({ osc: [{ wave: "zigzag", oct: 9, detune: -500, level: 3 }], unison: { voices: 99, spread: -4 }, noise: "x", filter: { type: "notch", cutoff: 1, res: 99, env: 5 },
    amp: { a: -1, d: 99, s: 2, r: 99 }, lfo: { to: "everything", rate: 0, depth: 7 }, glide: 9, mono: "yes", name: "  " });
  assert.equal(c.osc.length, 3);
  assert.deepEqual(c.osc[0], { wave: "saw", oct: 3, detune: -100, level: 1 });
  assert.equal(c.unison.voices, 7); assert.equal(c.unison.spread, 0); assert.equal(c.noise, 0);
  assert.deepEqual(c.filter, { type: "lowpass", cutoff: 20, res: 20, env: 1 });
  assert.deepEqual(c.amp, { a: 0, d: 5, s: 1, r: 10 });
  assert.equal(c.lfo.to, "off"); assert.equal(c.lfo.rate, 0.05); assert.equal(c.lfo.depth, 1);
  assert.equal(c.glide, 2); assert.equal(c.mono, false); assert.equal(c.name, "JR!TER synth");
  assert.deepEqual(cleanJsynth(c), c);
  assert.deepEqual(cleanJsynth(null), cleanJsynth(undefined));
  assert.deepEqual(cleanJsynth(JSYNTH_DEFAULT), JSYNTH_DEFAULT);
});

test("six presets, each its own sound, each already clean", () => {
  assert.equal(PRESETS.length, 6);
  assert.equal(new Set(PRESETS.map((p) => p.name)).size, 6);
  assert.equal(new Set(PRESETS.map((p) => JSON.stringify({ ...p, name: 0 }))).size, 6);
  for (const p of PRESETS) assert.deepEqual(cleanJsynth(JSON.parse(JSON.stringify(p))), p);
  const a = presetSynth("Velvet pad"); a.osc[0].level = 0;
  assert.notEqual(presetSynth("Velvet pad").osc[0].level, 0, "a copy, not the preset itself");
  assert.equal(presetSynth("nope"), null);
  assert.ok(PRESETS.some((p) => p.mono) && PRESETS.some((p) => !p.mono));
  assert.ok(PRESETS.some((p) => p.glide > 0) && PRESETS.some((p) => p.lfo.to !== "off"));
});

test("PARAMS: every path exists and its range is what cleanJsynth clamps to", () => {
  assert.equal(new Set(PARAMS.map((p) => p.path)).size, PARAMS.length);
  for (const p of PARAMS) {
    const d = getAt(JSYNTH_DEFAULT, p.path);
    assert.notEqual(d, undefined, p.path);
    if (p.kind === "num") {
      assert.equal(typeof d, "number", p.path);
      assert.equal(getAt(cleanJsynth(setAt(cleanJsynth({}), p.path, p.max + 1000)), p.path), p.max, p.path + " max");
      assert.equal(getAt(cleanJsynth(setAt(cleanJsynth({}), p.path, p.min - 1000)), p.path), p.min, p.path + " min");
      assert.ok(d >= p.min && d <= p.max, p.path + " default in range");
    } else if (p.kind === "pick") {
      assert.ok(p.options.includes(d), p.path);
      assert.equal(getAt(cleanJsynth(setAt(cleanJsynth({}), p.path, "zzz")), p.path), d, p.path + " unknown falls back");
    } else assert.equal(typeof d, "boolean");
  }
  for (const k of ["osc", "unison", "noise", "filter", "amp", "fenv", "lfo", "glide", "mono"]) assert.ok(PARAMS.some((p) => p.path.split(".")[0] === k), k + " has a knob");
  assert.deepEqual(setAt({ a: { b: 1 } }, "a.b", 2), { a: { b: 2 } });
});

test("a note: one voice per oscillator and unison copy, plus noise, all ending at dest", () => {
  const ctx = fakeCtx(), dest = { id: "dest" };
  const s = cleanJsynth({ osc: [{ wave: "saw", level: 1 }, { wave: "sine", level: 0.5 }, { level: 0 }], unison: { voices: 3, spread: 20 }, noise: 0.4 });
  const end = createJsynth(ctx).playNote(s, note(), dest);
  assert.equal(of(ctx, "osc").length, 6, "2 oscillators x 3");
  assert.equal(of(ctx, "noise").length, 1);
  const amp = of(ctx, "gain").find((g) => g.to.includes(dest));
  assert.ok(amp, "the amp gain goes to dest");
  assert.ok(of(ctx, "filter")[0].to.includes(amp));
  assert.ok(end > 1.5 && end < 1.5 + 1, "ends after the note plus the release");
  for (const o of of(ctx, "osc")) { assert.equal(o.started, true); assert.ok(o.stoppedAt > end); }
  assert.deepEqual(of(ctx, "osc").slice(0, 3).map((o) => o.detune.value), [-20, 0, 20], "spread across the unison voices");
  assert.ok(Math.abs(of(ctx, "osc")[0].frequency.value - 261.63) < 0.01);
});

test("octave and level: a silent oscillator makes no voice, octave -1 is an octave down", () => {
  const ctx = fakeCtx();
  createJsynth(ctx).playNote(cleanJsynth({ osc: [{ level: 1, oct: -1 }, { level: 0 }, { level: 0 }] }), note({ pitch: 69 }), {});
  assert.equal(of(ctx, "osc").length, 1);
  assert.ok(Math.abs(of(ctx, "osc")[0].frequency.value - 220) < 0.001);
});

test("envelopes: the amp opens to the velocity and ends at 0; the filter envelope moves the cutoff", () => {
  const ctx = fakeCtx(), dest = {};
  createJsynth(ctx).playNote(cleanJsynth({ amp: { a: 0.1, d: 0.1, s: 0.5, r: 0.2 }, filter: { env: 0.5 } }), note({ velocity: 127, length: 1 }), dest);
  const gain = of(ctx, "gain").find((g) => g.to.includes(dest)).gain.calls;
  assert.deepEqual(gain[0], ["set", 0, 1]);
  assert.deepEqual(gain[1], ["lin", 1, 1.1]);
  assert.ok(Math.abs(gain[2][1] - 0.5) < 1e-9 && Math.abs(gain[2][2] - 1.2) < 1e-9, "decay to sustain");
  assert.equal(gain[gain.length - 1][1], 0);
  assert.ok(Math.abs(gain[gain.length - 1][2] - 2.2) < 1e-9, "released 0.2 s after the note ends");
  const cut = of(ctx, "filter")[0].detune.calls;
  assert.ok(cut.some((c) => c[1] === 3600), "peak = env 0.5 x 7200 cents");
  const none = fakeCtx();
  createJsynth(none).playNote(cleanJsynth({ filter: { env: 0 } }), note(), {});
  assert.equal(of(none, "filter")[0].detune.calls.length, 0);
});

test("a note shorter than its attack still releases from where the attack got to", () => {
  const ctx = fakeCtx(), dest = {};
  createJsynth(ctx).playNote(cleanJsynth({ amp: { a: 1, d: 1, s: 0.5, r: 0.1 } }), note({ velocity: 127, length: 0.5 }), dest);
  const c = of(ctx, "gain").find((g) => g.to.includes(dest)).gain.calls;
  const times = c.map((x) => x[2]);
  assert.deepEqual(times, [...times].sort((a, b) => a - b), "events in time order");
  assert.ok(Math.abs(c[1][1] - 0.5) < 1e-9, "half-way up the attack at the note's end");
});

test("LFO: off makes none; pitch hits every oscillator, cutoff the filter, amp the gain", () => {
  const off = fakeCtx();
  createJsynth(off).playNote(cleanJsynth({ lfo: { to: "off", depth: 1 } }), note(), {});
  assert.equal(of(off, "osc").length, 1);
  const mk = (to, extra = {}) => { const c = fakeCtx(); createJsynth(c).playNote(cleanJsynth({ osc: [{ level: 1 }, { level: 1 }, { level: 0 }], lfo: { to, depth: 0.5, rate: 3 }, ...extra }), note(), {}); return c; };
  const p = mk("pitch"), lg = of(p, "gain").find((g) => g.to.some((t) => t === of(p, "osc")[0].detune));
  assert.ok(lg && lg.to.length === 2 && lg.gain.value === 100);
  assert.equal(of(p, "osc").length, 3, "two voices and the LFO");
  const c = mk("cutoff"), cg = of(c, "gain").find((g) => g.to.includes(of(c, "filter")[0].detune));
  assert.equal(cg.gain.value, 1200);
  const a = mk("amp"), ag = of(a, "gain").find((g) => g.to.some((t) => t.calls && t.value === 1 && g.gain.value < 1 && g.to.length === 1));
  assert.ok(ag, "tremolo goes into the amp gain's gain");
});

test("mono: a new note on the same track fades the one before; poly does not", () => {
  const key = {}, ctx = fakeCtx(), j = createJsynth(ctx), s = cleanJsynth({ mono: true });
  j.playNote(s, note({ time: 1, length: 2 }), {}, key);
  const first = of(ctx, "gain")[0];
  j.playNote(s, note({ time: 1.5 }), {}, key);
  assert.ok(first.gain.calls.some((c) => c[0] === "target" && c[1] === 0 && c[2] === 1.5), "faded at 1.5");
  const p = fakeCtx(), jp = createJsynth(p), poly = cleanJsynth({ mono: false });
  jp.playNote(poly, note({ time: 1, length: 2 }), {}, key);
  jp.playNote(poly, note({ time: 1.5 }), {}, key);
  assert.ok(!of(p, "gain")[0].gain.calls.some((c) => c[0] === "target"));
  const other = fakeCtx(), jo = createJsynth(other);
  jo.playNote(s, note({ time: 1, length: 2 }), {}, {});
  jo.playNote(s, note({ time: 1.5 }), {}, {});
  assert.ok(!of(other, "gain")[0].gain.calls.some((c) => c[0] === "target"), "another track's notes are not cut");
});

test("glide: the next note's oscillator starts at the last pitch and slides; chords do not slide", () => {
  const key = {}, ctx = fakeCtx(), j = createJsynth(ctx), s = cleanJsynth({ glide: 0.1 });
  j.playNote(s, note({ pitch: 60, time: 1 }), {}, key);
  j.playNote(s, note({ pitch: 72, time: 2 }), {}, key);
  const second = of(ctx, "osc")[1].frequency.calls;
  assert.equal(second[0][0], "set");
  assert.ok(Math.abs(second[0][1] - 261.63) < 0.01);
  assert.deepEqual(second[1].slice(0, 1).concat(second[1][2]), ["exp", 2.1]);
  assert.equal(of(ctx, "osc")[0].frequency.calls.length, 0, "the first note just plays");
  const c = fakeCtx(), jc = createJsynth(c);
  jc.playNote(s, note({ pitch: 60, time: 1 }), {}, key);
  jc.playNote(s, note({ pitch: 64, time: 1 }), {}, key);
  assert.equal(of(c, "osc")[1].frequency.calls.length, 0, "a chord note starts at its own pitch");
  const none = fakeCtx(), jn = createJsynth(none);
  jn.playNote(cleanJsynth({ glide: 0 }), note({ time: 1 }), {}, key);
  jn.playNote(cleanJsynth({ glide: 0 }), note({ pitch: 72, time: 2 }), {}, key);
  assert.equal(of(none, "osc")[1].frequency.calls.length, 0);
});

test("createSynth plays jsynth tracks with their own settings and ignores them when loading recordings", async () => {
  const ctx = fakeCtx();
  const syn = createSynth(ctx);
  const t = { instrument: "jsynth", synth: cleanJsynth({ unison: { voices: 2 } }) };
  const end = syn.playNote({ instrument: "jsynth", pitch: 60, time: 0, length: 0.5, velocity: 90, synth: t.synth, voice: t }, {});
  assert.ok(end > 0.5);
  assert.equal(of(ctx, "osc").length, 2);
  await syn.load(["jsynth"]);
});

test("the sound picker: presets as choices, swapping keeps notes and mixer, going back drops the settings", () => {
  assert.equal(JSYNTHS.length, 6);
  assert.deepEqual(JSYNTHS.map((x) => x.preset), PRESETS.map((p) => p.name));
  assert.ok(SYNTHS.every((x) => x.kind === "synth"));
  const song = { tracks: [{ name: "Piano", instrument: "piano", key: 60, steps: emptySteps(), volume: 0.4, pan: 0.2, mute: false, solo: false, fx: [], sends: [], notes: [{ pitch: 60, start: 0, length: 1, velocity: 90 }] }], clips: [] };
  assert.equal(setSound(song, 0, { kind: "jsynth", preset: "Rubber bass" }), true);
  const t = song.tracks[0];
  assert.equal(t.instrument, "jsynth"); assert.equal(t.name, "Rubber bass");
  assert.deepEqual(t.synth, presetSynth("Rubber bass"));
  assert.equal(t.notes.length, 1); assert.equal(t.volume, 0.4); assert.equal(t.pan, 0.2);
  assert.deepEqual(soundOf(t), { kind: "jsynth", name: "jsynth", label: "Rubber bass" });
  assert.equal(setSound(song, 0, { kind: "jsynth", preset: "Rubber bass" }), false, "same again: nothing changed");
  t.synth.filter.cutoff = 999;
  assert.equal(setSound(song, 0, { kind: "jsynth", preset: "Rubber bass" }), true, "your edits are replaced by the preset");
  assert.equal(setSound(song, 0, { kind: "jsynth", preset: "nope" }), false);
  assert.equal(setSound(song, 0, { kind: "synth", name: "piano" }), true);
  assert.equal(song.tracks[0].synth, undefined); assert.equal(song.tracks[0].instrument, "piano");
  const j = jsynthTrack("Air");
  assert.equal(j.instrument, "jsynth"); assert.equal(j.synth.name, "Air"); assert.equal(jsynthTrack("nope"), null);
});

test("the song file keeps a jsynth track's settings as text and reads them back", () => {
  const song = textToSong(songToText({ bpm: 100, bars: 1, tracks: [jsynthTrack("Wobble"), { name: "P", instrument: "piano", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [] }], patterns: [], clips: [] }));
  assert.deepEqual(song.tracks[0].synth, presetSynth("Wobble"));
  assert.equal(song.tracks[1].synth, undefined);
  const j = JSON.parse(songToText(song));
  assert.equal(j.tracks[0].synth.lfo.to, "cutoff");
  assert.ok(!("synth" in j.tracks[1]));
  assert.match(j.about, /jsynth/);
  j.tracks[0].synth = { filter: { cutoff: 1e9 }, osc: "junk" };
  const back = textToSong(JSON.stringify(j));
  assert.equal(back.tracks[0].synth.filter.cutoff, 20000, "a hand-edited file is clamped, not broken");
  assert.equal(back.tracks[0].synth.osc.length, 3);
});

test("the song page's preview plays jsynth tracks with their settings", () => {
  const t = jsynthTrack("Glass pluck");
  t.notes = [{ pitch: 60, start: 0, length: 1, velocity: 90 }];
  const p = previewOf({ bpm: 120, bars: 1, tracks: [t], patterns: [], clips: [], mode: "pattern" });
  assert.equal(p.tracks[0].silent, false);
  const [n] = due(p.notes, 0, 1);
  assert.equal(n.synth.name, "Glass pluck");
});
