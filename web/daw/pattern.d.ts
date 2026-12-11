// Types for pattern.js: what the app's #/daw views use.
import type { DawSong } from "./preview";
/** Make pattern k the one being edited (its notes move into song.tracks). */
export function usePattern(song: DawSong, k: number): void;
/** A new pattern (an empty one, or a copy of the one being edited) and make it the one being edited. */
export function addPattern(song: DawSong, dup: boolean): void;
/** Pattern k's colour: its own hue (patterns[k].hue) or k * 67 round the wheel. */
export function patternHue(song: DawSong, k: number): number;
/** Rename pattern k (trimmed, at most 60 letters; empty gives "Pattern k+1"). */
export function renamePattern(song: DawSong, k: number, name: string): void;
/** Give pattern k a hue 0-359, or null for its default colour. */
export function recolorPattern(song: DawSong, k: number, hue: number | null): void;
/** Take pattern k away (false if it's the only one). */
export function removePattern(song: DawSong, k: number, now?: number): boolean;
export const BURIED_DAYS: number, BURIED_MOST: number;
export function unburyPattern(song: DawSong, j: number): boolean;
export function forgetBuried(song: DawSong, j?: number): void;
/** A copy of channel i at the end; its index, or -1. */
export function cloneTrack(song: DawSong, i: number): number;
export const STEPS: number;
/** A copy of the notes as they play: notes on an odd sixteenth come swing * 1/8 beat late. */
export function swingNotes<N extends { start: number }>(notes: N[], swing?: number): N[];
/** A track's notes as they play (swung), in the current pattern. */
export function allNotes(track: unknown, song: DawSong): { pitch: number; start: number; length: number; velocity: number }[];
export function moveTrack(song: DawSong, from: number, to: number): boolean;
