// Types for soundops.js (a track's sound and swapping it; the app's SoundPicker.svelte).
import type { DawSong } from "./preview";
import type { Sample } from "./sampler";
export interface SoundChoice { kind: "synth" | "sample"; name?: string; label?: string; sample?: Sample | null }
export interface TrackSound { kind: "synth" | "sample" | "none"; name?: string; label: string }
export const SYNTHS: { kind: "synth"; name: string; label: string }[];
export function soundOf(track: unknown): TrackSound;
export function songSounds(song: DawSong, except?: number): { label: string; sample: Sample }[];
export function setSound(song: DawSong, i: number, choice: SoundChoice): boolean;
