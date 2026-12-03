// Types for snap.js (plain JS, shared by /daw.html and the app's #/daw Layout).
export interface SnapStep { id: string; beats: number; label: string; triplet?: boolean }
export const STEPS: SnapStep[];
export const ROLL_STEPS: SnapStep[];
export const SONG_STEPS: SnapStep[];
export function autoStep(pxPerBeat: number, minPx: number, choices?: SnapStep[]): number;
export function stepFor(setting: string, pxPerBeat: number, minPx: number, choices?: SnapStep[]): number;
export function label(setting: string, step: number): string;
export function snapFloor(beat: number, step: number): number;
export function snapRound(beat: number, step: number): number;
export function loadSnap(storage: Pick<Storage, "getItem">): { roll: string; song: string };
export function saveSnap(storage: Storage, patch: { roll?: string; song?: string }): void;
