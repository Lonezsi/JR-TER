import { test } from "node:test";
import assert from "node:assert/strict";
import { paramsOf, runOnTrack, newScript, copyScript } from "../../web/daw/scriptops.js";
import { DEFAULT_SCRIPTS } from "../../web/daw/script.js";

test("paramsOf gives the sliders of a good script and the mistake of a bad one", () => {
  const good = paramsOf(DEFAULT_SCRIPTS[0].code);
  assert.equal(good.error, "");
  assert.ok(Array.isArray(good.params));
  const bad = paramsOf("each note:\n  pitch += += 3\n");
  assert.ok(bad.error.length > 0);
  assert.deepEqual(bad.params, []);
});

test("runOnTrack: ok gives new notes without touching the song; no track and a broken script say why", () => {
  const notes = [{ pitch: 60, start: 0, length: 1, velocity: 90 }, { pitch: 62, start: 1, length: 1, velocity: 90 }];
  const song = { bpm: 120, bars: 1, swing: 0, tracks: [{ name: "Lead", notes: notes.map((n) => ({ ...n })), steps: [] }] };
  const up = { name: "Up", values: {}, code: "each note:\n  pitch += 12\n" };
  const r = runOnTrack(song, 0, up);
  assert.ok(r.ok);
  assert.deepEqual(r.notes.map((n) => n.pitch), [72, 74]);
  assert.deepEqual(song.tracks[0].notes.map((n) => n.pitch), [60, 62], "the song is not changed by running");
  assert.deepEqual(runOnTrack(song, 3, up), { ok: false, message: "There is no track to run it on." });
  const broken = runOnTrack(song, 0, { name: "x", values: {}, code: "each note:\n  pitch += += 3\n" });
  assert.equal(broken.ok, false);
  assert.ok(broken.message.length > 0);
});

test("newScript and copyScript return the index of the new one", () => {
  const list = [{ name: "A", code: "x", values: { a: 1 } }];
  assert.equal(newScript(list), 1);
  assert.equal(list[1].name, "Script 2");
  assert.equal(copyScript(list, 0), 1);
  assert.equal(list[1].name, "A copy");
  assert.deepEqual(list[1].values, { a: 1 });
  assert.notEqual(list[1].values, list[0].values);
});
