// Types for rackops.js: what the app's drum grid uses.
import type { DawSong } from "./preview";
export interface RackStep { velocity: number; pitch: number }
export interface RackNote extends RackStep { start: number; length: number }
/** A cell that is on has note; one that holds notes that are not one step has jumbled (how many). */
export interface RackCell { note?: RackNote; jumbled?: number }
export interface RackTrack { key: number; notes: RackNote[] }
export function cellCount(song: unknown): number;
export function rollViewOf(track: unknown): "piano" | "drums";
export function noteName(p: number): string;
export function stepFill(step: RackStep | null, lane: "velocity" | "pitch"): number;
export function cellsOf(track: { notes: RackNote[] }, count: number): (RackCell | null)[];
export function toggleCell(track: RackTrack, i: number, count: number): RackNote | null | "jumbled";
export function gridNotes(track: { notes: RackNote[] }, count: number): RackNote[];
export function clearGrid(track: { notes: RackNote[] }, count: number): number;
export function pasteGrid(track: RackTrack, copied: RackNote[], count: number): void;
export function rotateNotes(track: { notes: RackNote[] }, by: number, count: number): void;
export function dragStep(lane: "velocity" | "pitch", v0: number, dy: number): number;
export function dragAxis(dx: number, dy: number): "velocity" | "pitch";
export function nudgeStep(step: RackStep | null, lane: "velocity" | "pitch", dv: number): void;
export function rackStep(beat: number, count?: number): number;
export function newTrack(song: DawSong): number;
export function addDrumKit(song: DawSong): number;
