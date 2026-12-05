// The DAW's default sounds are recordings (web/daw/sounds, played by samples.js through synth.js);
// the oscillator synth only sounds until they have loaded, or if they can't.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pickZone, drumHit, createSampled, clearSampleCache } from "../../web/daw/samples.js";
import { createSynth, INSTRUMENTS } from "../../web/daw/synth.js";

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "web", "daw", "sounds");
const kits = JSON.parse(fs.readFileSync(path.join(DIR, "kits.json"), "utf8"));
const wavs = fs.readdirSync(DIR).filter((n) => n.endsWith(".wav"));
const fromDisk = async (url) => {
  const b = fs.readFileSync(path.join(DIR, url.replace("/daw/sounds/", "")));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
};

test("kits.json names every instrument and only files that exist", () => {
  assert.equal(kits.format, 1);
  for (const name of INSTRUMENTS) assert.ok(kits.instruments[name], name + " has no kit");
  const used = new Set();
  for (const [name, k] of Object.entries(kits.instruments)) {
    if (name === "drums") for (const h of Object.values(k.hits)) used.add(typeof h === "string" ? h : h.file);
    else for (const z of k.zones) { used.add(z.file); assert.ok(Number.isInteger(z.root)); }
  }
  for (const f of used) assert.ok(wavs.includes(f), f + " is missing");
  assert.deepEqual([...wavs].sort(), [...used].sort(), "a wav no kit uses");
});

test("the files are small RIFF wavs, and each is credited as CC0", () => {
  const licenses = fs.readFileSync(path.join(DIR, "LICENSES.txt"), "utf8");
  assert.match(licenses, /CC0/);
  let total = 0;
  for (const f of wavs) {
    const b = fs.readFileSync(path.join(DIR, f));
    total += b.length;
    assert.equal(b.toString("latin1", 0, 4) + b.toString("latin1", 8, 12), "RIFFWAVE", f);
    assert.ok(b.length <= 200 * 1024, f + " is " + b.length + " bytes");
    assert.ok(licenses.includes(f), f + " is not in LICENSES.txt");
  }
  assert.ok(total <= 3.5 * 1024 * 1024, "sounds folder is " + total + " bytes");
});

test("a note plays the nearest zone, sped up or slowed to its pitch", () => {
  const zones = [{ root: 48 }, { root: 60 }, { root: 72 }];
  assert.equal(pickZone(zones, 60).rate, 1);
  assert.equal(pickZone(zones, 64).zone.root, 60);
  assert.ok(Math.abs(pickZone(zones, 67).rate - 2 ** (-5 / 12)) < 1e-9 || pickZone(zones, 67).zone.root === 72);
  assert.equal(pickZone(zones, 54).zone.root, 48, "a tie goes to the lower zone");
  assert.equal(pickZone([], 60), null);
});

test("drum notes map to hits", () => {
  const d = kits.instruments.drums;
  assert.equal(drumHit(d, 36).file, "kick.wav");
  assert.equal(drumHit(d, 46).file, "hat-open.wav");
  assert.deepEqual(drumHit(d, 41), { file: "tom-low.wav", rate: 0.85 });
  assert.equal(drumHit(d, 99), null);
});

// A context that records what a note started.
function fakeCtx() {
  const log = { osc: 0, src: [] };
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const node = () => ({ connect() {}, start() {}, stop() {}, frequency: param(), detune: param(), gain: param(), Q: param() });
  return {
    log, sampleRate: 44100, currentTime: 0,
    createGain: node, createBiquadFilter: node,
    createOscillator: () => { log.osc++; return node(); },
    createBuffer: () => ({ getChannelData: () => new Float32Array(44100) }),
    createBufferSource: () => { const n = { ...node(), playbackRate: param() }; log.src.push(n); return n; },
    decodeAudioData: async (b) => ({ duration: b.byteLength / 44100 / 2, bytes: b.byteLength }),
  };
}
const note = (instrument, pitch) => ({ instrument, pitch, time: 0, length: 0.5, velocity: 100 });

test("the synth sounds until the recordings load, then the recording plays", async () => {
  clearSampleCache();
  const ctx = fakeCtx(), syn = createSynth(ctx, { fetchBytes: fromDisk });
  syn.playNote(note("piano", 64), {});
  assert.ok(ctx.log.osc > 0, "the oscillators play first");
  assert.equal(ctx.log.src.length, 0);
  await syn.load(["piano", "drums"]);
  const osc = ctx.log.osc;
  syn.playNote(note("piano", 64), {});
  assert.equal(ctx.log.osc, osc, "no oscillator once the piano is loaded");
  const piano = ctx.log.src.at(-1);
  assert.ok(Math.abs(piano.playbackRate.value - 1) < 0.5 && piano.buffer.bytes > 1000);
  syn.playNote(note("drums", 36), {});
  assert.equal(ctx.log.osc, osc);
  assert.equal(ctx.log.src.at(-1).buffer.bytes, fs.statSync(path.join(DIR, "kick.wav")).size);
  const hits = ctx.log.src.length;
  syn.playNote(note("drums", 99), {});
  assert.equal(ctx.log.src.length, hits + 1, "a drum note with no recording still sounds (the synth's noise)");
  assert.equal(ctx.log.src.at(-1).buffer.bytes, undefined);
});

test("a recording that can't load leaves the synth, and nothing throws", async () => {
  clearSampleCache();
  const ctx = fakeCtx(), syn = createSynth(ctx, { fetchBytes: async () => { throw new Error("offline"); } });
  await syn.load(["piano", "bass"]);
  syn.playNote(note("bass", 40), {});
  assert.ok(ctx.log.osc > 0);
  assert.equal(ctx.log.src.length, 0);
});

test("the pad loops while held", async () => {
  clearSampleCache();
  const ctx = fakeCtx(), s = createSampled(ctx, { fetchBytes: fromDisk });
  await s.load(["pad"]);
  assert.ok(s.play(note("pad", 60), {}) !== null);
  const src = ctx.log.src.at(-1);
  assert.equal(src.loop, true);
  assert.ok(src.loopEnd > src.loopStart);
});
