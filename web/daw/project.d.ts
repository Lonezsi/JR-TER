// Types for project.js (plain JS, shared by /daw.html and the app's #/daw route).
import type { DawSong } from "./preview";
export function keyFor(songId?: string | number | null): string;
export function defaultSong(): DawSong;
export function loadProject(storage: Pick<Storage, "getItem">, key: string): DawSong | null;
export function saveProject(storage: Pick<Storage, "setItem">, key: string, song: DawSong): boolean;
