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

/** Slice: cut each note that runs across `beat` in two there. The left part keeps the note (and its
 *  place in the selection); the right parts are returned, new, for the caller to add. */
export function sliceAt(notes, beat) {
  const made = [];
  for (const n of notes) {
    if (n.start + EPS >= beat || n.start + n.length - EPS <= beat) continue;
    made.push({ ...n, start: beat, length: n.start + n.length - beat });
    n.length = beat - n.start;
  }
  return made;
}

// ── chop ────────────────────────────────────────────────────────────────────
// A chop pattern is text, one step per word, repeated for as long as the note lasts:
//   1/16      a piece a sixteenth long (1/4 is a beat, 1/1 a bar; 3/16 works too)
//   1/8.      dotted (half as long again)         1/8t   a triplet (two thirds as long)
//   -1/16     a gap: that much of the note is cut away
//   1/16:60   the piece at 60% of the note's velocity (Levels blends this in)
//   1/16^12   the piece 12 semitones up (^-5 down); taken when Levels is over half
// Words can be joined: 1/8.:70^7. Anything after # is a note to yourself.
export const CHOP_PATTERNS = [
  { id: "1/2", label: "Straight 1/2", text: "1/2" },
  { id: "1/4", label: "Straight 1/4", text: "1/4" },
  { id: "1/8", label: "Straight 1/8", text: "1/8" },
  { id: "1/16", label: "Straight 1/16", text: "1/16" },
  { id: "triplets", label: "Triplets", text: "1/8t 1/8t 1/8t" },
  { id: "dotted", label: "Dotted", text: "1/8. 1/8. 1/8" },
  { id: "trance", label: "Trance gate", text: "1/16 -1/16 1/16:70 -1/16 1/16 1/16:60 -1/16 1/16:80" },
  { id: "arp", label: "Arpeggiator", text: "1/16 1/16:70^12 1/16:80^7 1/16:60^12 1/8 1/16:70^7 -1/16" },
];
const STEP = /^(-)?(\d+)\/(\d+)(\.|t)?(?::(\d+))?(?:\^(-?\d+))?$/;

/** The steps of a chop pattern: [{ len (beats), gap, level (0..1), shift (semitones) }], or an error. */
export function parseChop(text) {
  const words = String(text || "").replace(/#.*$/gm, "").split(/\s+/).filter(Boolean);
  if (!words.length) return { error: "The pattern is empty. Try 1/16, or 1/8 -1/8." };
  if (words.length > 64) return { error: "At most 64 steps." };
  const steps = [];
  for (const w of words) {
    const m = STEP.exec(w);
    if (!m || +m[3] === 0) return { error: `"${w}" is not a step. A step looks like 1/16, 1/8., 1/8t, -1/16, 1/16:60 or 1/16^12.` };
    let len = (4 * +m[2]) / +m[3];
    if (m[4] === ".") len *= 1.5; else if (m[4] === "t") len *= 2 / 3;
    if (!(len >= 1 / 64) || len > 16) return { error: `"${w}" is too short or too long.` };
    steps.push({ len, gap: !!m[1], level: m[5] != null ? clamp(+m[5], 0, 200) / 100 : 1, shift: m[6] != null ? clamp(+m[6], -48, 48) : 0 });
  }
  if (steps.every((s) => s.gap)) return { error: "Every step is a gap: nothing would be left." };
  return { steps };
}

/** Chop notes by a pattern's steps. o: { speed (the pattern's lengths are multiplied by it),
 *  level (0 keeps the notes' own velocity and pitch, 1 takes the pattern's), absolute (the pattern
 *  runs from beat 0, on the grid, rather than from each note's own start) }. Returns new notes. */
export function chopNotes(notes, steps, o = {}) {
  const speed = clamp(o.speed ?? 1, 1 / 16, 16), level = clamp(o.level ?? 1, 0, 1);
  const st = steps.map((s) => ({ ...s, len: s.len * speed }));
  const cycle = st.reduce((a, s) => a + s.len, 0);
  const out = [];
  for (const n of notes) {
    const end = n.start + n.length;
    let at = o.absolute ? Math.floor(n.start / cycle + EPS) * cycle : n.start, i = 0, guard = 0;
    while (at < end - EPS && guard++ < 4096) {
      const s = st[i], a = Math.max(at, n.start), b = Math.min(at + s.len, end);
      if (!s.gap && b - a > EPS) {
        const piece = { ...n, start: a, length: b - a, velocity: clamp(Math.round(n.velocity * (1 + (s.level - 1) * level)), 1, 127) };
        if (s.shift && level > 0.5) piece.pitch = clamp(n.pitch + s.shift, 0, 127);
        out.push(piece);
      }
      at += s.len; i = (i + 1) % st.length;
    }
  }
  return out;
}
