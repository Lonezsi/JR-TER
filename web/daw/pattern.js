// pattern.js: patterns and the step sequencer's maths. Pure functions, no DOM (tests/daw).
//
// The model. A channel is a track. A track has `key` (the pitch a new Drumroll cell plays) and, for the
// pattern being edited, `notes` (the Roll's and the Drumroll's one list). A song has
// `patterns: [{ name, tracks: [{ notes }] }]` and `pattern`, the index being edited.
// Since song format v12 there are no steps: the Drumroll is a 16th-grid view over the notes
// (rackops.js), and the old steps are turned into notes when a file opens (stepsToNotes below).
// THE RULE: the pattern being edited lives in song.tracks[i].notes, so the roll, chords,
// scripts and MIDI export all keep editing track.notes. song.patterns[song.pattern] is stale in
// memory; withPatterns() and usePattern() refresh it. A missing patterns[k].tracks[i] is empty.
// Swing 0..1 is a playback rule (swingNotes): a note that starts exactly on an odd sixteenth
// (the 2nd, 4th, ... of a bar) plays swing * 1/8 beat late. The notes themselves stay on the grid.

import { fixClipsAfterInsert, fixClipsAfterRemove } from "./playlist.js";
import { withSlides } from "./glide.js";
import { fixAutomationAfterTrackRemove } from "./automation.js";
import { shiftTrackOuts, ensureMix, slot, mapId, fxLists } from "./mixer.js";

export const STEPS = 16;
export const STEP_BEATS = 0.25;

export const defaultKey = (instrument) => (instrument === "drums" ? 36 : 60);

const copy = (x) => JSON.parse(JSON.stringify(x));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Old files only (song format < 12): a row of 16 steps, each null or { velocity, pitch }.
export function cleanSteps(list) {
  const out = Array.from({ length: STEPS }, () => null);
  if (!Array.isArray(list)) return out;
  for (let i = 0; i < STEPS; i++) {
    const s = list[i];
    if (s && typeof s === "object") {
      out[i] = {
        velocity: clamp(Math.round(Number.isFinite(s.velocity) ? s.velocity : 100), 1, 127),
        pitch: clamp(Math.round(Number.isFinite(s.pitch) ? s.pitch : 60), 0, 127),
      };
    }
  }
  return out;
}

export function stepsToNotes(steps, swing = 0, bars = 1) {
  const out = [];
  if (!Array.isArray(steps)) return out;
  for (let bar = 0; bar < bars; bar++) {
    steps.forEach((s, i) => {
      if (!s) return;
      const late = i % 2 === 1 ? clamp(swing, 0, 1) * 0.125 : 0;
      out.push({ pitch: s.pitch, start: bar * 4 + i * STEP_BEATS + late, length: STEP_BEATS, velocity: s.velocity });
    });
  }
  return out;
}

/** A copy of the notes as they play: those starting exactly on an odd sixteenth come swing * 1/8 beat late. */
export function swingNotes(notes, swing = 0) {
  const late = clamp(Number.isFinite(swing) ? swing : 0, 0, 1) * 0.125;
  return notes.map((n) => {
    const k = Math.round(n.start / STEP_BEATS);
    const odd = late > 0 && k % 2 !== 0 && Math.abs(n.start - k * STEP_BEATS) < 1e-6;
    return odd ? { ...n, start: n.start + late } : { ...n };
  });
}

// Everything a channel plays: its notes, swung, with what each glidy note slides from (glide.js).
export function allNotes(track, song) {
  return withSlides(swingNotes(track.notes, song.swing || 0));
}

export function ensureChannel(t) {
  if (!Number.isFinite(t.key)) t.key = defaultKey(t.instrument);
  return t;
}

const snapshot = (t) => ({ notes: copy(t.notes) });

// The patterns array with the one being edited refreshed from the tracks.
export function withPatterns(song) {
  const list = copy(song.patterns && song.patterns.length ? song.patterns : [{ name: "Pattern 1", tracks: [] }]);
  const k = clamp(song.pattern || 0, 0, list.length - 1);
  list[k].tracks = song.tracks.map(snapshot);
  return list;
}

function load(song, k) {
  const p = song.patterns[k];
  song.tracks.forEach((t, i) => {
    const src = p.tracks[i];
    t.notes = src ? copy(src.notes) : [];
  });
  song.pattern = k;
}

export function usePattern(song, k) {
  song.patterns = withPatterns(song);
  if (k < 0 || k >= song.patterns.length) return;
  load(song, k);
}

export function addPattern(song, dup) {
  song.patterns = withPatterns(song);
  const at = clamp(song.pattern || 0, 0, song.patterns.length - 1);
  const name = "Pattern " + (song.patterns.length + 1);
  const fresh = dup
    ? { name: song.patterns[at].name + " copy", ...(Number.isFinite(song.patterns[at].hue) ? { hue: song.patterns[at].hue } : {}), tracks: copy(song.patterns[at].tracks) }
    : { name, tracks: [] };
  song.patterns.splice(at + 1, 0, fresh);
  fixClipsAfterInsert(song, at + 1);
  load(song, at + 1);
}

// A pattern's colour: its own hue if it has one, else its index times 67 round the wheel.
export const patternHue = (song, k) => {
  const p = song && song.patterns && song.patterns[k];
  return p && Number.isFinite(p.hue) ? p.hue : (k * 67) % 360;
};
export function renamePattern(song, k, name) {
  song.patterns = withPatterns(song);
  if (!song.patterns[k]) return;
  song.patterns[k].name = String(name || "").trim().slice(0, 60) || "Pattern " + (k + 1);
}
export function recolorPattern(song, k, hue) {
  song.patterns = withPatterns(song);
  if (!song.patterns[k]) return;
  if (hue == null) delete song.patterns[k].hue;
  else song.patterns[k].hue = ((Math.round(hue) % 360) + 360) % 360;
}

export function removePattern(song, k, now = Date.now()) {
  song.patterns = withPatterns(song);
  if (song.patterns.length <= 1) return false;
  // into the song's bin first, with the clips that placed it, so it can come back after undo is gone
  const clips = (song.clips || []).filter((c) => c.pattern === k).map(({ pattern, ...c }) => ({ ...c }));
  song.buried = [{ at: now, pattern: copy(song.patterns[k]), clips }, ...(song.buried || [])].slice(0, BURIED_MOST);
  song.patterns.splice(k, 1);
  fixClipsAfterRemove(song, k);
  load(song, clamp(k > 0 ? k - 1 : 0, 0, song.patterns.length - 1));
  return true;
}

// ---- the song's bin: deleted patterns wait here BURIED_DAYS days (midi.js drops older ones on open),
// newest first, at most BURIED_MOST. Each is { at (ms), pattern: { name, hue?, tracks }, clips (no pattern index) }.
// Its tracks line up with song.tracks, so removing or moving a track does the same to them.
export const BURIED_DAYS = 30, BURIED_MOST = 20;

/** Bring buried pattern j back at the end of the list, with its clips, and open it. */
export function unburyPattern(song, j) {
  const b = song.buried && song.buried[j];
  if (!b) return false;
  song.patterns = withPatterns(song);
  const k = song.patterns.length;
  song.patterns.push(copy(b.pattern));
  song.clips = [...(song.clips || []), ...b.clips.map((c) => ({ ...c, pattern: k }))];
  song.buried.splice(j, 1);
  load(song, k);
  return true;
}
/** Empty one bin slot for good (j), or all of them (no j). */
export function forgetBuried(song, j) {
  if (j == null) song.buried = []; else if (song.buried) song.buried.splice(j, 1);
}

// Take a track out of the song (the caller splices song.tracks) and out of every pattern.
export function removeTrackEverywhere(song, i) {
  song.patterns = withPatterns(song);
  for (const p of [...song.patterns, ...(song.buried || []).map((b) => b.pattern)]) if (i < p.tracks.length) p.tracks.splice(i, 1);
  song.tracks.splice(i, 1);
  shiftTrackOuts(song, i);
  fixAutomationAfterTrackRemove(song, i);
  // Audio clips (sampler.js) point at a track: the deleted one's go, later ones move down.
  if (song.clips) {
    song.clips = song.clips.filter((c) => c.track !== i);
    for (const c of song.clips) if (c.track != null && c.track > i) c.track--;
  }
}

// Move track `from` to position `to` in place (the strip's grip in the Mixer), and everything that points at a
// track follows: its notes in every pattern, audio clips, outputs into it, sidechain sources, automation.
export function moveTrack(song, from, to) {
  ensureMix(song);
  to = clamp(to, 0, song.tracks.length - 1);
  if (from === to || !song.tracks[from]) return false;
  const f = (x) => slot(x, from, to);
  song.patterns = withPatterns(song); // the pattern being edited is refreshed from the tracks first
  for (const p of [...song.patterns, ...(song.buried || []).map((b) => b.pattern)]) {
    while (p.tracks.length < song.tracks.length) p.tracks.push({ notes: [] });
    p.tracks.splice(to, 0, p.tracks.splice(from, 1)[0]);
  }
  song.tracks.splice(to, 0, song.tracks.splice(from, 1)[0]);
  for (const t of song.tracks) t.out = mapId(t.out, "t", f);
  for (const b of song.mixer.buses) b.out = mapId(b.out, "t", f);
  for (const l of fxLists(song)) for (const x of l) if (x.src) x.src = mapId(x.src, "t", f);
  for (const c of song.clips || []) if (Number.isInteger(c.track)) c.track = f(c.track);
  for (const l of song.automation || []) {
    const m = /^t(\d+)\.(.*)$/.exec(l.target);
    if (m) l.target = "t" + f(+m[1]) + "." + m[2];
  }
  ensureMix(song);
  return true;
}

// A copy of a channel, its notes in every pattern, added at the end (the rack's Ctrl+B).
export function cloneTrack(song, i) {
  const t = song.tracks[i];
  if (!t) return -1;
  song.patterns = withPatterns(song);
  const twin = copy(t);
  twin.name = (t.name + " 2").slice(0, 60);
  twin.mute = false; twin.solo = false;
  const at = song.tracks.length;
  for (const p of song.patterns) {
    while (p.tracks.length < at) p.tracks.push({ notes: [] });
    p.tracks[at] = copy(p.tracks[i] || { notes: [] });
  }
  song.tracks.push(twin);
  return at;
}
