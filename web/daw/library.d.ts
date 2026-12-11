// Types for library.js (the JR!TER library's sounds, for the DAW's Browser).
export interface LibSound {
  kind: string; name: string; src: string; seconds: number;
  id?: number; folder?: string; pc?: boolean; file?: string;
  /** what the DAW heard in it, kept with the sound on the server (samples.py heard) */
  heard?: Record<string, unknown> | null;
}
export interface LibSong { id: number | string; title: string }
export function librarySongs(): Promise<LibSong[]>;
export function soundsOf(songId: number | string, prefix?: string): Promise<LibSound[]>;
export function waitingRenders(): Promise<LibSound[]>;
export function mySamples(): Promise<LibSound[]>;
export function uploadSamples(files: File[], onProgress?: (n: number, of: number, name: string) => void): Promise<{ added: number; skipped: number; failed: number }>;
export function changeSample(id: number, fields: { name?: string; folder?: string; heard?: unknown }): Promise<boolean>;
export function each<T>(list: T[], fn: (x: T) => Promise<unknown>, onProgress?: (n: number, of: number) => void): Promise<number>;
export function removeSample(id: number): Promise<boolean>;
export function restoreSample(id: number): Promise<boolean>;
export function isSound(file: File): boolean;
export const MIDI_TYPE: string;
export const SOUND_TYPE: string;
