// rackops.js: the drum grid's maths and edits, no DOM. The app's Rack.svelte (the Roll's drum grid, #/daw?v=roll)
// uses these, so the grid has one set of rules (tests/daw/rackops.test.mjs).
//
// The drum grid is a view over a channel's notes (song format 12, no steps any more): a row of
// 16th-note cells, bars * 16 of them. A cell is ONE note that starts on the cell's sixteenth and
// is a sixteenth long; its velocity and pitch are the note's. A cell whose notes cannot be one
// such step (two or more notes starting in it, a start off the grid, another length) is
// "jumbled": the grid shows a mark there and leaves those notes alone; edit them in the piano roll.

/** How the Roll shows a track: "drums" (the drum grid) or "piano" (the piano roll). The track's own `roll` field
 *  wins; without one, drum channels and one-shot samples show the grid and everything else the piano roll. */
export function rollViewOf(track) {
  if (!track) return "piano";
  if (track.roll === "drums" || track.roll === "piano") return track.roll;
  return track.instrument === "drums" || (track.sample && track.sample.oneshot) ? "drums" : "piano";
}
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const noteName = (p) => NAMES[p % 12] + (Math.floor(p / 12) - 1);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const CELL = 0.25, EPS = 1e-6;

/** How many cells a row has: a sixteenth for every one in the pattern's bars. */
export const cellCount = (song) => Math.max(1, Math.round((song && song.bars) || 1)) * 16;

/** How full a lit step looks: velocity 0..1, or the pitch between C1 and C7 as 0..1. Takes a note or a step. */
export function stepFill(step, lane) {
  if (!step) return 0;
  return lane === "velocity" ? step.velocity / 127 : (clamp(step.pitch, 24, 96) - 24) / 72;
}

const isStep = (n, k) => Math.abs(n.start - k * CELL) < EPS && Math.abs(n.length - CELL) < EPS;
const cellOf = (n) => Math.floor(n.start / CELL + EPS);

/** What each of the `count` cells holds: null (empty), { note } (the one note, by reference) or
 *  { jumbled: how many notes start in it }. Notes starting past the last cell are ignored. */
export function cellsOf(track, count) {
  const lists = Array.from({ length: count }, () => []);
  for (const n of track.notes) { const k = cellOf(n); if (k >= 0 && k < count) lists[k].push(n); }
  return lists.map((l, k) => (!l.length ? null : l.length === 1 && isStep(l[0], k) ? { note: l[0] } : { jumbled: l.length }));
}

/** Turn cell i on (a note of the channel's key) or off. Gives the new note, null when it went off,
 *  or "jumbled" (nothing changed) when the cell holds notes that are not one step. */
export function toggleCell(track, i, count) {
  const c = cellsOf(track, count)[i];
  if (c && "jumbled" in c) return "jumbled";
  if (c) { track.notes.splice(track.notes.indexOf(c.note), 1); return null; }
  const note = { pitch: track.key, start: i * CELL, length: CELL, velocity: 100 };
  track.notes.push(note);
  return note;
}

/** The notes that are steps (copies), for a copy. */
export function gridNotes(track, count) {
  return cellsOf(track, count).filter((c) => c && c.note).map((c) => ({ ...c.note }));
}
/** Take the step notes away; jumbled cells and notes past the end stay. Gives how many went. */
export function clearGrid(track, count) {
  const gone = new Set(cellsOf(track, count).filter((c) => c && c.note).map((c) => c.note));
  track.notes = track.notes.filter((n) => !gone.has(n));
  return gone.size;
}
/** Put copied step notes in place of the step notes; a cell that holds jumbled notes is skipped. */
export function pasteGrid(track, copied, count) {
  clearGrid(track, count);
  const cells = cellsOf(track, count);
  for (const n of copied) { const k = cellOf(n); if (k >= 0 && k < count && !cells[k]) track.notes.push({ ...n }); }
}
/** Shift every note in the pattern by `by` sixteenths, round the pattern (FL's step shift). */
export function rotateNotes(track, by, count) {
  const span = count * CELL;
  for (const n of track.notes) if (n.start >= 0 && n.start < span) n.start = (((n.start + by * CELL) % span) + span) % span;
}

/** What a drag of dy pixels up gives, from the value the press started at. */
export function dragStep(lane, v0, dy) {
  return lane === "velocity" ? clamp(Math.round(v0 + dy * 0.8), 1, 127) : clamp(Math.round(v0 + dy / 8), 0, 127);
}
/** Velocity for a pointer at height y (0 = top) in a lane h tall: the bottom is 1, the top 127. */
export function laneVelocity(y, h) {
  if (!(h > 0)) return 1;
  return clamp(Math.round(1 + (1 - y / h) * 126), 1, 127);
}
/** An arrow key's change to a lit note: velocity by 8, pitch by a semitone. */
export function nudgeStep(step, lane, dv) {
  if (!step) return;
  if (lane === "velocity") step.velocity = clamp(step.velocity + dv * 8, 1, 127);
  else step.pitch = clamp(step.pitch + dv, 0, 127);
}
/** Which of the `count` cells a beat falls on (16 = one bar). */
export const rackStep = (beat, count = 16) => {
  const span = count * CELL;
  return Math.floor((((beat % span) + span) % span) / CELL);
};

/** A new empty piano channel at the end. Gives its index. */
export function newTrack(song) {
  song.tracks.push({ name: "Track " + (song.tracks.length + 1), instrument: "piano", key: 60, volume: 0.8, mute: false, solo: false, notes: [] });
  return song.tracks.length - 1;
}
/** Kick, snare and hat with a beat in every bar, at the end. Gives the index of the kick. */
export function addDrumKit(song) {
  const kit = [["Kick", 36, [0, 4, 8, 12]], ["Snare", 38, [4, 12]], ["Hat", 42, [0, 2, 4, 6, 8, 10, 12, 14]]];
  const bars = Math.max(1, Math.round(song.bars || 1));
  for (const [name, key, on] of kit) {
    const notes = [];
    for (let b = 0; b < bars; b++) for (const i of on) notes.push({ pitch: key, start: b * 4 + i * CELL, length: CELL, velocity: name === "Hat" && i % 4 ? 70 : 100 });
    song.tracks.push({ name, instrument: "drums", key, volume: 0.8, mute: false, solo: false, notes });
  }
  return song.tracks.length - 3;
}
