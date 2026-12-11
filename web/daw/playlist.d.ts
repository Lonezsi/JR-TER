// Types for playlist.js (plain JS, used by the app's #/daw Layout).
import type { DawSong } from "./preview";
/** A clip on the Layout, everything in bars: a pattern clip ({ pattern }) or an audio clip ({ track }). */
export interface Clip { pattern?: number; track?: number; lane: number; start: number; length: number; offset?: number; span?: number }
export interface Loop { from: number; to: number }
export const MAX_LANES: number;
export const MAX_BARS: number;
export const QB: number;
export function cleanLoop(x: unknown): Loop | null;
export function setLoop(song: DawSong, a: number, b: number): Loop | null;
export function moveLoop(song: DawSong, d: number): void;
export function songBars(song: DawSong): number;
export function addClip(song: DawSong, pattern: number, lane: number, start: number): number;
export function addAudioClip(song: DawSong, track: number, lane: number, start: number, bars: number): number;
export function moveClip(song: DawSong, i: number, lane: number, start: number): void;
export function resizeClip(song: DawSong, i: number, length: number): void;
export function trimClipStart(song: DawSong, i: number, d: number): void;
export function splitClip(song: DawSong, i: number, atBar: number): boolean;
export function removeClip(song: DawSong, i: number): void;
/** Every note each track plays over the whole song (Song mode), by track. */
export function songNotes(song: DawSong): { pitch: number; start: number; length: number; velocity: number }[][];
export function stretchClip(song: DawSong, i: number, length: number): void;
export function unstretchClip(song: DawSong, i: number): void;
export function freeLane(song: DawSong, from: number, start: number, length: number): number;
export function splitByTrack(song: DawSong, k: number): number[];
// groups of clips (the Layout's picked clips)
export function moveClips(clips: Clip[], dLane: number, dBars: number): void;
export function pasteClips(song: unknown, clips: Clip[], atBar: number): Clip[];
export function duplicateClips(song: unknown, clips: Clip[]): Clip[];
export function quantizeClips(clips: Clip[], stepBars: number): void;
export function removeClips(song: unknown, clips: Clip[]): void;
