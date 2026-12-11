export const DUCK_RANGE: number;
export const LOW_X: number, HIGH_X: number, MIN_BANDS: number, MAX_BANDS: number;
export function duckGain(over: number, depth: number): number;
export function crossovers(n: number): number[];
export function bandDepths(n: number, low: number, mid: number, high: number): number[];
export function createDucker(sr: number, ch?: number): { process(ins: Float32Array[], keys: Float32Array[], outs: Float32Array[], n: number, p: Record<string, unknown>): number };
