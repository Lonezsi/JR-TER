// project.js keeps a DAW project in the browser, under the key #/daw (and the classic daw.html before it) uses.
import test from "node:test";
import assert from "node:assert/strict";
import { keyFor, defaultSong, loadProject, saveProject } from "../../web/daw/project.js";

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

test("a library song has its own key, the loose project another", () => {
  assert.equal(keyFor("12"), "jriter-daw:song:12");
  assert.equal(keyFor(null), "jriter-daw");
  assert.equal(keyFor(""), "jriter-daw");
});

test("a new project is one empty piano track", () => {
  const s = defaultSong();
  assert.equal(s.bpm, 120);
  assert.equal(s.tracks.length, 1);
  assert.equal(s.tracks[0].instrument, "piano");
  assert.equal(s.tracks[0].notes.length, 0);
});

test("save and load give the same song back", () => {
  const st = memory(), s = defaultSong();
  s.bpm = 97; s.tracks[0].notes.push({ pitch: 62, start: 1, length: 0.5, velocity: 80 });
  assert.equal(saveProject(st, keyFor(3), s), true);
  const back = loadProject(st, keyFor(3));
  assert.equal(back.bpm, 97);
  assert.equal(back.tracks[0].notes[0].pitch, 62);
  assert.equal(loadProject(st, keyFor(4)), null);
});

test("unreadable storage is no project, and a full one says so", () => {
  const st = memory();
  st.setItem("jriter-daw", "{not json");
  assert.equal(loadProject(st, "jriter-daw"), null);
  const full = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
  assert.equal(saveProject(full, "jriter-daw", defaultSong()), false);
});

test("keepProject saves a copy under jriter-daw:kept:<time>, or null when storage is full", async () => {
  const { keepProject } = await import("../../web/daw/project.js");
  const st = memory(), s = defaultSong();
  s.bpm = 88;
  const key = keepProject(st, s, 5);
  assert.equal(key, "jriter-daw:kept:5");
  assert.equal(loadProject(st, key).bpm, 88);
  const full = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
  assert.equal(keepProject(full, s), null);
});
