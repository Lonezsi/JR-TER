// Types for project.js (plain JS, used by the app's #/daw route).
import type { DawSong } from "./preview";
export function keyFor(songId?: string | number | null): string;
export function defaultSong(): DawSong;
export function loadProject(storage: Pick<Storage, "getItem">, key: string): DawSong | null;
export function saveProject(storage: Pick<Storage, "setItem">, key: string, song: DawSong): boolean;
export function keepProject(storage: Pick<Storage, "setItem">, song: DawSong, now?: number): string | null;
