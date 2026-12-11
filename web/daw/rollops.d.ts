// Types for rollops.js (plain JS, used by the app's #/daw roll).
export interface Note { pitch: number; start: number; length: number; velocity: number }
export function spanOf(notes: Note[]): { from: number; to: number } | null;
export function transpose(notes: Note[], by: number): number;
export function nudge(notes: Note[], by: number): number;
export function duplicate(notes: Note[], offset?: number): Note[];
export function placeAt(notes: Note[], at: number): Note[];
export function quantize(notes: Note[], step: number): number;
export function inBox(notes: Note[], box: { b0: number; b1: number; p0: number; p1: number }): Note[];
export function stretchEnds(notes: Note[], by: number, min: number): number;
export function stretchStarts(notes: Note[], by: number, min: number): number;
export function inRange(notes: Note[], b0: number, b1: number): Note[];
export const SCALES: Record<string, number[]>;
export function rowKind(pitch: number, hl: { type: string; root?: number } | null): "root" | "in" | "out" | "white" | "black";
export const NAMES: string[];
export const noteName: (p: number) => string;
export type RollNote = { pitch: number; start: number; length: number; velocity: number; fine?: number };
export type ChopStep = { len: number; gap: boolean; level: number; shift: number };
export function sliceAt(notes: RollNote[], beat: number): RollNote[];
export const CHOP_PATTERNS: { id: string; label: string; text: string }[];
export function parseChop(text: string): { steps: ChopStep[]; error?: undefined } | { error: string; steps?: undefined };
export function chopNotes(notes: RollNote[], steps: ChopStep[], o?: { speed?: number; level?: number; absolute?: boolean }): RollNote[];
