import test from "node:test";
import assert from "node:assert/strict";
import { songFromLibrary, vocalInserts, insertsOf } from "../../web/daw/fromsong.js";
import { textToSong, songToText } from "../../web/daw/midi.js";

const v = { id: 7, n: 3, duration: 20 };
const open = (parts) => { const r = songFromLibrary(parts); return { song: textToSong(r.text), left: r.left }; };

test("an arranged song becomes clips back to back on the render track", () => {
  const { song } = open({ versions: [v], arrangement: { enabled: true, bpm: 120, offset: 0.5, version_id: 7,
    clips: [{ from: 0, beats: 8 }, { from: 8, beats: 16 }, { from: 8, beats: 16 }] } });
  assert.equal(song.bpm, 120);
  assert.equal(song.mode, "song");
  assert.equal(song.tracks[0].name, "Render v3");
  assert.equal(song.tracks[0].sample.start, 0.5);
  assert.equal(song.tracks[0].sample.bpm, 120);
  assert.deepEqual(song.clips.map((c) => [c.start, c.length, c.offset]), [[0, 2, 0], [2, 4, 2], [6, 4, 2]]);
});

test("a song with no arrangement is one clip over the whole render", () => {
  const { song } = open({ versions: [{ id: 1, n: 1, duration: 20 }, v], arrangement: { enabled: false, clips: [{ from: 0, beats: 4 }] } });
  assert.equal(song.tracks[0].name, "Render v3");
  assert.equal(song.clips.length, 1);
  assert.equal(song.clips[0].length, 10); // 20 s at 120 bpm is 10 bars
});

test("each vocal take is its own track at its own start, trimmed to the grid", () => {
  const { song } = open({ versions: [v], takes: [
    { id: 1, name: "Lead", offset: 10.3, duration: 5, gain: 1, enabled: 1, chain: [] },
    { id: 2, label: "Double", offset: 0, duration: 4, gain: 1, enabled: 0, chain: [] }] });
  assert.equal(song.tracks.length, 3);
  const lead = song.tracks[1], at = song.clips[1].start;
  assert.ok(at >= 10.3 / 2 && at - 10.3 / 2 < 1 / 16);
  assert.ok(lead.sample.start >= 0 && lead.sample.start < 2 / 16 + 1e-6);
  assert.equal(lead.sample.src, "/api/vocals/1/audio");
  assert.equal(song.clips[1].lane, 1);
  assert.equal(song.clips[2].lane, 2);
  assert.equal(song.tracks[2].name, "Double");
  assert.equal(song.tracks[2].mute, true);
});

test("a vocal eq and limiter become live inserts, a gain becomes a Gain insert", () => {
  const r = vocalInserts({ gain: 2, fx: 1, chain: [
    { type: "eq", on: true, lowcut: 80, low: 0, midFreq: 3000, mid: 3, midQ: 1, high: -2 },
    { type: "limiter", on: true, threshold: -10, ceiling: -1, release: 100 }] });
  assert.deepEqual(r.fx.map((f) => f.type), ["eq", "limiter", "gain"]);
  assert.deepEqual(r.fx[0].bands.map((b) => b.type), ["highpass", "peaking", "highshelf"]);
  assert.equal(r.fx[1].threshold, -10);
  assert.ok(Math.abs(r.fx[2].db - 6.02) < 0.01);
});

test("a take whose edit is switched off keeps it, but not heard", () => {
  const r = vocalInserts({ gain: 1, fx: 0, chain: [{ type: "limiter", on: true, threshold: -9, ceiling: -1, release: 100 }] });
  assert.equal(r.fx[0].on, false);
});

test("autotune and sidechain are reported, not baked", () => {
  const { left, song } = open({ versions: [v], takes: [{ id: 1, name: "Lead", offset: 0, duration: 3, gain: 1, enabled: 1,
    chain: [{ type: "autotune", on: true }, { type: "sidechain", on: true }] }] });
  assert.deepEqual(left, [{ take: "Lead", kinds: ["autotune", "sidechain"] }]);
  assert.equal(song.tracks[1].fx.length, 0);
});

test("the render track gets the song's Effects chain, EQ bands included", () => {
  const sound = { rack_v: 2, bands: [{ id: "b1", type: "peaking", freq: 1000, gain: 3, q: 1, on: true }],
    rack: [{ id: "eq", kind: "eq", on: true }, { id: "c1", kind: "comp", on: true, threshold: -20, ratio: 4 }] };
  assert.equal(insertsOf({ ...sound, bypass: true }).length, 0);
  const { song } = open({ versions: [v], sound });
  const fx = song.tracks[0].fx;
  assert.deepEqual(fx.map((f) => f.type), ["eq", "comp"]);
  assert.equal(fx[0].bands[0].gain, 3);
  assert.equal(fx[1].threshold, -20);
});

test("it survives a round trip through the song text, and with no render there are only vocals", () => {
  const { song } = open({ versions: [], takes: [{ id: 5, name: "A", offset: 0, duration: 2, gain: 1, enabled: 1, chain: [] }] });
  assert.equal(song.tracks.length, 1);
  assert.equal(song.tracks[0].sample.src, "/api/vocals/5/audio");
  assert.equal(textToSong(songToText(song)).clips.length, 1);
});

test("more than fifteen takes wrap round the lanes", () => {
  const takes = Array.from({ length: 17 }, (_, i) => ({ id: i + 1, name: "T" + i, offset: 0, duration: 1, gain: 1, enabled: 1, chain: [] }));
  const { song } = open({ versions: [v], takes });
  assert.equal(song.clips.length, 18);
  assert.ok(song.clips.every((c) => c.lane >= 0 && c.lane < 16));
});
