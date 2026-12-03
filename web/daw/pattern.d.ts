// Types for pattern.js: what the app's #/daw views use.
import type { DawSong } from "./preview";
/** Make pattern k the one being edited (its notes and steps move into song.tracks). */
export function usePattern(song: DawSong, k: number): void;
/** A new pattern (an empty one, or a copy of the one being edited) and make it the one being edited. */
export function addPattern(song: DawSong, dup: boolean): void;
