// Types for fromsong.js: a JR!TER library song as a DAW project.
export interface SongParts { title?: string; versions?: unknown[]; takes?: unknown[]; arrangement?: unknown; sound?: unknown }
export function songFromLibrary(parts: SongParts): { text: string; left: { take: string; kinds: string[] }[] };
export function fetchSongParts(api: string, songId: string): Promise<SongParts>;
