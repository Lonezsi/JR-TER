// Types for chords.js: what the app's Chords view uses.
export interface Chord { symbol: string; beats?: number; inversion?: number; octave?: number; drop?: number; spread?: boolean; bass?: boolean; velocity?: number }
export interface Progression { chords: Chord[]; voiceLead?: boolean; strumMs?: number; velocity?: number }
export interface ChordNote { pitch: number; start: number; length: number; velocity: number }
export interface Voiced { chord: Chord; pitches: number[]; start: number; beats: number }
export const ROOT_NAMES: string[];
export function parseChord(symbol: string): unknown;
export function voiceProgression(prog: Progression): Voiced[];
export function progressionToNotes(prog: Progression, opts?: { bpm?: number }): ChordNote[];
export function progressionFromText(text: string): Chord[];
export function progressionToText(chords: Chord[]): string;
