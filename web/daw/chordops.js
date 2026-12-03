// chordops.js: the rules of the chord editor, with no screen in them. chordview.js (daw.html) and
// the app's Chords.svelte (#/daw?v=chords) both use these, so a symbol splits, joins and lands
// in a track the same way in both.
import { emptySteps } from "./pattern.js";

export const QUALITY = [["maj", ""], ["m", "m"], ["7", "7"], ["maj7", "maj7"], ["m7", "m7"], ["9", "9"], ["maj9", "maj9"], ["m9", "m9"],
  ["11", "11"], ["13", "13"], ["6", "6"], ["m6", "m6"], ["6/9", "6/9"], ["dim", "dim"], ["dim7", "dim7"], ["ø", "ø"], ["aug", "aug"],
  ["sus2", "sus2"], ["sus4", "sus4"], ["5", "5"]];
export const ALTER = ["b9", "#9", "#11", "b13", "b5", "#5", "add9", "add11", "add13", "no3", "no5"];
const ALT_TOKENS = ["add13", "add11", "add9", "add4", "add2", "no3", "no5", "b13", "#11", "#9", "b9", "#5", "b5"];
export const DROPS = [[0, "none"], [2, "drop 2"], [3, "drop 3"], [24, "2+4"]];

// A symbol as parts, and back. The symbol stays the truth; the chips only rewrite it.
export function splitSymbol(sym) {
  const m = /^([A-Ga-g][#b]?)(.*)$/.exec(sym) || ["", "C", ""];
  let rest = m[2], bass = "";
  const sl = /\/([A-Ga-g][#b]?)$/.exec(rest);
  if (sl) { bass = sl[1]; rest = rest.slice(0, sl.index); }
  rest = rest.replace(/[(), ]/g, "");
  const alts = [];
  let base = "";
  for (let i = 0; i < rest.length;) {
    const a = ALT_TOKENS.find((t) => rest.startsWith(t, i));
    if (a) { alts.push(a); i += a.length; } else { base += rest[i]; i++; }
  }
  return { root: m[1], base, alts, bass };
}
export const joinSymbol = ({ root, base, alts, bass }) => root + base + alts.join("") + (bass ? "/" + bass : "");
export const flatName = (name) => ({ "C#": "Db", "D#": "Eb", "F#": "Gb", "G#": "Ab", "A#": "Bb" }[name] || name);

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Write notes into the song: a new "Chords" track, or the selected one. Returns the track's index. */
export function chordsToTrack(song, sel, notes, target) {
  let t = target === "selected" ? song.tracks[sel] : null;
  if (!t) {
    t = { name: "Chords", instrument: "piano", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [] };
    song.tracks.push(t); sel = song.tracks.length - 1;
  }
  t.notes.push(...notes.map((n) => ({ ...n })));
  t.notes.sort((a, b) => a.start - b.start || a.pitch - b.pitch);
  const end = Math.max(...notes.map((n) => n.start + n.length));
  song.bars = clamp(Math.max(song.bars, Math.ceil(end / 4)), 1, 64);
  return sel;
}

/** Swap chord i with its neighbour (dir -1 or 1). Returns where the chord is now. */
export function moveChord(prog, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= prog.chords.length) return i;
  [prog.chords[i], prog.chords[j]] = [prog.chords[j], prog.chords[i]];
  return j;
}

/** A copy of chord i right after it. Returns the copy's index. */
export function addChordAfter(prog, i) {
  prog.chords.splice(i + 1, 0, JSON.parse(JSON.stringify(prog.chords[i])));
  return i + 1;
}
