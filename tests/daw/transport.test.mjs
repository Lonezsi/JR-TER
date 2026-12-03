// transport.js is the one clock and sound engine for daw.html and the app's #/daw route.
import test from "node:test";
import assert from "node:assert/strict";
import { createTransport, cueFrom, runLen, loopLen, inSong } from "../../web/daw/transport.js";
import { textToSong } from "../../web/daw/midi.js";

const song1 = () => textToSong(JSON.stringify({
  format: "jriter-daw", version: 11, bpm: 120, bars: 1,
  tracks: [{ name: "Lead", instrument: "piano" }],
  patterns: [{ name: "P", tracks: [{ notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }, { pitch: 64, start: 2, length: 1, velocity: 90 }] }] }],
}));

// Every transport made here is stopped after its test, so a failing one leaves no clock running.
const rigs = [];
test.afterEach(() => { while (rigs.length) rigs.pop().stop(); });

// A fake audio graph: a clock you move by hand, a synth that writes down what it was asked.
function rig(song) {
  const played = [];
  const ctx = { currentTime: 0, state: "running", resume() {} };
  const synth = { playNote: (n, dest) => played.push({ ...n, dest }) };
  const mix = { sync() {}, input: (i) => "in" + i, master: () => "master", cut() {}, levels: () => null };
  let stops = 0;
  const tp = createTransport({ song: () => song, makeAudio: () => ({ ctx, synth, mix }), onStop: () => { stops++; } });
  rigs.push(tp);
  return { tp, ctx, played, stops: () => stops };
}
const at = (x) => Math.round(x * 1000) / 1000;

test("notes are scheduled at their beat, at the song's tempo", () => {
  const { tp, ctx, played } = rig(song1());
  tp.play(0);
  assert.equal(tp.playing, true);
  assert.deepEqual(played.map((n) => [n.pitch, at(n.time), n.dest]), [[60, 0.05, "in0"]]);
  ctx.currentTime = 1.0; tp.tick(); // beat 1.9: the note on beat 2 is due within the look-ahead
  assert.deepEqual(played.map((n) => [n.pitch, at(n.time)]), [[60, 0.05], [64, 1.05]]);
  assert.equal(at(played[1].length), 0.5);
  tp.stop();
  assert.equal(tp.playing, false);
});

test("looping plays the pattern again", () => {
  const { tp, ctx, played } = rig(song1());
  tp.play(0);
  ctx.currentTime = 1.0; tp.tick();
  ctx.currentTime = 2.0; tp.tick(); // beat 3.9: the second pass's first note (beat 4)
  assert.deepEqual(played.map((n) => at(n.time)), [0.05, 1.05, 2.05]);
  assert.equal(at(tp.position()), 3.9); // the readout stays inside the 4-beat pattern
  ctx.currentTime = 2.25;
  assert.equal(at(tp.position()), 0.4); // and wraps round to its top
  tp.stop();
});

test("with loop off it plays once and then stops by itself", () => {
  const { tp, ctx, played, stops } = rig(song1());
  tp.looping = false;
  assert.equal(tp.looping, false);
  tp.play(0);
  ctx.currentTime = 1.0; tp.tick();
  ctx.currentTime = 2.0; tp.tick();
  assert.equal(played.length, 2);
  assert.equal(tp.playing, true);
  ctx.currentTime = 2.7; tp.tick(); // past the end plus a beat of tail
  assert.equal(tp.playing, false);
  assert.equal(stops(), 1);
});

test("play from a later beat skips what came before", () => {
  const { tp, played } = rig(song1());
  tp.play(1);
  tp.tick();
  assert.deepEqual(played.map((n) => n.pitch), []);
  tp.stop();
});

test("lengths and where Play starts", () => {
  const s = song1();
  assert.equal(loopLen(s), 4);
  assert.equal(inSong(s), false);
  assert.equal(cueFrom(s, 6), 0); // pattern mode always starts at the top
  s.mode = "song";
  s.clips = [{ pattern: 0, lane: 0, start: 0, length: 4, offset: 0 }];
  assert.equal(inSong(s), true);
  assert.equal(runLen(s), 16); // four bars of song
  s.loop = { from: 1, to: 3 };
  assert.equal(runLen(s), 8);
  assert.equal(cueFrom(s, 6), 2); // inside the loop span: measured from its start
  assert.equal(cueFrom(s, 1), 0); // outside it: the top of the span
});
