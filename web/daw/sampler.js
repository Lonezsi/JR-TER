// sampler.js: sounds from the library as instruments and clips. Pure functions (tests/daw),
// plus playSlice, the one place that touches Web Audio.
//
// A sampler is a track with instrument "sampler" and track.sample:
//   { name, src, seconds, start, end, root, slices }
//   src      where the audio comes from (/api/versions/ID/audio, /api/vocals/ID/audio, ...)
//   seconds  how long the whole sound is (0 until it has been decoded once)
//   start    where playing begins, in seconds; end = where it stops (0 = the end of the sound)
//   root     the MIDI pitch that plays it as it is (60 = middle C)
//   slices   cut points in seconds, sorted, strictly between start and end
//   bpm      the tempo the sound was played at (20..400), 0 = not set: audio clips then play it as it is
//   warp     "time" (default): audio clips keep the pitch while stretching to the song tempo; "pitch": speed and pitch move together, like tape
//   oneshot  true: every note plays the whole sound (start..end), however short the note; a hit, not a held key
//   cut      true: a new note on this instrument stops the one still sounding ("cut itself")
//   loop     true: a held note loops start..end (or its piece) until it is let go; not with one-shot
//   env      { a, d, s, r }: attack, decay and release in seconds, sustain 0..1 (the level held after decay)
//   pitch    semitones up or down (-24..24) on top of what the key plays
//   stretch  how much longer it lasts, keeping its pitch (0.25..4, 1 = as recorded), done with stretch.js
// No slices: any note plays start..end, sped up or slowed down by its distance from root.
// With slices: root plays the first piece, root+1 the second, and so on, at normal speed.
//
// An audio clip is a playlist clip with a track instead of a pattern (see playlist.js):
//   { track, lane, start, length, offset }, in bars. It plays that track's sample, from
//   offset bars past the sample's start, for length bars. With sample.bpm set it plays at the song's
//   tempo (see clipPlay); notes are not affected by the tempo.

import { bendParam } from "./glide.js";
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (Number.isFinite(v) ? v : d);

export function sampleEnd(s) { return s.end > 0 ? s.end : s.seconds; }

// How long a note holds the sound, in seconds: 0 means play it to its end (chopped pieces, one-shots).
export function gateFor(s, len) { return s.slices.length || s.oneshot ? 0 : len; }

export function cleanSample(x) {
  if (!x || typeof x !== "object" || typeof x.src !== "string" || !x.src) return null;
  const seconds = Math.max(0, num(x.seconds, 0));
  const start = clamp(num(x.start, 0), 0, seconds || 1e6);
  let end = Math.max(0, num(x.end, 0));
  if (end && end <= start) end = 0;
  const s = {
    name: String(x.name ?? "Sample").slice(0, 80), src: x.src, seconds, start, end,
    root: clamp(Math.round(num(x.root, 60)), 0, 127), slices: [], oneshot: x.oneshot === true,
    bpm: Number.isFinite(x.bpm) && x.bpm >= 20 && x.bpm <= 400 ? Math.round(x.bpm * 100) / 100 : 0,
    warp: x.warp === "pitch" ? "pitch" : "time",
    cut: x.cut === true, loop: x.loop === true && x.oneshot !== true,
    env: cleanEnv(x.env),
    pitch: clamp(Math.round(num(x.pitch, 0)), -24, 24),
    stretch: Math.round(clamp(num(x.stretch, 1), 0.25, 4) * 100) / 100,
  };
  const hi = sampleEnd(s) || 1e6;
  const cuts = (Array.isArray(x.slices) ? x.slices : []).map(Number).filter((t) => Number.isFinite(t) && t > start && t < hi);
  s.slices = [...new Set(cuts.map((t) => Math.round(t * 1000) / 1000))].sort((a, b) => a - b);
  return s;
}

// The envelope every voice follows. The default is the sound as it is: in at once, held, a tiny release.
export const ENV = { a: [0, 2, 0.002, "s"], d: [0, 2, 0, "s"], s: [0, 1, 1, ""], r: [0.005, 3, 0.01, "s"] };
export function cleanEnv(e) {
  const out = {};
  for (const [k, [lo, hi, d]] of Object.entries(ENV)) out[k] = Math.round(clamp(num(e && e[k], d), lo, hi) * 1000) / 1000;
  return out;
}

// n equal pieces of start..end. 1 (or less) clears the cuts.
export function chop(s, n) {
  s.slices = [];
  const end = sampleEnd(s);
  if (n < 2 || end <= s.start) return s;
  for (let i = 1; i < n; i++) s.slices.push(Math.round((s.start + ((end - s.start) * i) / n) * 1000) / 1000);
  return s;
}

export function addSlice(s, t) {
  const end = sampleEnd(s);
  if (!(t > s.start && t < end)) return false;
  t = Math.round(t * 1000) / 1000;
  if (s.slices.includes(t)) return false;
  s.slices.push(t); s.slices.sort((a, b) => a - b);
  return true;
}

// Remove the cut nearest to t, if one is within tol seconds.
export function removeSliceNear(s, t, tol) {
  let best = -1, d = tol;
  s.slices.forEach((c, i) => { if (Math.abs(c - t) <= d) { d = Math.abs(c - t); best = i; } });
  if (best < 0) return false;
  s.slices.splice(best, 1);
  return true;
}

// What a note of this pitch plays: { from, to, rate } in seconds, or null for silence.
// With stretch set, the positions are in the stretched sound (see voice in daw.js), which is that much longer.
export function sliceFor(s, pitch) {
  const end = sampleEnd(s), st = s.stretch || 1, up = Math.pow(2, (s.pitch || 0) / 12);
  if (!(end > s.start)) return null;
  if (!s.slices.length) return { from: s.start * st, to: end * st, rate: Math.pow(2, (pitch - s.root) / 12) * up };
  const bounds = [s.start, ...s.slices, end], k = pitch - s.root;
  if (k < 0 || k >= bounds.length - 1) return null;
  return { from: bounds[k] * st, to: bounds[k + 1] * st, rate: up };
}

// How much faster than its own speed an audio clip plays at this song tempo.
export function clipRate(s, songBpm) { return s.bpm > 0 && songBpm > 0 ? songBpm / s.bpm : 1; }

// Guess the sound's tempo from its trim: whole bars, 70..180 BPM, nearest 120. 0 if nothing fits.
export function guessBpm(s) {
  const secs = sampleEnd(s) - s.start;
  if (!(secs > 0)) return 0;
  let best = 0;
  for (let n = 1; n <= 64; n++) {
    const b = (n * 240) / secs;
    if (b >= 70 && b <= 180 && (!best || Math.abs(b - 120) < Math.abs(best - 120))) best = b;
  }
  return best ? Math.round(best * 100) / 100 : 0;
}

// How an audio clip event plays: { from, to, rate, ratio } in seconds. ratio != 1 means "use the
// stretched buffer" (stretch.js): from/to are then positions in that buffer and rate is 1.
export function clipPlay(s, ev, songBpm) {
  const spb = 60 / songBpm, r = clipRate(s, songBpm), to = sampleEnd(s);
  const from = s.start + ev.offset * spb * r;
  if (s.bpm > 0 && s.warp !== "pitch" && Math.abs(r - 1) > 0.001) return { from: from / r, to: to / r, rate: 1, ratio: r };
  return { from, to, rate: r, ratio: 1 };
}

// How many bars a fresh audio clip of this sample should fill.
export function clipBars(s, bpm) {
  const secs = Math.max(0, sampleEnd(s) - s.start) / clipRate(s, bpm);
  return Math.max(1, Math.ceil((secs * bpm) / 240));
}

// Every audio clip as events in beats: { track, start, length, offset }.
export function songAudio(song) {
  const out = [];
  for (const c of song.clips || []) {
    if (c.track == null) continue;
    const t = song.tracks[c.track];
    if (!t || !t.sample) continue;
    out.push({ track: c.track, start: c.start * 4, length: c.length * 4, offset: c.offset * 4 });
  }
  return out.sort((a, b) => a.start - b.start);
}

// n bars of 0..1 (the loudest sample in each stretch), for drawing the waveform.
export function peaks(data, n) {
  const out = new Array(n).fill(0), size = Math.max(1, Math.floor(data.length / n));
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let j = i * size, e = Math.min(data.length, j + size); j < e; j++) m = Math.max(m, Math.abs(data[j]));
    out[i] = Math.min(1, m);
  }
  return out;
}

// Play from..to of a decoded buffer at `time`, for at most gate seconds (0 = the whole piece).
// Returns the source node, or null when there is nothing to play.
// One voice. opts: env {a,d,s,r} (default: as it is), loop (hold the note by looping from..to).
// Returns the source, with ._gain on it so a later note can cut it (see cutVoice).
export function playSlice(ctx, buffer, { from, to, rate }, time, gate, velocity, dest, opts = {}) {
  const dur = buffer.duration;
  from = clamp(from, 0, dur); to = clamp(to, from, dur);
  const avail = (to - from) / rate, loop = !!opts.loop && gate > 0;
  const len = loop ? gate : gate > 0 ? Math.min(avail, gate) : avail;
  if (!(len > 0.002)) return null;
  const vol = clamp((velocity || 100) / 127, 0.02, 1);
  const e = opts.env || ENV_DEFAULT;
  const a = Math.min(e.a, len), d = Math.min(e.d, Math.max(0, len - a)), sus = vol * e.s;
  // The release follows the note; a sound that ends by itself (to its end) only fades its last moment.
  const rel = gate > 0 ? e.r : Math.min(0.01, len / 2);
  const src = ctx.createBufferSource();
  src.buffer = buffer; src.playbackRate.value = rate;
  if (opts.bend) bendParam(src.playbackRate, "rate", rate, opts.bend, time, opts.bend.len); // a glidy note (glide.js)
  if (loop) { src.loop = true; src.loopStart = from; src.loopEnd = to; }
  const g = ctx.createGain(), low = 0.0001, susLevel = Math.max(low, sus);
  // Attack up to the velocity, decay down to sustain, hold while the note is down, then release.
  const held = gate > 0 ? time + len : time + Math.max(a + d, len - rel);
  g.gain.setValueAtTime(a > 0.0005 ? low : vol, time);
  if (a > 0.0005) g.gain.linearRampToValueAtTime(vol, time + a);
  if (d > 0.0005) g.gain.linearRampToValueAtTime(susLevel, time + a + d);
  else if (e.s < 1) g.gain.setValueAtTime(susLevel, time + a);
  // A note let go before its decay ends releases from about where it got to.
  g.gain.setValueAtTime(held >= time + a + d ? susLevel : vol, held);
  g.gain.linearRampToValueAtTime(low, held + rel);
  src.connect(g); g.connect(dest);
  if (loop) src.start(time, from); else src.start(time, from, Math.min(avail, len + rel) * rate);
  src.stop(held + rel + 0.02);
  src._gain = g;
  return src;
}
const ENV_DEFAULT = { a: 0, d: 0, s: 1, r: 0.01 };

// "Cut itself": stop a voice that is still sounding, quickly but without a click.
export function cutVoice(src, time) {
  if (!src || !src._gain) return;
  try {
    src._gain.gain.cancelScheduledValues(time);
    src._gain.gain.setTargetAtTime(0, time, 0.006);
    src.stop(time + 0.05);
  } catch { /* already stopped */ }
}
