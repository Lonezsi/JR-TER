// samplerops.js: a library sound as an instrument, and the Browser's folder tree.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleOf, samplerTrack, addSamplerTo, resampledSample, matches, soundTree } from "../../web/daw/samplerops.js";

const snd = (name, folder = "", extra = {}) => ({ kind: "oneshot", name, folder, src: `/api/samples/${name}/audio`, seconds: 1.5, ...extra });

test("sampleOf and samplerTrack: a one-shot kind plays whole, a take does not", () => {
  const s = sampleOf(snd("Kick"));
  assert.equal(s.name, "Kick");
  assert.equal(s.oneshot, true);
  assert.equal(s.seconds, 1.5);
  assert.equal(sampleOf({ kind: "take", name: "v1", src: "/api/versions/1/audio" }).oneshot, false);
  const t = samplerTrack(snd("Snare"));
  assert.equal(t.instrument, "sampler");
  assert.equal(t.name, "Snare");
  assert.equal("steps" in t, false, "steps are notes since song format 12");
});

test("addSamplerTo fills the picked empty sampler, else adds a track and returns it", () => {
  const song = { tracks: [{ name: "Piano", instrument: "piano" }, { name: "Sampler", instrument: "sampler", sample: null }] };
  assert.equal(addSamplerTo(song, 1, snd("Kick")), 1);
  assert.equal(song.tracks.length, 2);
  assert.equal(song.tracks[1].name, "Kick");
  assert.equal(song.tracks[1].sample.src, "/api/samples/Kick/audio");
  assert.equal(addSamplerTo(song, 1, snd("Hat")), 2, "the picked sampler already has a sound: a new track");
  assert.equal(song.tracks.length, 3);
  assert.equal(addSamplerTo(song, 0, snd("Clap")), 3, "a piano track is never replaced");
});

test("resampledSample: new sound, effects spent, cuts moved by stretch and pitch", () => {
  const s = sampleOf(snd("Loop"));
  s.start = 0.5; s.slices = [1, 1.2]; s.pitch = 12; s.stretch = 2; s.bpm = 100;
  const r = resampledSample(s, "/api/samples/9/audio", 3, 2, 2, 2);
  assert.equal(r.name, "Loop resampled");
  assert.equal(r.src, "/api/samples/9/audio");
  assert.equal(r.pitch, 0);
  assert.equal(r.stretch, 1);
  assert.equal(r.start, 0);
  assert.deepEqual(r.slices, [0.5, 0.7]);
  assert.equal(r.bpm, 100);
});

test("matches looks in the name, the folder and where the sound lives", () => {
  const x = snd("Big Kick", "Drums / Kicks");
  assert.ok(matches(x, ""));
  assert.ok(matches(x, "kick"));
  assert.ok(matches(x, "  DRUMS "));
  assert.ok(matches(x, "my song", "My Song"));
  assert.ok(!matches(x, "piano"));
});

test("soundTree nests by folder path, sorts like a person, counts, and filters", () => {
  const list = [snd("b", "Drums / Kicks"), snd("a", "Drums / Kicks"), snd("top"), snd("hat", "Drums / Hats"), snd("x2", "Synths"), snd("x10", "Synths")];
  const t = soundTree(list, "shot:", "");
  assert.equal(t.n, 6);
  assert.deepEqual(t.sounds.map((x) => x.name), ["top"]);
  assert.deepEqual(t.dirs.map((d) => d.name), ["Drums", "Synths"]);
  const drums = t.dirs[0];
  assert.equal(drums.key, "shot:Drums/");
  assert.equal(drums.n, 3);
  assert.deepEqual(drums.node.dirs.map((d) => d.key), ["shot:Drums/Hats/", "shot:Drums/Kicks/"]);
  assert.deepEqual(drums.node.dirs[1].node.sounds.map((x) => x.name), ["b", "a"], "sounds keep the order the library gave");
  const f = soundTree(list, "shot:", "kicks");
  assert.equal(f.n, 2);
  assert.deepEqual(f.dirs.map((d) => d.name), ["Drums"]);
  assert.equal(soundTree(list, "shot:", "nothing like this").n, 0);
});

test("sampleOf with a read: a sure note sets the root, a sure loop sets the tempo, an unsure one changes nothing", () => {
  const x = snd("Pad");
  assert.equal(sampleOf(x, { type: "oneshot", note: 49, fit: 0.9 }).root, 49);
  assert.equal(sampleOf(x, { type: "oneshot", note: 49, fit: 0.3 }).root, 60);
  const l = sampleOf(x, { type: "loop", bpm: 124, bpmFit: 0.8 });
  assert.equal(l.bpm, 124); assert.equal(l.oneshot, false);
  assert.equal(sampleOf(x, { type: "loop", bpm: 124, bpmFit: 0.2 }).bpm, 0);
  assert.equal(sampleOf(x).root, 60);
});
