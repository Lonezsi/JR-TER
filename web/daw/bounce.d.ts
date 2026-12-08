// Types for bounce.js.
export function encodeWav(channels: Float32Array[], sampleRate: number): Uint8Array;
export function bounceSeconds(beats: number, bpm: number, tail?: number): number;
export function peakOf(channels: Float32Array[]): number;
export const toDb: (peak: number) => number;
export function normalizeGain(peak: number, targetDb?: number): number;
export function sliceBars(channels: Float32Array[], sampleRate: number, bpm: number, from: number, to: number, tailSecs?: number): Float32Array[];
