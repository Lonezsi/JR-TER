// Types for pattern.js: what the app's #/daw views use.
import type { DawSong } from "./preview";
/** Make pattern k the one being edited (its notes and steps move into song.tracks). */
export function usePattern(song: DawSong, k: number): void;
/** A new pattern (an empty one, or a copy of the one being edited) and make it the one being edited. */
export function addPattern(song: DawSong, dup: boolean): void;
/** Take pattern k away (false if it's the only one). */
export function removePattern(song: DawSong, k: number): boolean;
/** A copy of channel i at the end; its index, or -1. */
export function cloneTrack(song: DawSong, i: number): number;
/** Shift a row of steps round the bar. */
export function rotateSteps<T>(steps: T[], by: number): T[];
export function emptySteps(): null[];
export const STEPS: number;
/** A track's notes and its steps as notes, in the current pattern. */
export function allNotes(track: unknown, song: DawSong): { pitch: number; start: number; length: number; velocity: number }[];
