// midi.js: read and write Standard MIDI Files, and the DAW's own text format.
// Pure functions, no DOM, so it runs in the browser and in Node (tests/daw).
// Times are in beats (a quarter note = 1). A song looks like:
//   { bpm, bars, tracks: [{ name, instrument, channel, program, volume, mute, solo,
//                           notes: [{ pitch 0-127, start, length, velocity 1-127, fine? -100..100 cents }] }] }

export const TEXT_FORMAT = "jriter-daw";
export const TEXT_VERSION = 14; // 2 added chords and scripts, 3 patterns, steps and swing, 4 clips and mode, 5 the mixer, 6 samples and audio clips, 7 automation, 8 clips at sixteenths of a bar and one-shot samples, 9 sample tempo and stretch, 10 routing (any number of buses, out, a send per bus), 11 rack effects (comp, drive, delay, reverb in rack.js units: ms, %, dB), 12 no steps (the Drumroll is a grid over the notes; swing is a playback rule on notes on odd sixteenths), 13 stretched clips (span), 14 fine pitch per note (cents); older files still open

import { cleanAutomation } from "./automation.js";
import { DEFAULT_PROGRESSION } from "./chords.js";
import { defaultScripts } from "./script.js";
import { cleanSample } from "./sampler.js";
import { cleanJsynth } from "./jsynth.js";
import { cleanGlide, cleanVib } from "./glide.js";
import { cleanClips, cleanLoop } from "./playlist.js";
import { cleanTrackMix, cleanMixer, defaultMixer, upgradeOldFx } from "./mixer.js";
import { withPatterns, cleanSteps, stepsToNotes, STEP_BEATS, defaultKey, BURIED_DAYS, BURIED_MOST } from "./pattern.js";

// Pitch bend <-> cents, for a bend range of 2 semitones (the General MIDI default): 100 cents = 4096.
const bendOfCents = (c) => (Number.isFinite(c) && c ? Math.max(0, Math.min(16383, 8192 + Math.round((Math.max(-100, Math.min(100, c)) / 100) * 4096))) : 8192);
const centsOfBend = (b) => { const c = Math.max(-100, Math.min(100, Math.round(((b - 8192) / 4096) * 100))); return Math.abs(c) < 1 ? 0 : c; };

export function parseMidi(buf) {
  const d = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let p = 0;
  const u32 = () => ((d[p++] << 24) | (d[p++] << 16) | (d[p++] << 8) | d[p++]) >>> 0;
  const u16 = () => (d[p++] << 8) | d[p++];
  const tag = () => String.fromCharCode(d[p++], d[p++], d[p++], d[p++]);
  if (tag() !== "MThd") throw new Error("That is not a MIDI file.");
  const hlen = u32();
  const format = u16(), ntracks = u16(), division = u16();
  p = 8 + hlen;
  if (division & 0x8000) throw new Error("SMPTE time MIDI files are not supported.");
  const ppq = division;
  let tempo = null;
  const tracks = [];
  for (let t = 0; t < ntracks && p < d.length; t++) {
    const id = tag(), len = u32(), end = Math.min(p + len, d.length);
    if (id !== "MTrk") { p = end; continue; }
    const track = { name: "", channel: 0, program: 0, notes: [] };
    const open = new Map();
    let tick = 0, status = 0, sawChannel = false;
    const bend = new Array(16).fill(8192); // per channel; a note takes the bend it starts under as its fine pitch
    const vlq = () => { let v = 0, b; do { b = d[p++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80 && p < end); return v; };
    const close = (key, at) => {
      const o = open.get(key);
      if (!o) return;
      open.delete(key);
      track.notes.push({ pitch: o.pitch, start: o.tick / ppq, length: Math.max(1 / 64, (at - o.tick) / ppq), velocity: o.vel, ...(o.fine ? { fine: o.fine } : {}) });
    };
    while (p < end) {
      tick += vlq();
      const b = d[p];
      if (b === 0xff) {
        p++;
        const type = d[p++], n = vlq();
        if (type === 0x03 && !track.name) track.name = String.fromCharCode(...d.slice(p, p + n));
        if (type === 0x51 && tempo === null && n === 3) tempo = 60000000 / ((d[p] << 16) | (d[p + 1] << 8) | d[p + 2]);
        p += n;
        if (type === 0x2f) break;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) { p++; p += vlq(); continue; }
      if (b & 0x80) { status = b; p++; }
      const hi = status & 0xf0, ch = status & 0x0f;
      const two = hi === 0xc0 || hi === 0xd0;
      const a = d[p++], v = two ? 0 : d[p++];
      if (hi === 0x90 && v > 0) {
        if (!sawChannel) { track.channel = ch; sawChannel = true; }
        close(ch * 128 + a, tick); // a retriggered note ends the earlier one
        open.set(ch * 128 + a, { pitch: a, tick, vel: v, fine: centsOfBend(bend[ch]) });
      } else if (hi === 0x80 || hi === 0x90) close(ch * 128 + a, tick);
      else if (hi === 0xc0) track.program = a;
      else if (hi === 0xe0) bend[ch] = (v << 7) | a;
    }
    for (const key of [...open.keys()]) close(key, tick);
    track.notes.sort((x, y) => x.start - y.start || x.pitch - y.pitch);
    if (track.notes.length) tracks.push(track);
    p = end;
  }
  const bpm = Math.round((tempo || 120) * 100) / 100;
  let last = 0;
  for (const t of tracks) for (const n of t.notes) last = Math.max(last, n.start + n.length);
  return { format, ppq, bpm, bars: Math.max(1, Math.ceil(last / 4)), tracks };
}

export function writeMidi(song) {
  const PPQ = 480, out = [];
  const b = (...x) => out.push(...x);
  const u32 = (v) => b((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  const u16 = (v) => b((v >> 8) & 255, v & 255);
  const chunk = (events) => { b(0x4d, 0x54, 0x72, 0x6b); u32(events.length); for (const e of events) out.push(e); };
  const vlq = (v) => { const r = [v & 0x7f]; while ((v >>= 7)) r.unshift((v & 0x7f) | 0x80); return r; };
  b(0x4d, 0x54, 0x68, 0x64); u32(6); u16(1); u16(song.tracks.length + 1); u16(PPQ);
  const us = Math.round(60000000 / song.bpm);
  chunk([0, 0xff, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255, 0, 0xff, 0x2f, 0]);
  song.tracks.forEach((t, i) => {
    const ev = [], ch = t.channel ?? (i % 15 >= 9 ? (i % 15) + 1 : i % 15);
    const name = [...new TextEncoder().encode(t.name || "")];
    ev.push(0, 0xff, 0x03, ...vlq(name.length), ...name);
    ev.push(0, 0xc0 | ch, (t.program ?? 0) & 127);
    const list = [];
    for (const n of t.notes) {
      const s = Math.round(n.start * PPQ), e = s + Math.max(1, Math.round(n.length * PPQ));
      list.push({ at: s, on: 1, n }, { at: e, on: 0, n });
    }
    list.sort((x, y) => x.at - y.at || x.on - y.on);
    // fine pitch goes out as pitch bend (the common range of 2 semitones each way), set just before
    // each note that needs a different one; it is per channel, so notes that overlap share the latest
    let at = 0, bent = 8192;
    for (const x of list) {
      const want = x.on ? bendOfCents(x.n.fine) : bent;
      if (want !== bent) { ev.push(...vlq(x.at - at), 0xe0 | ch, want & 0x7f, (want >> 7) & 0x7f); at = x.at; bent = want; }
      ev.push(...vlq(x.at - at), (x.on ? 0x90 : 0x80) | ch, x.n.pitch, x.on ? x.n.velocity : 0);
      at = x.at;
    }
    if (bent !== 8192) ev.push(0, 0xe0 | ch, 0, 0x40);
    ev.push(0, 0xff, 0x2f, 0);
    chunk(ev);
  });
  return new Uint8Array(out);
}

export function songToText(song) {
  return JSON.stringify({
    format: TEXT_FORMAT,
    version: TEXT_VERSION,
    about: "A JR!TER DAW song. bpm = tempo; bars = loop length (4 beats each); swing 0-1 delays every note that " +
      "starts exactly on an odd sixteenth (the 2nd, 4th, ... of a bar) by swing times an eighth of a beat when it plays; the notes stay on the grid. tracks are the channels: instrument (piano, pad, bass, pluck, drums, jsynth, sampler), " +
      "key = the pitch a new drum grid cell plays, volume 0-1. roll (optional) is how the Roll shows the track: piano (the piano roll) or drums (the drum grid); left out, drum channels and one-shot samples show the grid. patterns hold the music: each pattern has, per " +
      "track in the same order, notes (pitch is a MIDI number, 60 = middle C; start and length are in " +
      "beats; velocity 1-127; fine, optional, is cents off the pitch, -100 to 100, and drums ignore it; glide, optional, makes it a glidy note: it slides into its pitch from the latest note before it on the track (of a chord, the nearest in pitch) over its length, along a curve written like CSS easing, [x1, y1, x2, y2], x 0-1 through the note, y 0 the old pitch to 1 its own; from, optional on a glidy note, is the pitch its slide starts at instead of the note before; vib, optional, is vibrato: [depth in cents, rate in Hz], growing in over the first 30% of the note). The drum grid is a grid of sixteenths over these same notes: one note, a sixteenth long, " +
      "starting on the grid is one lit cell (versions before 12 had steps too; they open as notes). A pattern may have a hue (0-359), the colour it shows with; left out, it is its index times 67. pattern = the index of the pattern open in " +
      "the editor. buried (optional) holds deleted patterns for 30 days, newest first: at (ms since 1970), pattern (as in patterns), clips (as below, without pattern); " +
      "the pattern menu brings one back. clips place patterns on the song timeline: pattern (index), lane, start, length and offset, all in bars (down to a sixteenth of a bar); " +
      "a clip longer than its pattern repeats it; a clip with span is stretched: it plays span bars of its pattern (from offset) in its length bars, faster or slower (older versions of the DAW play it 1:1); mode is song or pattern, what Play plays; loop (optional) is the Layout's loop range, from and to in bars, and in song mode Play loops it (older versions of the DAW ignore it). Edit it by hand and open it again in the DAW (#/daw, More, Open a song file). chords is the chord editor's " +
      "progression (symbols like Cmaj9 or G13/B, beats each, how to voice them); it is only a way to " +
      "write notes, so the notes are the music. scripts are note scripts (see web/daw/script.js for " +
      "the language): name, code, and the values of the sliders its params make. Mixer: each track has pan " +
      "(-1..1), sends (one per bus, in bus order: how much goes to that bus, 0..1), out (where its fader goes: m for the " +
      "master, b0 for the first bus, and so on) and fx, its insert effects in order " +
      "(eq, comp (threshold dB, ratio, attack and release ms, knee dB, makeup dB), drive (amount %, mix %, output dB), delay (time ms, feedback %, tone Hz, mix %), reverb (size seconds, predelay ms, tone Hz, mix %), limiter (threshold, ceiling in dB, attack, release in ms), each with its settings; on = false bypasses it; fold = true shows only its name in the mixer; eq has bands instead, up to 24 of { id, type, freq in Hz, gain in dB, q, on }, the same as a song's Sound tab). mixer holds the master " +
      "(volume, fx, whose last card starts as a limiter at -1 dB so the sum never clips; limited = true once that card exists, so taking it out sticks) and the buses (2 to 16; each has name, volume, pan, mute, out and fx; " +
      "a bus may go out to another bus but never in a loop). A track with instrument sampler has a sample " +
      "from the library: src is where its audio comes from, start and end are seconds (end 0 = to the end), root is the " +
      "MIDI pitch that plays it as it is, slices are cut points in seconds (with cuts, root plays piece 1, root+1 piece 2, and so on). oneshot true means every note plays the whole sound, whatever the note length (a drum hit or an effect); src may be /api/samples/ID/audio, one of your own one-shots. " +
      "A track with instrument jsynth is the JR!TER synth: synth holds its settings (oscillators, unison, noise, filter, envelopes, LFO, glide, mono; read web/daw/jsynth.js for each field and its range). " +
      "A clip with track instead of pattern is an audio clip: it plays that track's sample from offset bars in, for length bars. " +
      "automation is knobs that move over time: each lane has a target (t0.volume, t0.pan, t0.send0, t0.fx1.mix for the second effect of track 0, " +
      "master.volume, master.fx0.mix, bus0.volume, bus2.pan) and points of { beat, value }, sorted by beat (4 beats a bar), the value in the knob's own range; " +
      "the value slides in a straight line between points and holds before the first and after the last.",
    bpm: song.bpm,
    bars: song.bars,
    swing: song.swing || 0,
    pattern: song.pattern || 0,
    mode: song.mode === "song" ? "song" : "pattern",
    clips: (song.clips || []).map((c) => ({ ...c })),
    loop: cleanLoop(song.loop) || undefined,
    chords: song.chords ?? JSON.parse(JSON.stringify(DEFAULT_PROGRESSION)),
    mixer: cleanMixer(song.mixer),
    automation: cleanAutomation(song.automation, song),
    scripts: (song.scripts ?? defaultScripts()).map((x) =>({ name: x.name, code: x.code, values: { ...x.values } })),
    tracks: song.tracks.map((t) => ({
      name: t.name, instrument: t.instrument, key: t.key ?? defaultKey(t.instrument), volume: t.volume ?? 0.8,
      mute: !!t.mute, solo: !!t.solo, ...cleanTrackMix(t, cleanMixer(song.mixer).buses.length),
      ...(cleanSample(t.sample) ? { sample: cleanSample(t.sample) } : {}),
      ...(t.instrument === "jsynth" ? { synth: cleanJsynth(t.synth) } : {}),
      ...(t.roll === "piano" || t.roll === "drums" ? { roll: t.roll } : {}),
    })),
    patterns: withPatterns(song),
    ...(song.buried && song.buried.length ? { buried: song.buried } : {}),
  }, null, 1);
}

export function textToSong(text) {
  let j;
  try { j = JSON.parse(text); } catch { throw new Error("That is not a song file (not valid JSON)."); }
  if (!j || j.format !== TEXT_FORMAT) throw new Error("That is not a JR!TER DAW song.");
  if (j.version > TEXT_VERSION) throw new Error("That song is from a newer version of the DAW.");
  if ((j.version ?? 1) < 11) upgradeOldFx(j); // comp, dist, delay, reverb were in seconds and 0..1 before rack.js
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  const readNotes = (list) => (Array.isArray(list) ? list : []).map((n) => ({
    pitch: Math.min(127, Math.max(0, Math.round(num(n.pitch, 60)))),
    start: Math.max(0, num(n.start, 0)),
    length: Math.max(1 / 64, num(n.length, 0.25)),
    velocity: Math.min(127, Math.max(1, Math.round(num(n.velocity, 90)))),
    // fine pitch in cents, only when it is not 0 (so older songs and files stay as they were)
    ...(Math.round(num(n.fine, 0)) ? { fine: Math.min(100, Math.max(-100, Math.round(n.fine))) } : {}),
    // a glidy note's curve (glide.js), only on glidy notes
    ...(cleanGlide(n.glide) ? { glide: cleanGlide(n.glide) } : {}),
    ...(cleanVib(n.vib) ? { vib: cleanVib(n.vib) } : {}),
    ...(cleanGlide(n.glide) && Number.isInteger(n.from) && n.from >= 0 && n.from <= 127 ? { from: n.from } : {}),
  }));
  const rawTracks = Array.isArray(j.tracks) ? j.tracks : [];
  const song = {
    bpm: Math.min(300, Math.max(20, num(j.bpm, 120))),
    bars: Math.min(64, Math.max(1, Math.round(num(j.bars, 4)))),
    swing: Math.min(1, Math.max(0, num(j.swing, 0))),
    chords: readChords(j.chords),
    scripts: readScripts(j.scripts),
    mixer: cleanMixer(j.mixer),
    tracks: rawTracks.map((t, i) => {
      const instrument = String(t.instrument ?? "piano");
      return {
        name: String(t.name ?? "Track " + (i + 1)),
        instrument,
        key: Math.min(127, Math.max(0, Math.round(num(t.key, defaultKey(instrument))))),
        volume: Math.min(1, Math.max(0, num(t.volume, 0.8))),
        mute: !!t.mute, solo: !!t.solo, ...cleanTrackMix(t, cleanMixer(j.mixer).buses.length),
        notes: [],
        ...(cleanSample(t.sample) ? { sample: cleanSample(t.sample) } : {}),
        ...(instrument === "jsynth" ? { synth: cleanJsynth(t.synth) } : {}),
        ...(t.roll === "piano" || t.roll === "drums" ? { roll: t.roll } : {}),
      };
    }),
  };
  // Before version 12 a pattern track also had steps (16 sixteenths, repeated over the loop, swung). They
  // open as notes. Roll notes sitting exactly on an odd sixteenth were never swung then, but would be now,
  // so with swing on they move 1/1024 beat later (off the grid, about 0.5 ms): the sound stays the same.
  const old = (j.version ?? 1) < 12;
  const readTrack = (t) => {
    const notes = readNotes(t && t.notes);
    if (!old) return { notes };
    if (song.swing > 0) for (const n of notes) { const k = Math.round(n.start / STEP_BEATS); if (k % 2 !== 0 && Math.abs(n.start - k * STEP_BEATS) < 1e-6) n.start += 1 / 1024; }
    notes.push(...stepsToNotes(cleanSteps(t && t.steps), 0, song.bars));
    return { notes };
  };
  if (Array.isArray(j.patterns) && j.patterns.length) {
    song.patterns = j.patterns.map((p, k) => ({
      name: String((p && p.name) ?? "Pattern " + (k + 1)),
      ...(p && Number.isFinite(p.hue) ? { hue: ((Math.round(p.hue) % 360) + 360) % 360 } : {}),
      tracks: (p && Array.isArray(p.tracks) ? p.tracks : []).map(readTrack),
    }));
    song.pattern = Math.min(song.patterns.length - 1, Math.max(0, Math.round(num(j.pattern, 0))));
  } else { // version 1 or 2: the notes sit in the tracks, and that is one pattern
    song.patterns = [{ name: "Pattern 1", tracks: [] }];
    song.pattern = 0;
    song.patterns[0].tracks = rawTracks.map((t) => ({ notes: readNotes(t && t.notes) }));
  }
  // the bin: entries past BURIED_DAYS leave on open; a pattern reads like the others, its clips like clips
  if (Array.isArray(j.buried)) {
    const since = Date.now() - BURIED_DAYS * 864e5;
    song.buried = j.buried.filter((b) => b && b.pattern && Number(b.at) > since).slice(0, BURIED_MOST).map((b) => ({
      at: Number(b.at),
      pattern: { name: String(b.pattern.name ?? "Pattern"), ...(Number.isFinite(b.pattern.hue) ? { hue: ((Math.round(b.pattern.hue) % 360) + 360) % 360 } : {}),
        tracks: (Array.isArray(b.pattern.tracks) ? b.pattern.tracks : []).map(readTrack) },
      clips: cleanClips((Array.isArray(b.clips) ? b.clips : []).map((c) => ({ ...c, pattern: 0 })), 1, song.tracks.length).map(({ pattern, ...c }) => c),
    }));
  }
  song.mode = j.mode === "song" ? "song" : "pattern";
  song.clips = cleanClips(j.clips, song.patterns.length, song.tracks.length);
  { const loop = cleanLoop(j.loop); if (loop) song.loop = loop; }
  song.automation = cleanAutomation(j.automation, song);
  const cur = song.patterns[song.pattern];
  song.tracks.forEach((t, i) => {
    const src = cur.tracks[i];
    if (src) t.notes = src.notes.map((n) => ({ ...n }));
  });
  return song;
}

function readChords(c) {
  const d = JSON.parse(JSON.stringify(DEFAULT_PROGRESSION));
  if (!c || !Array.isArray(c.chords)) return d;
  const chords = c.chords.filter((x) => x && typeof x.symbol === "string").map((x) => ({ ...x, beats: x.beats > 0 ? Number(x.beats) : 4 }));
  return { ...d, ...c, chords: chords.length ? chords : d.chords };
}
function readScripts(list) {
  if (!Array.isArray(list)) return defaultScripts();
  return list.filter((x) => x && typeof x.code === "string").map((x, i) => ({
    name: String(x.name ?? "Script " + (i + 1)), code: x.code, values: x.values && typeof x.values === "object" ? { ...x.values } : {},
  }));
}

// Turn a parsed MIDI file into a DAW song (instrument chosen from program / channel).
export function midiToSong(m, instrumentFor) {
  return {
    bpm: m.bpm, bars: Math.min(64, m.bars), swing: 0, pattern: 0, mode: "pattern", clips: [], automation: [], patterns: [{ name: "Pattern 1", tracks: [] }],
    chords: JSON.parse(JSON.stringify(DEFAULT_PROGRESSION)), scripts: defaultScripts(), mixer: defaultMixer(),
    tracks: m.tracks.map((t, i) => ({
      name: t.name || "Track " + (i + 1),
      instrument: instrumentFor(t.program, t.channel),
      channel: t.channel, program: t.program, volume: 0.8, mute: false, solo: false,
      key: defaultKey(instrumentFor(t.program, t.channel)), ...cleanTrackMix({}),
      notes: t.notes,
    })),
  };
}
