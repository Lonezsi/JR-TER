// Types for sampler.js: what the app's #/daw Layout and Browser use.
/** How many whole bars an audio clip of this sample fills at this tempo. */
export function clipBars(sample: unknown, bpm: number): number;
export interface Env { a: number; d: number; s: number; r: number }
/** A sampler instrument's sound (see the top of sampler.js). */
export interface Sample {
  name: string; src: string; seconds: number; start: number; end: number; root: number; slices: number[];
  oneshot: boolean; bpm: number; warp: "time" | "pitch"; cut: boolean; loop: boolean;
  env: Env | null; pitch: number; stretch: number;
}
export function sampleEnd(s: Sample): number;
export function cleanSample(x: unknown): Sample | null;
export const ENV: Record<"a" | "d" | "s" | "r", [number, number, number, string]>;
export function chop(s: Sample, n: number): void;
export function addSlice(s: Sample, t: number): void;
export function removeSliceNear(s: Sample, t: number, tol: number): boolean;
export function guessBpm(s: Sample): number;
export function clipRate(s: Sample, songBpm: number): number;
export function peaks(data: Float32Array, n: number): number[];
export function playSlice(ctx: BaseAudioContext, buffer: AudioBuffer, slice: { from: number; to: number; rate: number }, time: number, gate: number, velocity: number, dest: AudioNode, opts?: { env?: Env | null; loop?: boolean }): { stop(): void } | null;
