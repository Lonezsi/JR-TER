// Types for automation.js (plain JS, used by the app's #/daw Layout: AutoLanes.svelte).
import type { DawSong } from "./preview";
/** A point on a lane: beat on Play's timeline (4 a bar), value in the knob's own units. */
export interface AutoPoint { beat: number; value: number }
/** A lane: which knob ("t0.volume", "master.fx0.mix") and its points, sorted by beat. */
export interface AutoLane { target: string; points: AutoPoint[] }
export interface AutoSpec { min: number; max: number; label: string }
export interface AutoTarget extends AutoSpec { id: string }
export const MAX_LANES: number;
export const MAX_POINTS: number;
export function targetSpec(song: DawSong, id: string): AutoSpec | null;
export function targets(song: DawSong): AutoTarget[];
export function valueAt(points: AutoPoint[], beat: number): number | null;
export function cleanAutomation(list: unknown, song: DawSong): AutoLane[];
export function addPoint(lane: AutoLane, beat: number, value: number): number;
export function movePoint(lane: AutoLane, i: number, beat: number, value: number): number;
export function removePoint(lane: AutoLane, i: number): void;
export function fixAutomationAfterTrackRemove(song: DawSong, i: number): void;
