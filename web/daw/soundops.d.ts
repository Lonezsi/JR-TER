// Types for soundops.js (a track's sound and swapping it; the app's SoundPicker.svelte).
import type { DawSong } from "./preview";
import type { Sample } from "./sampler";
export interface SoundChoice { kind: "synth" | "jsynth" | "sample"; name?: string; preset?: string; label?: string; sample?: Sample | null }
export interface TrackSound { kind: "synth" | "jsynth" | "sample" | "none"; name?: string; label: string }
export const SYNTHS: { kind: "synth"; name: string; label: string }[];
export const JSYNTHS: { kind: "jsynth"; preset: string; label: string }[];
export function jsynthTrack(preset: string): { name: string; instrument: string; [k: string]: unknown } | null;
export function soundOf(track: unknown): TrackSound;
export function songSounds(song: DawSong, except?: number): { label: string; sample: Sample }[];
export function trackHue(i: number): number;
export function instrumentGlyph(sound: TrackSound | null | undefined): "inst-sample" | "inst-jsynth" | "inst-keys" | "inst-drums" | "inst-none";
export function setSound(song: DawSong, i: number, choice: SoundChoice): boolean;
