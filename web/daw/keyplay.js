// keyplay.js: the computer keyboard as a piano, for #/daw (KeyPlay.svelte). Pure functions (tests/daw).
//
// Keys are physical places (KeyboardEvent.code), so a QWERTZ keyboard plays the same shape as a
// QWERTY one. Two rows, each with its black keys on the row above:
//   lower: Z S X D C V G B H N J M         one octave from C (C3 at octave shift 0)
//   upper: Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P   an octave higher, up to the E above
// Comma and Period move the octave, BracketLeft and BracketRight the velocity.
import { STEPS, snapRound } from "./snap.js";

const LOWER = ["KeyZ", "KeyS", "KeyX", "KeyD", "KeyC", "KeyV", "KeyG", "KeyB", "KeyH", "KeyN", "KeyJ", "KeyM"];
const UPPER = ["KeyQ", "Digit2", "KeyW", "Digit3", "KeyE", "KeyR", "Digit5", "KeyT", "Digit6", "KeyY", "Digit7", "KeyU", "KeyI", "Digit9", "KeyO", "Digit0", "KeyP"];

/** code -> semitones above the lower row's C. */
export const KEYS = Object.fromEntries([...LOWER.map((c, i) => [c, i]), ...UPPER.map((c, i) => [c, 12 + i])]);
/** The two rows, each key with its code, semitone and whether it is a black key. */
const BLACK = [1, 3, 6, 8, 10];
export const ROWS = [LOWER, UPPER].map((row) => row.map((code) => ({ code, semi: KEYS[code], black: BLACK.includes(KEYS[code] % 12) })));
/** code -> the letter printed on a US keyboard (a layout map, when the browser has one, wins). */
export const LABELS = Object.fromEntries([...LOWER, ...UPPER, "Comma", "Period", "BracketLeft", "BracketRight"].map((c) =>
  [c, c.startsWith("Key") ? c.slice(3) : c.startsWith("Digit") ? c.slice(5) : { Comma: ",", Period: ".", BracketLeft: "[", BracketRight: "]" }[c]]));

export const BASE = 48; // the lower row's C at octave shift 0: C3
export const MIN_OCTAVE = -3, MAX_OCTAVE = 3;

/** The MIDI pitch a key plays at this octave shift, or null if it is not a piano key. */
export function pitchOf(code, octave = 0) {
  const s = KEYS[code];
  if (s === undefined) return null;
  const p = BASE + octave * 12 + s;
  return p >= 0 && p <= 127 ? p : null;
}
/** "C3" for the lower row's C at this shift. */
export function octaveName(octave = 0) { return "C" + (Math.floor((BASE + octave * 12) / 12) - 1); }
export function nextOctave(octave, dir) { return Math.max(MIN_OCTAVE, Math.min(MAX_OCTAVE, octave + Math.sign(dir))); }
/** Velocity in steps of 10, kept to 10..127. */
export function nextVelocity(v, dir) { return Math.max(10, Math.min(127, (dir > 0 && v >= 120) ? 127 : (v === 127 && dir < 0 ? 120 : v + Math.sign(dir) * 10))); }

/** The Roll's snap setting as a step in beats for recording ("auto" and "none" record in quarter beats). */
export function stepOf(setting) { const hit = STEPS.find((s) => s.id === setting); return hit ? hit.beats : 0.25; }

/** A note played from startBeat to endBeat (pattern beats; end < start means the pattern looped),
 *  snapped to step, at least one step long, inside the pattern. */
export function recordedNote(startBeat, endBeat, step, patternLen, pitch, velocity) {
  const len = Math.max(step, patternLen > 0 ? patternLen : step);
  let start = snapRound(startBeat, step);
  if (start >= len) start = snapRound(start - len, step);
  if (start >= len) start = 0;
  let held = endBeat - startBeat;
  if (held < 0) held += len;
  const length = Math.min(Math.max(step, snapRound(held, step)), Math.max(step, len - start));
  return { pitch, start, length, velocity };
}
