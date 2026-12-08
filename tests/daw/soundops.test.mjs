import { test } from "node:test";
import assert from "node:assert/strict";
import { SYNTHS, soundOf, songSounds, setSound, trackHue, instrumentGlyph } from "../../web/daw/soundops.js";
import { parseMidi, writeMidi, midiToSong, songToText, textToSong } from "../../web/daw/midi.js";
import { instrumentFor } from "../../web/daw/synth.js";
import { createHistory } from "../../web/daw/history.js";

const kick = { name: "Kick 808", src: "/api/samples/1/audio", seconds: 0.5, start: 0, end: 0, root: 60, slices: [] };
const snare = { name: "Snare", src: "/api/samples/2/audio", seconds: 0.4, start: 0, end: 0, root: 60, slices: [] };
function song() {
  return {
    bpm: 120, bars: 2,
    tracks: [
      { name: "Piano", instrument: "piano", key: 60, volume: 0.6, pan: -0.3, mute: false, solo: true, out: "b1", sends: [0.2, 0], fx: [{ id: "eq", type: "eq", on: true, bands: [] }],
        notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }, { pitch: 64, start: 1, length: 0.5, velocity: 80 }] },
      { name: "Track 2", instrument: "sampler", key: 60, volume: 0.8, mute: false, solo: false, notes: [], sample: { ...kick } },
      { name: "Lead", instrument: "pad", key: 60, volume: 0.8, mute: false, solo: false, notes: [] },
      { name: "Snare", instrument: "sampler", key: 60, volume: 0.8, mute: false, solo: false, notes: [], sample: { ...snare } },
    ],
    patterns: [{ name: "P", tracks: [{ notes: [{ pitch: 67, start: 2, length: 1, velocity: 90 }] }, { notes: [] }, { notes: [] }, { notes: [] }] }],
    clips: [],
  };
}
const keep = (t) => { const { instrument, sample, name, ...rest } = t; return JSON.parse(JSON.stringify(rest)); };

test("the synth's sounds are the picker's synth choices", () => {
  assert.deepEqual(SYNTHS.map((x) => x.name), ["piano", "pad", "bass", "pluck", "drums"]);
  assert.equal(SYNTHS[2].label, "Bass");
});

test("swapping a synth keeps notes, key and every mixer setting", () => {
  const s = song(), before = keep(s.tracks[0]), pats = JSON.stringify(s.patterns);
  assert.equal(setSound(s, 0, { kind: "synth", name: "bass" }), true);
  assert.equal(s.tracks[0].instrument, "bass");
  assert.deepEqual(keep(s.tracks[0]), before);
  assert.equal(JSON.stringify(s.patterns), pats);
  assert.equal(setSound(s, 0, { kind: "synth", name: "bass" }), false, "the same sound again is no change");
  assert.equal(setSound(s, 0, { kind: "synth", name: "theremin" }), false, "an unknown synth is refused");
});

test("synth to a sample and back; the sample stays while audio clips play it", () => {
  const s = song(), before = keep(s.tracks[0]);
  assert.equal(setSound(s, 0, { kind: "sample", sample: kick }), true);
  assert.equal(s.tracks[0].instrument, "sampler");
  assert.equal(s.tracks[0].sample.src, kick.src);
  assert.notEqual(s.tracks[0].sample, kick, "a copy, not the other track's object");
  assert.deepEqual(keep(s.tracks[0]), before);
  setSound(s, 0, { kind: "synth", name: "pluck" });
  assert.equal(s.tracks[0].sample, undefined);
  s.clips = [{ track: 1, lane: 0, start: 0, length: 1, offset: 0 }];
  setSound(s, 1, { kind: "synth", name: "piano" });
  assert.equal(s.tracks[1].instrument, "piano");
  assert.equal(s.tracks[1].sample.src, kick.src, "the Layout's audio clip still needs it");
  assert.equal(setSound(s, 0, { kind: "sample", sample: { name: "bad" } }), false, "a sample with no src is refused");
});

test("an automatic name follows the sound, a name of your own stays", () => {
  const s = song();
  setSound(s, 0, { kind: "synth", name: "bass" });
  assert.equal(s.tracks[0].name, "Bass");
  setSound(s, 1, { kind: "sample", sample: snare });
  assert.equal(s.tracks[1].name, "Snare", "Kick 808 was the sample's name");
  const t = { name: "Track 7", instrument: "piano", notes: [], steps: [] };
  const s2 = { tracks: [t] };
  setSound(s2, 0, { kind: "sample", sample: kick });
  assert.equal(t.name, "Kick 808");
  setSound(s, 2, { kind: "synth", name: "drums" });
  assert.equal(s.tracks[2].name, "Lead");
});

test("a MIDI-imported track swaps like any other", () => {
  const m = midiToSong(parseMidi(writeMidi(song())), instrumentFor);
  const notes = JSON.stringify(m.tracks[0].notes);
  assert.ok(m.tracks[0].notes.length > 0);
  assert.equal(setSound(m, 0, { kind: "synth", name: "pluck" }), true);
  assert.equal(m.tracks[0].instrument, "pluck");
  assert.equal(JSON.stringify(m.tracks[0].notes), notes);
  assert.equal(setSound(m, 0, { kind: "sample", sample: kick }), true);
  const again = textToSong(songToText(m));
  assert.equal(again.tracks[0].instrument, "sampler");
  assert.equal(again.tracks[0].sample.src, kick.src, "the swap survives saving");
});

test("one Undo brings the old sound back", () => {
  const s = song(), h = createHistory();
  h.reset(JSON.stringify(s));
  setSound(s, 0, { kind: "synth", name: "pad" });
  h.record(JSON.stringify(s), 1000);
  const back = JSON.parse(h.undo(JSON.stringify(s)));
  assert.equal(back.tracks[0].instrument, "piano");
  assert.equal(back.tracks[0].name, "Piano");
});

test("soundOf and songSounds", () => {
  const s = song();
  assert.deepEqual(soundOf(s.tracks[0]), { kind: "synth", name: "piano", label: "Piano" });
  assert.deepEqual(soundOf(s.tracks[1]), { kind: "sample", label: "Kick 808" });
  assert.equal(soundOf({ instrument: "sampler" }).kind, "none");
  s.tracks[2].sample = { ...kick };
  assert.deepEqual(songSounds(s).map((x) => x.label), ["Kick 808", "Snare"], "one per src");
  assert.deepEqual(songSounds(s, 1).map((x) => x.label), ["Kick 808", "Snare"], "track 2 has the kick too");
  assert.deepEqual(songSounds(s, 3).map((x) => x.label), ["Kick 808"]);
});

test("the instrument mark: a hue per track and a glyph per kind of sound", () => {
  assert.equal(trackHue(0), 200);
  assert.equal(trackHue(3), 41);
  assert.ok([0, 1, 2, 3, 4, 5, 6].every((i) => trackHue(i) >= 0 && trackHue(i) < 360));
  assert.equal(instrumentGlyph(soundOf({ instrument: "sampler", sample: { name: "Kick" } })), "inst-sample");
  assert.equal(instrumentGlyph(soundOf({ instrument: "jsynth", synth: { name: "Pluck" } })), "inst-jsynth");
  assert.equal(instrumentGlyph(soundOf({ instrument: "drums" })), "inst-drums");
  assert.equal(instrumentGlyph(soundOf({ instrument: "piano" })), "inst-keys");
  assert.equal(instrumentGlyph(soundOf({ instrument: "sampler" })), "inst-none");
  assert.equal(instrumentGlyph(soundOf(null)), "inst-none");
});
