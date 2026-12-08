// Types for samplerops.js (plain JS, used by the app's #/daw Browser).
import type { DawSong } from "./preview";
import type { Sample } from "./sampler";
import type { LibSound } from "./library";
/** What the Browser heard in a sound (ui/src/lib/audio/soundread.ts); only the fields the sampler uses. */
export type SoundHeard = { type: "oneshot"; note: number; fit: number } | { type: "loop"; bpm: number; bpmFit: number };
export function sampleOf(sound: LibSound, read?: SoundHeard): Sample | null;
export function samplerTrack(sound: LibSound, read?: SoundHeard): Record<string, unknown>;
export function addSamplerTo(song: DawSong, sel: number, sound: LibSound, read?: SoundHeard): number;
export function resampledSample(s: Sample, src: string, seconds: number, len: number, st: number, rate: number): Sample | null;
export function matches(x: LibSound, query: string, where?: string): boolean;
export interface SoundDir { name: string; key: string; n: number; node: SoundNode }
export interface SoundNode { n: number; sounds: LibSound[]; dirs: SoundDir[] }
export function soundTree(sounds: LibSound[], prefix: string, query: string): SoundNode;
