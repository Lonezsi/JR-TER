// Types for rackops.js: what the app's Drumroll uses.
import type { DawSong } from "./preview";
export interface RackStep { velocity: number; pitch: number }
export type RackStepOrOff = RackStep | null;
export interface RackTrack { key: number; steps: (RackStep | null)[] }
export function noteName(p: number): string;
export function stepFill(step: RackStep | null, lane: "velocity" | "pitch"): number;
export function toggleStep(track: RackTrack, i: number): RackStep | null;
export function dragStep(lane: "velocity" | "pitch", v0: number, dy: number): number;
export function nudgeStep(step: RackStep | null, lane: "velocity" | "pitch", dv: number): void;
export function rackStep(beat: number): number;
export function newTrack(song: DawSong): number;
export function addDrumKit(song: DawSong): number;
