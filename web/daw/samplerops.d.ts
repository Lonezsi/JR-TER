// Types for samplerops.js (plain JS, shared by /daw.html and the app's #/daw Browser).
import type { DawSong } from "./preview";
import type { Sample } from "./sampler";
import type { LibSound } from "./library";
export function sampleOf(sound: LibSound): Sample | null;
export function samplerTrack(sound: LibSound): Record<string, unknown>;
export function addSamplerTo(song: DawSong, sel: number, sound: LibSound): number;
export function resampledSample(s: Sample, src: string, seconds: number, len: number, st: number, rate: number): Sample | null;
export function matches(x: LibSound, query: string, where?: string): boolean;
export interface SoundDir { name: string; key: string; n: number; node: SoundNode }
export interface SoundNode { n: number; sounds: LibSound[]; dirs: SoundDir[] }
export function soundTree(sounds: LibSound[], prefix: string, query: string): SoundNode;
