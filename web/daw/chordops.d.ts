// Types for chordops.js: what the app's Chords view uses.
import type { DawSong } from "./preview";
import type { Progression, ChordNote } from "./chords";
export const QUALITY: [string, string][];
export const ALTER: string[];
export const DROPS: [number, string][];
export interface SymbolParts { root: string; base: string; alts: string[]; bass: string }
export function splitSymbol(sym: string): SymbolParts;
export function joinSymbol(parts: SymbolParts): string;
export function flatName(name: string): string;
export function chordsToTrack(song: DawSong, sel: number, notes: ChordNote[], target: string): number;
export function moveChord(prog: Progression, i: number, dir: number): number;
export function addChordAfter(prog: Progression, i: number): number;
