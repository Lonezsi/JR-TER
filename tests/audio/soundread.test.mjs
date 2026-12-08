// Run: node --experimental-strip-types --test tests/audio/*.test.mjs   (Node 22+ reads the .ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSound, noteName, keyName, opacityOf, readTerms, readMatches } from "../../ui/src/lib/audio/soundread.ts";

const SR = 22050;
const buf = (secs) => new Float32Array(Math.round(secs * SR));
const sine = (out, f, from, len, amp, decay = 0) => {
  for (let i = 0; i < len * SR && from * SR + i < out.length; i++) out[Math.round(from * SR) + i] += amp * Math.sin((2 * Math.PI * f * i) / SR) * (decay ? Math.exp((-decay * i) / SR) : 1);
};
const click = (out, at) => { const s = Math.round(at * SR); for (let i = 0; i < 400 && s + i < out.length; i++) out[s + i] += 0.8 * Math.exp(-i / 60) * (i % 2 ? 1 : -1); };
const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);
// bars of 4 beats at `bpm`, a click each beat, a chord (midi notes) held throughout, plus a bass note
function loop(bpm, bars, chord, bass) {
  const secs = (bars * 240) / bpm, out = buf(secs), beat = 60 / bpm;
  for (let b = 0; b < bars * 4; b++) click(out, b * beat);
  for (const m of chord) sine(out, hz(m), 0, secs, 0.15);
  sine(out, hz(bass), 0, secs, 0.25);
  return out;
}

test("a clean 220 Hz note is an A3 one-shot, sure", () => {
  const out = buf(0.8); sine(out, 220, 0, 0.8, 0.8, 3);
  const r = readSound(out, SR, "x.wav");
  assert.equal(r.type, "oneshot"); assert.equal(r.name, "A3");
  assert.ok(Math.abs(r.cents) < 10); assert.ok(r.fit > 0.7, "fit " + r.fit);
  const s = buf(0.8); sine(s, 225, 0, 0.8, 0.8, 3);
  const q = readSound(s, SR, "y.wav");
  assert.equal(q.name, "A3"); assert.ok(q.cents > 30 && q.cents < 48, "cents " + q.cents); assert.ok(q.fit < r.fit);
});

test("a noise burst is a one-shot that shows faint", () => {
  const out = buf(0.3); let seed = 1;
  for (let i = 0; i < out.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; out[i] = ((seed / 2 ** 32) * 2 - 1) * Math.exp(-i / 2000); }
  const r = readSound(out, SR, "snare.wav");
  assert.equal(r.type, "oneshot"); assert.ok(r.fit < 0.3, "fit " + r.fit);
});

test("a C major loop at 124 BPM", () => {
  const r = readSound(loop(124, 4, [60, 64, 67], 36), SR, "a.wav");
  assert.equal(r.type, "loop"); assert.equal(r.name, "C");
  assert.ok(Math.abs(r.bpm - 124) <= 1, "bpm " + r.bpm); assert.ok(r.keyFit > 0.5, "keyFit " + r.keyFit);
});

test("a short A minor loop at 90 BPM (tiled for the tempo)", () => {
  const r = readSound(loop(90, 2, [57, 60, 64], 33), SR, "b.wav");
  assert.equal(r.type, "loop"); assert.equal(r.name, "Am");
  assert.ok(Math.abs(r.bpm - 90) <= 1, "bpm " + r.bpm);
});

test("silence reads as nothing; names and opacity", () => {
  assert.equal(readSound(buf(1), SR), null);
  assert.equal(noteName(61), "C#4"); assert.equal(keyName(9, true), "Am");
  assert.equal(opacityOf(0), 0.2); assert.equal(opacityOf(1), 1); assert.equal(opacityOf(5), 1);
});

test("search words", () => {
  const { text, terms } = readTerms("kick note:C#3 bpm:124 key:Am");
  assert.equal(text, "kick"); assert.equal(terms.length, 3);
  const shot = { type: "oneshot", note: 49, name: "C#3" };
  assert.ok(readMatches(shot, readTerms("note:C#").terms)); assert.ok(readMatches(shot, readTerms("note:C#3").terms));
  assert.ok(!readMatches(shot, readTerms("note:C#4").terms)); assert.ok(!readMatches(shot, readTerms("bpm:120").terms));
  const lp = { type: "loop", key: 9, minor: true, bpm: 124 };
  assert.ok(readMatches(lp, readTerms("key:Am bpm:122 type:loop").terms)); assert.ok(!readMatches(lp, readTerms("key:A").terms));
  assert.ok(!readMatches(undefined, readTerms("type:loop").terms)); assert.ok(readMatches(undefined, []));
});
