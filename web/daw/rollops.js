// rollops.js: what the piano roll does to a group of notes, apart from the screen.
// A note is { pitch, start, length, velocity } (see midi.js); start and length are in beats.
// Each function changes the notes it is given in place (the roll keeps the same objects
// selected) or returns new ones. Tested in tests/daw/rollops.test.mjs.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const EPS = 1e-9;

/** The time the notes cover: { from, to } in beats, or null for none. */
export function spanOf(notes) {
  if (!notes.length) return null;
  let from = Infinity, to = -Infinity;
  for (const n of notes) { from = Math.min(from, n.start); to = Math.max(to, n.start + n.length); }
  return { from, to };
}

/** Move the notes up or down by `by` semitones, as a group: none of them leaves 0..127. */
export function transpose(notes, by) {
  if (!notes.length || !by) return 0;
  const lo = Math.min(...notes.map((n) => n.pitch)), hi = Math.max(...notes.map((n) => n.pitch));
  const d = clamp(by, -lo, 127 - hi);
  for (const n of notes) n.pitch += d;
  return d;
}

/** Move the notes later or earlier by `by` beats, as a group: none starts before 0. */
export function nudge(notes, by) {
  const s = spanOf(notes);
  if (!s || !by) return 0;
  const d = Math.max(by, -s.from);
  for (const n of notes) n.start += d;
  return d;
}

/** How far a duplicate goes, FL style: the selection's length, rounded up to whole bars when it
 *  is a bar or more, to whole beats when shorter, measured from the bar or beat it starts in. */
export function duplicateOffset(notes) {
  const s = spanOf(notes);
  if (!s) return 0;
  const unit = s.to - s.from > 4 - EPS ? 4 : 1;
  const from = Math.floor(s.from / unit + EPS) * unit;
  return Math.max(unit, Math.ceil((s.to - from) / unit - EPS) * unit);
}

/** Copies of the notes, `offset` beats later (Ctrl+B). */
export function duplicate(notes, offset = duplicateOffset(notes)) {
  return notes.map((n) => ({ ...n, start: n.start + offset }));
}

/** Copies placed so the earliest starts at `at` (paste). */
export function placeAt(notes, at) {
  const s = spanOf(notes);
  if (!s) return [];
  return notes.map((n) => ({ ...n, start: Math.max(0, n.start - s.from + at) }));
}

/** Snap each note's start to the grid (Ctrl+Q, FL's quick quantize: starts only, lengths kept). */
export function quantize(notes, step) {
  if (!(step > 0)) return 0;
  let moved = 0;
  for (const n of notes) {
    const q = Math.max(0, Math.round(n.start / step) * step);
    if (Math.abs(q - n.start) > EPS) { n.start = q; moved++; }
  }
  return moved;
}

/** The notes a box touches. Box: { b0, b1 } in beats, { p0, p1 } in pitches, either order. */
export function inBox(notes, box) {
  const b0 = Math.min(box.b0, box.b1), b1 = Math.max(box.b0, box.b1);
  const p0 = Math.min(box.p0, box.p1), p1 = Math.max(box.p0, box.p1);
  return notes.filter((n) => n.pitch >= p0 && n.pitch <= p1 && n.start < b1 && n.start + n.length > b0);
}

/** Paint: the starts a drag from `a` to `b` lays notes of `len` beats on, from `a` onward. */
export function paintStarts(a, b, len) {
  if (!(len > 0) || b < a) return [a];
  const out = [];
  for (let s = a; s <= b + EPS; s += len) out.push(s);
  return out;
}

/** Resize a group by the same amount at the end; none gets shorter than `min`. */
export function stretchEnds(notes, by, min) {
  if (!notes.length) return 0;
  const shortest = Math.min(...notes.map((n) => n.length));
  const d = Math.max(by, min - shortest);
  for (const n of notes) n.length += d;
  return d;
}

/** Resize a group by the same amount at the start (the end stays put); none starts before 0 or
 *  gets shorter than `min`. */
export function stretchStarts(notes, by, min) {
  if (!notes.length) return 0;
  const earliest = Math.min(...notes.map((n) => n.start)), shortest = Math.min(...notes.map((n) => n.length));
  const d = clamp(by, -earliest, shortest - min);
  for (const n of notes) { n.start += d; n.length -= d; }
  return d;
}

/** The scales the roll can light up, as semitones above the root. */
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  "harmonic minor": [0, 2, 3, 5, 7, 8, 11],
  "melodic minor": [0, 2, 3, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  locrian: [0, 1, 3, 5, 6, 8, 10],
  "major pentatonic": [0, 2, 4, 7, 9],
  "minor pentatonic": [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
};
/** How a row is lit: "root", "in" (in the scale), "out"; or "white"/"black" for the plain keys. */
export function rowKind(pitch, hl) {
  const pc = ((pitch % 12) + 12) % 12;
  const steps = hl && SCALES[hl.type];
  if (!steps) return [1, 3, 6, 8, 10].includes(pc) ? "black" : "white";
  const d = (pc - (hl.root || 0) + 12) % 12;
  return d === 0 ? "root" : steps.includes(d) ? "in" : "out";
}
/** The notes a time range touches (the ruler's select). */
export const inRange = (notes, b0, b1) => {
  const a = Math.min(b0, b1), b = Math.max(b0, b1);
  return notes.filter((n) => n.start < b && n.start + n.length > a);
};

export const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
/** C4 is middle C (60), as FL names it. */
export const noteName = (p) => NAMES[((p % 12) + 12) % 12] + (Math.floor(p / 12) - 1);
