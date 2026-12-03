// rackops.js: the Drumroll's maths and edits, no DOM. daw.html's rackview.js and the app's Rack.svelte
// both use these, so the rack has one set of rules (tests/daw/rackops.test.mjs).
import { emptySteps } from "./pattern.js";

const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const noteName = (p) => NAMES[p % 12] + (Math.floor(p / 12) - 1);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** How full a lit step looks: velocity 0..1, or the pitch between C1 and C7 as 0..1. */
export function stepFill(step, lane) {
  if (!step) return 0;
  return lane === "velocity" ? step.velocity / 127 : (clamp(step.pitch, 24, 96) - 24) / 72;
}
/** Turn step i of a channel on (at the channel's key) or off. Gives the new step, or null. */
export function toggleStep(track, i) {
  track.steps[i] = track.steps[i] ? null : { velocity: 100, pitch: track.key };
  return track.steps[i];
}
/** What a drag of dy pixels up gives, from the value the press started at. */
export function dragStep(lane, v0, dy) {
  return lane === "velocity" ? clamp(Math.round(v0 + dy * 0.8), 1, 127) : clamp(Math.round(v0 + dy / 8), 0, 127);
}
/** An arrow key's change to a lit step: velocity by 8, pitch by a semitone. */
export function nudgeStep(step, lane, dv) {
  if (!step) return;
  if (lane === "velocity") step.velocity = clamp(step.velocity + dv * 8, 1, 127);
  else step.pitch = clamp(step.pitch + dv, 0, 127);
}
/** Which of the 16 steps a beat falls on. */
export const rackStep = (beat) => Math.floor((((beat % 4) + 4) % 4) / 0.25);

/** A new empty piano channel at the end. Gives its index. */
export function newTrack(song) {
  song.tracks.push({ name: "Track " + (song.tracks.length + 1), instrument: "piano", key: 60, steps: emptySteps(), volume: 0.8, mute: false, solo: false, notes: [] });
  return song.tracks.length - 1;
}
/** Kick, snare and hat with a beat, at the end. Gives the index of the kick. */
export function addDrumKit(song) {
  const kit = [["Kick", 36, [0, 4, 8, 12]], ["Snare", 38, [4, 12]], ["Hat", 42, [0, 2, 4, 6, 8, 10, 12, 14]]];
  for (const [name, key, on] of kit) {
    const steps = emptySteps();
    for (const i of on) steps[i] = { velocity: name === "Hat" && i % 4 ? 70 : 100, pitch: key };
    song.tracks.push({ name, instrument: "drums", key, steps, volume: 0.8, mute: false, solo: false, notes: [] });
  }
  return song.tracks.length - 3;
}
