// The group operations behind FL's keys in the playlist and the channel rack.
import { test } from "node:test";
import assert from "node:assert/strict";
import { moveClips, pasteClips, duplicateClips, quantizeClips, removeClips, MAX_LANES } from "../../web/daw/playlist.js";
import { cloneTrack, usePattern } from "../../web/daw/pattern.js";
import { rotateNotes } from "../../web/daw/rackops.js";

const clip = (lane, start, length = 1, pattern = 0) => ({ pattern, lane, start, length, offset: 0 });

test("clips move as a group and stay on the playlist", () => {
  const a = [clip(0, 2), clip(3, 4)];
  moveClips(a, -5, -10);
  assert.deepEqual(a.map((c) => [c.lane, c.start]), [[0, 0], [3, 2]]);
  moveClips(a, 99, 0);
  assert.equal(a[1].lane, MAX_LANES - 1);
});

test("duplicate goes after the group's span in whole bars; paste lands where asked", () => {
  const song = { clips: [clip(0, 0, 1), clip(1, 1, 0.5)] };
  const made = duplicateClips(song, song.clips.slice());
  assert.deepEqual(made.map((c) => [c.lane, c.start]), [[0, 2], [1, 3]]);
  const pasted = pasteClips(song, [clip(0, 5), clip(0, 6)], 10);
  assert.deepEqual(pasted.map((c) => c.start), [10, 11]);
  assert.equal(song.clips.length, 6);
  removeClips(song, made);
  assert.equal(song.clips.length, 4);
});

test("quantize snaps clip starts to the grid", () => {
  const a = [clip(0, 1.3)];
  quantizeClips(a, 0.5);
  assert.equal(a[0].start, 1.5);
});

test("a cloned channel carries its notes in every pattern", () => {
  const song = { pattern: 0, bars: 1, tracks: [{ name: "Kick", key: 36, notes: [{ pitch: 36, start: 0, length: 0.25, velocity: 100 }], mute: true }],
    patterns: [{ name: "A", tracks: [] }, { name: "B", tracks: [{ notes: [{ pitch: 36, start: 1, length: 0.25, velocity: 90 }] }] }] };
  const i = cloneTrack(song, 0);
  assert.equal(i, 1);
  assert.equal(song.tracks[1].name, "Kick 2");
  assert.equal(song.tracks[1].mute, false);
  assert.equal(song.tracks[1].notes.length, 1);
  usePattern(song, 1);
  assert.equal(song.tracks[1].notes[0].start, 1, "pattern B's notes came along");
});

test("notes shift round the pattern, a sixteenth at a time", () => {
  const t = { notes: [{ pitch: 36, start: 0, length: 0.25, velocity: 100 }, { pitch: 36, start: 3.75, length: 0.25, velocity: 100 }] };
  rotateNotes(t, 1, 16);
  assert.deepEqual(t.notes.map((n) => n.start), [0.25, 0]);
  rotateNotes(t, -1, 16);
  assert.deepEqual(t.notes.map((n) => n.start), [0, 3.75]);
});
