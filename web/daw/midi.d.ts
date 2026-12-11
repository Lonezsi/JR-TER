// Types for midi.js: what the app's #/daw Browser uses.
export interface MidiNote { pitch: number; start: number; length: number; velocity: number }
export function parseMidi(buf: Uint8Array): { tracks: { notes: MidiNote[] }[] };
import type { DawSong } from "./preview";
export function writeMidi(song: DawSong): Uint8Array;
export function songToText(song: DawSong): string;
export function textToSong(text: string): DawSong;
export function midiToSong(m: ReturnType<typeof parseMidi>, instrumentFor: (program: number, channel: number) => string): DawSong;
