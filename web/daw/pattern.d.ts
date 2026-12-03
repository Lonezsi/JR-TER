// Types for pattern.js: only what the app's #/daw Layout uses so far.
import type { DawSong } from "./preview";
/** Make pattern k the one being edited (its notes and steps move into song.tracks). */
export function usePattern(song: DawSong, k: number): void;
