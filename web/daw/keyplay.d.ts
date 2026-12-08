// Types for keyplay.js (plain JS, used by the DAW's KeyPlay.svelte).
export interface PianoKey { code: string; semi: number; black: boolean }
export interface KeyNote { pitch: number; start: number; length: number; velocity: number }
export const KEYS: Record<string, number>;
export const ROWS: PianoKey[][];
export const LABELS: Record<string, string>;
export const BASE: number;
export const MIN_OCTAVE: number;
export const MAX_OCTAVE: number;
export function pitchOf(code: string, octave?: number): number | null;
export function octaveName(octave?: number): string;
export function nextOctave(octave: number, dir: number): number;
export function nextVelocity(v: number, dir: number): number;
export function stepOf(setting: string): number;
export function recordedNote(startBeat: number, endBeat: number, step: number, patternLen: number, pitch: number, velocity: number): KeyNote;
