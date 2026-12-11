import test from "node:test";
import assert from "node:assert/strict";
import { parseMidi, writeMidi, songToText, textToSong } from "../../web/daw/midi.js";

test("parses running status, velocity-0 note-off and tempo", () => {
  const trk = [
    0, 0xff, 0x51, 3, 0x09, 0x27, 0xc0, // 600000 us = 100 bpm
    0, 0x90, 60, 100,
    0x60, 62, 80, // running status, note on at 96 ticks
    0x60, 60, 0, // running status, velocity 0 = off at 192
    0x60, 62, 0, // off at 288
    0, 0xff, 0x2f, 0,
  ];
  const f = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, trk.length, ...trk];
  const m = parseMidi(new Uint8Array(f));
  assert.equal(m.bpm, 100);
  assert.equal(m.tracks.length, 1);
  assert.deepEqual(m.tracks[0].notes, [
    { pitch: 60, start: 0, length: 2, velocity: 100 },
    { pitch: 62, start: 1, length: 2, velocity: 80 },
  ]);
});

const song = {
  bpm: 133, bars: 2,
  tracks: [
    { name: "Lead", instrument: "piano", volume: 0.7, notes: [{ pitch: 64, start: 0.5, length: 1.25, velocity: 99 }, { pitch: 67, start: 2, length: 0.5, velocity: 70 }] },
    { name: "Kick", instrument: "drums", channel: 9, notes: [{ pitch: 36, start: 0, length: 0.25, velocity: 120 }] },
  ],
};

test("writeMidi then parseMidi keeps the notes", () => {
  const m = parseMidi(writeMidi(song));
  assert.equal(m.bpm, 133);
  assert.equal(m.tracks.length, 2);
  assert.equal(m.tracks[0].name, "Lead");
  assert.deepEqual(m.tracks[0].notes, song.tracks[0].notes);
  assert.deepEqual(m.tracks[1].notes, song.tracks[1].notes);
  assert.equal(m.tracks[1].channel, 9);
});

test("text format round trips", () => {
  const back = textToSong(songToText(song));
  assert.equal(back.bpm, 133);
  assert.equal(back.bars, 2);
  assert.deepEqual(back.tracks[0].notes, song.tracks[0].notes);
  assert.equal(back.tracks[0].volume, 0.7);
});

test("text format rejects other files and newer versions", () => {
  assert.throws(() => textToSong(JSON.stringify({ format: "jriter-daw", version: 99 })), /newer/);
  assert.throws(() => textToSong("{}"), /not a JR!TER/);
  assert.throws(() => textToSong("nope"), /JSON/);
  assert.throws(() => parseMidi(new Uint8Array([1, 2, 3, 4])), /not a MIDI/);
});

test("chords and scripts are saved with the song (version 7)", () => {
  const text = songToText({ ...song, chords: { chords: [{ symbol: "Dm9", beats: 2 }], voiceLead: false, strumMs: 10, velocity: 80 },
    scripts: [{ name: "Mine", code: "each note:\n  pitch += 1", values: { x: 3 } }] });
  assert.equal(JSON.parse(text).version, 14);
  const back = textToSong(text);
  assert.equal(back.chords.chords[0].symbol, "Dm9");
  assert.equal(back.chords.voiceLead, false);
  assert.deepEqual(back.scripts, [{ name: "Mine", code: "each note:\n  pitch += 1", values: { x: 3 } }]);
});

test("a version 1 file still opens, with the default chords and scripts", () => {
  const old = JSON.stringify({ format: "jriter-daw", version: 1, bpm: 100, bars: 2, tracks: [{ name: "A", instrument: "bass", notes: [] }] });
  const s = textToSong(old);
  assert.equal(s.bpm, 100);
  assert.equal(s.chords.chords[0].symbol, "Cmaj9");
  assert.equal(s.scripts.length, 9);
});

test("patterns, swing and key round trip (version 12)", () => {
  const notes = [0, 1, 2, 3].map((i) => ({ pitch: 36, start: i, length: 0.25, velocity: 90 }));
  const s = { bpm: 120, bars: 2, swing: 0.4, pattern: 1, scripts: [], chords: null,
    patterns: [{ name: "A", tracks: [{ notes: [{ pitch: 60, start: 0, length: 1, velocity: 80 }] }] }, { name: "B", tracks: [] }],
    tracks: [{ name: "Kick", instrument: "drums", key: 36, volume: 0.8, notes }] };
  const back = textToSong(songToText(s));
  assert.equal(back.swing, 0.4);
  assert.equal(back.pattern, 1);
  assert.equal(back.patterns.length, 2);
  assert.equal(back.tracks[0].key, 36);
  assert.deepEqual(back.tracks[0].notes, notes);
  assert.equal("steps" in back.tracks[0], false);
  assert.equal(JSON.parse(songToText(back)).version, 14);
  assert.ok(!songToText(back).includes('"steps"'), "no steps in the saved text");
  assert.equal(back.patterns[0].tracks[0].notes.length, 1);
});

test("a version 2 file opens as one pattern with its notes", () => {
  const old = JSON.stringify({ format: "jriter-daw", version: 2, bpm: 100, bars: 2, tracks: [{ name: "A", instrument: "bass", notes: [{ pitch: 40, start: 1, length: 1, velocity: 90 }] }] });
  const s = textToSong(old);
  assert.equal(s.patterns.length, 1);
  assert.equal(s.tracks[0].notes.length, 1);
  assert.equal("steps" in s.tracks[0], false);
  assert.equal(s.tracks[0].key, 60);
});

import { songToText as _toText, textToSong as _fromText } from "../../web/daw/midi.js";
test("song format v4 keeps clips and mode; a v3 file opens with none", () => {
  const s = _fromText(_toText({ bpm: 120, bars: 2, swing: 0, pattern: 0, patterns: [{ name: "A", tracks: [] }], tracks: [{ name: "T", instrument: "piano", notes: [] }] }));
  s.clips = [{ pattern: 0, lane: 1, start: 2, length: 3, offset: 0 }]; s.mode = "song";
  const back = _fromText(_toText(s));
  assert.deepEqual(back.clips, s.clips);
  assert.equal(back.mode, "song");
  const old = JSON.parse(_toText(s)); old.version = 3; delete old.clips; delete old.mode;
  const o = _fromText(JSON.stringify(old));
  assert.deepEqual(o.clips, []);
  assert.equal(o.mode, "pattern");
});

// ---- song format 12: steps are notes, swing is a playback rule ----
import { allNotes as _allNotes, stepsToNotes as _stepsToNotes, cleanSteps as _cleanSteps } from "../../web/daw/pattern.js";

const v11 = (swing) => ({
  format: "jriter-daw", version: 11, bpm: 120, bars: 2, swing, pattern: 1,
  tracks: [{ name: "Kick", instrument: "drums", key: 36 }, { name: "Lead", instrument: "piano" }],
  patterns: [
    { name: "A", tracks: [{ notes: [], steps: [{ velocity: 100, pitch: 36 }] }, { notes: [] }] },
    { name: "B", tracks: [
      { notes: [{ pitch: 40, start: 0.25, length: 0.5, velocity: 90 }, { pitch: 41, start: 1, length: 1, velocity: 90 }],
        steps: [{ velocity: 100, pitch: 36 }, { velocity: 70, pitch: 38 }, null, null, { velocity: 90, pitch: 42 }] },
      { notes: [{ pitch: 60, start: 0, length: 1, velocity: 100 }], steps: [] },
    ] },
  ],
});
// What a version 11 file played: its roll notes as they are, its steps repeated over the bars and swung.
const oldPlay = (raw, p, t, swing) => {
  const tr = raw.patterns[p].tracks[t];
  return [...tr.notes, ..._stepsToNotes(_cleanSteps(tr.steps), swing, raw.bars)];
};
const sortNotes = (l) => l.map((n) => [n.start, n.pitch, n.length, n.velocity]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

test("a version 11 file opens with its steps as notes, and plays the same", () => {
  for (const swing of [0, 0.5]) {
    const raw = v11(swing);
    const song = textToSong(JSON.stringify(raw));
    assert.equal(song.tracks.some((t) => "steps" in t), false);
    assert.equal(song.patterns.some((p) => p.tracks.some((t) => "steps" in t)), false, "patterns carry no steps");
    // pattern B is the open one: playback of its tracks matches the old way, to under a millisecond (0.002 beat at 120 bpm)
    for (const t of [0, 1]) {
      const was = sortNotes(oldPlay(raw, 1, t, swing)), now = sortNotes(_allNotes(song.tracks[t], song));
      assert.equal(now.length, was.length);
      now.forEach((n, i) => { assert.ok(Math.abs(n[0] - was[i][0]) < 0.002, `swing ${swing} track ${t} note ${i}: ${n[0]} vs ${was[i][0]}`); assert.deepEqual(n.slice(1), was[i].slice(1)); });
    }
    // pattern A (not open) was converted too
    const a = song.patterns[0].tracks[0].notes;
    assert.deepEqual(a.map((n) => n.start), [0, 4]);
  }
});

test("a version 11 roll note on an odd sixteenth is not swung by the new rule (it never was)", () => {
  const raw = v11(1);
  raw.patterns[1].tracks[0].notes = [{ pitch: 40, start: 0.25, length: 0.5, velocity: 90 }];
  raw.patterns[1].tracks[0].steps = [];
  const song = textToSong(JSON.stringify(raw));
  const played = _allNotes(song.tracks[0], song)[0].start;
  assert.ok(Math.abs(played - 0.25) < 0.002, String(played));
  const kept = song.tracks[0].notes[0].start;
  assert.ok(kept > 0.25 && kept - 0.25 < 0.001, "moved off the grid by 1/1024 beat: " + kept);
});

test("a version 12 file round trips with nothing changed and no steps", () => {
  const song = textToSong(JSON.stringify(v11(0.3)));
  const text = songToText(song);
  assert.equal(JSON.parse(text).version, 14);
  assert.ok(!text.includes('"steps"'));
  const back = textToSong(text);
  assert.deepEqual(back.tracks.map((t) => t.notes), song.tracks.map((t) => t.notes));
  assert.deepEqual(back.patterns, song.patterns);
  assert.equal(songToText(back), text);
});

test("a track's roll choice (piano or drums) is kept, anything else is dropped", () => {
  const mk = (roll) => ({ name: "T", instrument: "bass", key: 36, volume: 0.8, notes: [], ...(roll ? { roll } : {}) });
  const song = { bpm: 120, bars: 1, tracks: [mk("drums"), mk("piano"), mk("junk"), mk()], patterns: [{ name: "P", tracks: [{ notes: [] }, { notes: [] }, { notes: [] }, { notes: [] }] }] };
  const back = textToSong(songToText(song));
  assert.deepEqual(back.tracks.map((t) => t.roll), ["drums", "piano", undefined, undefined]);
});

test("fine pitch is kept per note in the text, clamped to a semitone, and left out when 0", () => {
  const song = textToSong(JSON.stringify({ format: "jriter-daw", version: 14, bpm: 120, bars: 1, tracks: [{ name: "P", instrument: "piano",
    notes: [{ pitch: 60, start: 0, length: 1, velocity: 90, fine: 25 }, { pitch: 62, start: 1, length: 1, velocity: 90, fine: 400 }, { pitch: 64, start: 2, length: 1, velocity: 90, fine: 0 }] }] }));
  const notes = song.tracks[0].notes;
  assert.equal(notes[0].fine, 25);
  assert.equal(notes[1].fine, 100);
  assert.ok(!("fine" in notes[2]));
  assert.equal(textToSong(songToText(song)).tracks[0].notes[0].fine, 25);
});

test("fine pitch goes into a .mid as pitch bend and comes back from one", () => {
  const song = { bpm: 120, tracks: [{ name: "P", notes: [
    { pitch: 60, start: 0, length: 1, velocity: 90, fine: 50 },
    { pitch: 62, start: 1, length: 1, velocity: 90 },
    { pitch: 64, start: 2, length: 1, velocity: 90, fine: -25 }] }] };
  const back = parseMidi(writeMidi(song)).tracks[0].notes;
  assert.deepEqual(back.map((n) => n.fine), [50, undefined, -25]);
  assert.deepEqual(back.map((n) => n.pitch), [60, 62, 64]);
});
